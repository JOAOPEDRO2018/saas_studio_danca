-- Teste das travas das Etapas 8 e 9 por perfil (recepção x dona). Rode no SQL
-- Editor do Supabase DEPOIS do 05-mensalidades.sql, do 06-configuracoes.sql,
-- do 07-asaas.sql e do 09-logs-e-backup.sql.
--
-- O teste cria uma dona e uma recepção de mentira, uma aluna, uma mensalidade
-- e uma foto falsa, e faz o banco agir como cada uma delas: o mesmo
-- mecanismo que o Supabase usa quando alguém logado acessa (papel
-- "authenticated" + o "crachá" com o id da pessoa). As regras de RLS valem
-- exatamente como valeriam de verdade.
--
-- IMPORTANTE: ele SEMPRE termina com um "erro". É de propósito: o erro desfaz
-- tudo o que o teste criou, e a mensagem dele é o relatório. Procure por
-- "0 falha(s)" no texto. Qualquer outra mensagem de erro (sem a palavra
-- RELATÓRIO) é um problema de verdade: copie e mande para o desenvolvedor.

do $$
declare
  v_dona uuid := gen_random_uuid();
  v_recepcao uuid := gen_random_uuid();
  -- Sessões de mentira: desde o 06-configuracoes.sql, o crachá só vale se a
  -- sessão dele existir em auth.sessions.
  v_sessao_dona uuid := gen_random_uuid();
  v_sessao_recepcao uuid := gen_random_uuid();
  v_aluna uuid;
  v_mens uuid;
  v_pag uuid := gen_random_uuid();          -- id da baixa certa: vai no nome da foto
  v_foto text := 'teste-travas/' || v_pag || '.jpg';
  v_outra uuid;
  v_cob uuid;
  v_pag_asaas uuid := gen_random_uuid();
  v_rel text := '';
  v_n integer;
  v_certo boolean;
  v_valor text;
begin
  -- Função que monta cada linha do relatório. Criada aqui dentro para ser
  -- desfeita junto com o resto no final.
  create function public.teste_travas_linha(certo boolean, texto text) returns text
  language sql immutable
  as $f$ select chr(10) || case when certo then 'ok      ' else 'FALHOU  ' end || texto $f$;

  -- Dados de teste, criados com o papel de administrador do SQL Editor.
  insert into auth.users (id, email)
  values (v_dona, 'dona.teste.travas@exemplo.invalid'), (v_recepcao, 'recepcao.teste.travas@exemplo.invalid');
  insert into public.equipe (user_id, nome, perfil)
  values (v_dona, 'Dona (teste)', 'dona'), (v_recepcao, 'Recepção (teste)', 'recepcao');
  insert into auth.sessions (id, user_id) values (v_sessao_dona, v_dona), (v_sessao_recepcao, v_recepcao);
  insert into public.alunas (nome, whatsapp, dia_vencimento, valor_mensalidade)
  values ('Aluna teste travas', '5511900000000', 10, 120) returning id into v_aluna;
  insert into public.mensalidades (aluna_id, referencia, vencimento, valor)
  values (v_aluna, '2026-01', '2026-01-10', 120) returning id into v_mens;
  insert into storage.objects (bucket_id, name, metadata) values ('comprovantes', v_foto, '{"size": 1000}');

  ---------------------------------------------------------------- recepção
  perform set_config('request.jwt.claims', json_build_object('sub', v_recepcao, 'role', 'authenticated', 'session_id', v_sessao_recepcao)::text, true);
  perform set_config('role', 'authenticated', true);

  update public.mensalidades set paga_em = '2026-01-10' where id = v_mens;
  get diagnostics v_n = row_count;
  v_rel := v_rel || public.teste_travas_linha(v_n = 0, 'recepção não marca mensalidade como paga direto no banco');

  begin
    delete from public.mensalidades where id = v_mens;
    get diagnostics v_n = row_count;
    v_certo := v_n = 0;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não apaga mensalidade');

  begin
    delete from public.alunas where id = v_aluna;
    get diagnostics v_n = row_count;
    v_certo := v_n = 0;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não apaga aluna (nem as mensalidades dela junto)');

  update public.alunas set cobrar_desde = '2099-01-01' where id = v_aluna;
  select cobrar_desde::text into v_valor from public.alunas where id = v_aluna;
  v_rel := v_rel || public.teste_travas_linha(v_valor <> '2099-01-01', 'recepção não adia o "cobrar desde" de uma aluna');

  insert into public.alunas (nome, whatsapp, dia_vencimento, valor_mensalidade, cobrar_desde)
  values ('Aluna teste travas 2', '5511900000001', 10, 120, '2099-01-01') returning id into v_outra;
  select cobrar_desde::text into v_valor from public.alunas where id = v_outra;
  v_rel := v_rel || public.teste_travas_linha(v_valor = public.hoje_no_studio()::text, 'aluna cadastrada pela recepção começa a pagar a partir de hoje');

  -- Tentativas que precisam ser recusadas (antes da baixa certa, para o
  -- motivo da recusa não ser "já tem baixa").
  begin
    insert into public.pagamentos (mensalidade_id, forma, valor_recebido, pago_em, comprovante)
    values (v_mens, 'dinheiro', 120, public.hoje_no_studio(), null);
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não dá baixa sem foto');

  begin
    insert into public.pagamentos (mensalidade_id, forma, valor_recebido, pago_em, comprovante, registrado_por)
    values (v_mens, 'dinheiro', 120, public.hoje_no_studio(), v_foto, v_dona);
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não dá baixa em nome de outra pessoa');

  begin
    insert into public.pagamentos (mensalidade_id, forma, valor_recebido, pago_em, comprovante)
    values (v_mens, 'asaas', 120, public.hoje_no_studio(), v_foto);
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não registra pagamento como se fosse do Asaas');

  v_valor := null;  -- só guarda a mensagem de erro, se houver
  begin
    insert into public.pagamentos (id, mensalidade_id, forma, valor_recebido, pago_em, comprovante)
    values (v_pag, v_mens, 'dinheiro', 122.40, public.hoje_no_studio(), v_foto);
    v_certo := true;
  exception when others then v_certo := false; v_valor := sqlerrm;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção dá baixa com foto em nome próprio' || coalesce(' (' || v_valor || ')', ''));

  begin
    update public.pagamentos set valor_recebido = 50 where id = v_pag;
    get diagnostics v_n = row_count;
    v_certo := v_n = 0;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não altera o valor da baixa');

  begin
    update public.pagamentos set conferido_em = now() where id = v_pag;
    get diagnostics v_n = row_count;
    v_certo := v_n = 0;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não confere baixa');

  begin
    delete from public.pagamentos where id = v_pag;
    get diagnostics v_n = row_count;
    v_certo := v_n = 0;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não apaga baixa');

  begin
    perform public.gerar_mensalidades();
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não roda a geração de mensalidades');

  select count(*) into v_n from public.equipe where user_id = v_dona;
  v_rel := v_rel || public.teste_travas_linha(v_n = 0, 'recepção não vê o cadastro das outras pessoas da equipe');

  ---------------------------------------------------------------- dona
  perform set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated', 'session_id', v_sessao_dona)::text, true);

  select nome into v_valor from public.equipe where user_id = v_recepcao;
  v_rel := v_rel || public.teste_travas_linha(v_valor = 'Recepção (teste)', 'dona vê o nome de quem deu a baixa');

  update public.pagamentos set conferido_em = now() where id = v_pag;
  get diagnostics v_n = row_count;
  select conferido_por::text into v_valor from public.pagamentos where id = v_pag;
  v_rel := v_rel || public.teste_travas_linha(v_n = 1 and v_valor = v_dona::text, 'dona confere a baixa, e o banco anota que foi ela');

  begin
    update public.pagamentos set desfeito_em = now() where id = v_pag;
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'dona não desfaz sem motivo');

  update public.pagamentos set desfeito_em = now(), motivo_desfeito = 'Teste' where id = v_pag;
  get diagnostics v_n = row_count;
  select desfeito_por::text into v_valor from public.pagamentos where id = v_pag;
  v_rel := v_rel || public.teste_travas_linha(v_n = 1 and v_valor = v_dona::text, 'dona desfaz com motivo, e o banco anota que foi ela');

  select paga_em::text into v_valor from public.mensalidades where id = v_mens;
  v_rel := v_rel || public.teste_travas_linha(v_valor is null, 'baixa desfeita: a mensalidade volta a não estar paga');

  ---------------------------------------------------------------- Asaas (07-asaas.sql)
  -- Como administrador: uma cobrança, um cliente do Asaas e uma baixa do
  -- Asaas de mentira (a mensalidade ficou sem baixa valendo logo acima).
  perform set_config('role', 'postgres', true);
  insert into public.cobrancas (mensalidade_id, asaas_id, valor, vencimento, link)
  values (v_mens, 'pay_teste_travas_1', 122.40, public.hoje_no_studio() + 3, 'https://exemplo.invalid/fatura')
  returning id into v_cob;
  insert into public.clientes_asaas (cpf, asaas_id) values ('52998224725', 'cus_teste_travas')
  on conflict do nothing;
  insert into public.pagamentos (id, mensalidade_id, forma, valor_recebido, pago_em)
  values (v_pag_asaas, v_mens, 'asaas', 122.40, public.hoje_no_studio());

  begin
    insert into public.cobrancas (mensalidade_id, asaas_id, valor, vencimento, link)
    values (v_mens, 'pay_teste_travas_2', 122.40, public.hoje_no_studio() + 3, 'https://exemplo.invalid/fatura2');
    v_certo := false;
  exception when unique_violation then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'não existem duas cobranças abertas para a mesma mensalidade');

  perform set_config('request.jwt.claims', json_build_object('sub', v_recepcao, 'role', 'authenticated', 'session_id', v_sessao_recepcao)::text, true);
  perform set_config('role', 'authenticated', true);

  begin
    insert into public.cobrancas (mensalidade_id, asaas_id, valor, vencimento, link)
    values (v_mens, 'pay_teste_travas_3', 1, public.hoje_no_studio(), 'https://exemplo.invalid');
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'recepção não grava cobrança (só o servidor grava)');

  select count(*) into v_n from public.cobrancas where id = v_cob;
  v_rel := v_rel || public.teste_travas_linha(v_n = 1, 'recepção vê as cobranças');

  select count(*) into v_n from public.clientes_asaas;
  v_rel := v_rel || public.teste_travas_linha(v_n = 0, 'recepção não vê os clientes do Asaas (CPF de quem paga)');

  begin
    perform public.registrar_pagamento_asaas('pay_teste_travas_1', 122.40, public.hoje_no_studio());
    v_certo := false;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'equipe logada não registra pagamento do Asaas (só o aviso do Asaas)');

  perform set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated', 'session_id', v_sessao_dona)::text, true);

  begin
    update public.cobrancas set situacao = 'cancelada' where id = v_cob;
    get diagnostics v_n = row_count;
    v_certo := v_n = 0;
  exception when others then v_certo := true;
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'dona não altera cobrança');

  v_valor := null;
  begin
    update public.pagamentos set desfeito_em = now(), motivo_desfeito = 'Teste' where id = v_pag_asaas;
    v_certo := false;
  exception when others then v_valor := sqlerrm; v_certo := v_valor like '%Asaas%';
  end;
  v_rel := v_rel || public.teste_travas_linha(v_certo, 'dona não desfaz uma baixa do Asaas' || coalesce(' (' || v_valor || ')', ''));

  ---------------------------------------------------------------- administrador
  perform set_config('role', 'postgres', true);

  -- Recepção desligada da equipe (ativa = false) perde o acesso.
  update public.equipe set ativa = false where user_id = v_recepcao;
  perform set_config('request.jwt.claims', json_build_object('sub', v_recepcao, 'role', 'authenticated', 'session_id', v_sessao_recepcao)::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into v_n from public.mensalidades;
  v_rel := v_rel || public.teste_travas_linha(v_n = 0, 'recepção desligada da equipe não vê mais nada');
  perform set_config('role', 'postgres', true);

  -- Senha trocada: a sessão da dona é apagada (06-configuracoes.sql) e o
  -- crachá que ela ainda tem deixa de valer na hora.
  delete from auth.sessions where id = v_sessao_dona;
  perform set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated', 'session_id', v_sessao_dona)::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into v_n from public.mensalidades;
  v_rel := v_rel || public.teste_travas_linha(v_n = 0, 'crachá de uma sessão encerrada (senha trocada) não vê mais nada');
  perform set_config('role', 'postgres', true);

  v_rel := v_rel || public.teste_travas_linha(
    not exists (select 1 from cron.job where jobname = 'gerar-mensalidades'),
    'agendador "gerar-mensalidades" desligado (mensalidades na rotina das 9h, Etapa 10b)');

  select count(*) into v_n from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname in ('equipe envia comprovantes', 'equipe ve comprovantes');
  v_rel := v_rel || public.teste_travas_linha(v_n = 2, 'balde das fotos: a equipe envia e vê');

  v_rel := v_rel || public.teste_travas_linha(
    not exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL')
        and (coalesce(qual, '') like '%comprovantes%' or coalesce(with_check, '') like '%comprovantes%')),
    'balde das fotos: ninguém troca nem apaga foto');

  v_n := (length(v_rel) - length(replace(v_rel, 'FALHOU', ''))) / length('FALHOU');
  raise exception 'RELATÓRIO DO TESTE (o "erro" é proposital: desfaz tudo o que o teste criou). % falha(s):%', v_n, v_rel;
end
$$;
