-- Etapa 10b: logs para sempre, sem dados sensíveis. Rode no SQL Editor depois
-- do 08-rotina.sql. Pode rodar de novo sem problema.
--
-- O que muda:
-- 1. O log passa a ser guardado PARA SEMPRE (a aba Logs ganhou filtros e
--    download). Por isso ele deixa de guardar o VALOR dos campos sensíveis
--    (LGPD, princípio da necessidade): grava só que o campo foi preenchido,
--    alterado ou apagado, com o texto "oculto" no lugar do valor.
-- 2. Nenhum registro do log pode ser apagado, nem com a chave secreta (antes,
--    os de mais de 1 ano podiam). O SQL Editor (dono da tabela) ainda pode
--    esvaziar a tabela, de propósito, para limpar os testes na etapa 12.
-- 3. As mensalidades do mês passam a ser geradas pela rotina das 9h na AWS
--    (/api/rotina): o agendador das 3h do banco (pg_cron) é desligado.
--
-- Os registros antigos (de teste) continuam como estão: o log não aceita
-- alteração, e eles são apagados na etapa 12.

------------------------------------------------------------------------------
-- 1. Campos sensíveis: "oculto" no lugar do valor
------------------------------------------------------------------------------

-- Mesma função do 07-asaas.sql. A diferença: a comparação "mudou ou não" usa
-- os valores reais (senão trocar um CPF por outro viraria "oculto" = "oculto"
-- e não seria registrado), e só depois cada valor não nulo de um campo da lista
-- `sensiveis` vira "oculto". Nulo continua nulo: o log ainda diz se o campo
-- foi preenchido, alterado ou apagado.
create or replace function public.registrar_alteracao() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  antes jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  depois jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  linha jsonb := coalesce(depois, antes);
  alteracoes jsonb := '{}';
  sensiveis text[] := array['cpf', 'responsavel_cpf', 'data_nascimento', 'whatsapp', 'responsavel_telefone',
                            'email', 'endereco', 'bairro', 'cep', 'restricao_medica'];
  valor_antes jsonb;
  valor_depois jsonb;
  campo text;
  onde text;
begin
  for campo in select jsonb_object_keys(linha) loop
    continue when campo in ('id', 'criada_em', 'aluna_id', 'turma_id', 'mensalidade_id', 'registrado_em');
    valor_antes := antes -> campo;
    valor_depois := depois -> campo;
    if coalesce(valor_antes, 'null') <> coalesce(valor_depois, 'null') then
      if campo = any (sensiveis) then
        valor_antes := case when coalesce(valor_antes, 'null') = 'null' then valor_antes else '"oculto"' end;
        valor_depois := case when coalesce(valor_depois, 'null') = 'null' then valor_depois else '"oculto"' end;
      end if;
      alteracoes := alteracoes || jsonb_build_object(
        campo, jsonb_build_object('antes', valor_antes, 'depois', valor_depois));
    end if;
  end loop;

  if tg_op = 'UPDATE' and alteracoes = '{}' then
    return null;
  end if;

  onde := case tg_table_name
    when 'turmas' then linha ->> 'nome'
    when 'alunas' then linha ->> 'nome'
    when 'matriculas' then
      coalesce((select nome from public.alunas where id = (linha ->> 'aluna_id')::uuid), '(aluna removida)')
      || ' na turma ' ||
      coalesce((select nome from public.turmas where id = (linha ->> 'turma_id')::uuid), '(turma removida)')
    when 'mensalidades' then
      coalesce((select nome from public.alunas where id = (linha ->> 'aluna_id')::uuid), '(aluna removida)')
      || ', ' || (linha ->> 'referencia')
    when 'pagamentos' then
      coalesce(
        (select a.nome || ', ' || m.referencia
         from public.mensalidades m join public.alunas a on a.id = m.aluna_id
         where m.id = (linha ->> 'mensalidade_id')::uuid),
        '(mensalidade removida)')
    when 'cobrancas' then
      coalesce(
        (select a.nome || ', ' || m.referencia
         from public.mensalidades m join public.alunas a on a.id = m.aluna_id
         where m.id = (linha ->> 'mensalidade_id')::uuid),
        '(mensalidade removida)')
  end;

  insert into public.logs (user_id, quem, acao, tabela, registro_id, descricao, alteracoes)
  values (
    auth.uid(),
    coalesce((select nome from public.equipe where user_id = auth.uid()), 'Sistema'),
    case tg_op when 'INSERT' then 'criou' when 'UPDATE' then 'alterou' else 'removeu' end,
    tg_table_name,
    coalesce(linha ->> 'id', linha ->> 'aluna_id'),
    onde,
    nullif(alteracoes, '{}')
  );
  return null;
end
$$;

------------------------------------------------------------------------------
-- 2. Log para sempre: nenhuma remoção
------------------------------------------------------------------------------

-- Mesma trava do 04-logs.sql, agora sem a exceção de "mais de 1 ano".
create or replace function public.proteger_logs() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.criado_em := now();
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Registros do log não podem ser alterados.';
  end if;
  raise exception 'Registros do log não podem ser apagados.';
end
$$;

-- A chave secreta só apagava por causa da limpeza anual, que não existe mais.
revoke delete on logs from service_role;

------------------------------------------------------------------------------
-- 3. Sem agendador das 3h: a rotina das 9h (AWS) gera as mensalidades
------------------------------------------------------------------------------

do $$
begin
  perform cron.unschedule('gerar-mensalidades');
exception when others then
  null; -- já estava desligado
end
$$;
