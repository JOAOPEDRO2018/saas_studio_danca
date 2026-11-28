-- Etapa 9: ficha cadastral completa da aluna e cobrança pelo Asaas (sandbox).
-- Rode depois de 01 a 06, no SQL Editor. Pode ser rodado de novo sem estragar
-- nada (cada parte confere se já existe).
-- Regras de negócio: docs/superpowers/specs/2026-11-28-etapa9-asaas-design.md

------------------------------------------------------------------------------
-- 1. Alunas: os campos da ficha de matrícula
------------------------------------------------------------------------------

-- Todos opcionais no banco: as alunas antigas não têm. Quem exige os
-- obrigatórios no cadastro novo é a tela. CPF, CEP e telefones ficam só com
-- os números.
alter table alunas add column if not exists data_nascimento date;
alter table alunas add column if not exists cpf text;
alter table alunas add column if not exists email text;
alter table alunas add column if not exists endereco text;
alter table alunas add column if not exists bairro text;
alter table alunas add column if not exists cidade text;
alter table alunas add column if not exists uf text;
alter table alunas add column if not exists cep text;
alter table alunas add column if not exists responsavel_cpf text;
alter table alunas add column if not exists responsavel_telefone text;
-- Vazio quer dizer "nenhuma restrição".
alter table alunas add column if not exists restricao_medica text;

-- Formatos conferidos pelo próprio banco (campo vazio passa).
alter table alunas drop constraint if exists alunas_cpf_formato;
alter table alunas add constraint alunas_cpf_formato check (cpf ~ '^\d{11}$');
alter table alunas drop constraint if exists alunas_responsavel_cpf_formato;
alter table alunas add constraint alunas_responsavel_cpf_formato check (responsavel_cpf ~ '^\d{11}$');
alter table alunas drop constraint if exists alunas_uf_formato;
alter table alunas add constraint alunas_uf_formato check (uf ~ '^[A-Z]{2}$');
alter table alunas drop constraint if exists alunas_cep_formato;
alter table alunas add constraint alunas_cep_formato check (cep ~ '^\d{8}$');

------------------------------------------------------------------------------
-- 2. Clientes do Asaas: um por CPF de quem paga
------------------------------------------------------------------------------

-- Irmãs com o mesmo responsável viram um cliente só no Asaas. Sem nenhuma
-- regra de acesso: só o servidor (chave secreta) lê e grava. A equipe não vê
-- esta tabela (o CPF já aparece na ficha de cada aluna).
create table if not exists clientes_asaas (
  cpf text primary key check (cpf ~ '^\d{11}$'),
  asaas_id text not null unique,
  criado_em timestamptz not null default now()
);

alter table clientes_asaas enable row level security;

------------------------------------------------------------------------------
-- 3. Cobranças: o boleto com Pix de cada mensalidade atrasada
------------------------------------------------------------------------------

-- Quem grava é sempre o servidor (botão "Gerar cobrança", aviso do Asaas,
-- rotina diária da Etapa 10). A equipe logada só lê.
create table if not exists cobrancas (
  id uuid primary key default gen_random_uuid(),
  mensalidade_id uuid not null references mensalidades (id) on delete restrict,
  asaas_id text not null unique,            -- id da cobrança no Asaas (pay_...)
  valor numeric(10, 2) not null check (valor > 0),
  vencimento date not null,
  link text not null,                       -- fatura do Asaas (boleto e Pix)
  situacao text not null default 'aberta'
    check (situacao in ('aberta', 'paga', 'cancelamento_pendente', 'cancelada')),
  pedida_por uuid references equipe (user_id), -- nulo quando foi a rotina automática
  criada_em timestamptz not null default now()
);

-- No máximo uma cobrança "viva" por mensalidade (duplo clique, duas pessoas
-- ao mesmo tempo, ou o botão e a rotina juntos esbarram aqui). A pendente de
-- cancelamento ainda conta: ela só sai quando o Asaas confirmar.
create unique index if not exists cobrancas_uma_aberta on cobrancas (mensalidade_id)
  where situacao in ('aberta', 'cancelamento_pendente');

alter table cobrancas enable row level security;

drop policy if exists "equipe le cobrancas" on cobrancas;
create policy "equipe le cobrancas" on cobrancas
  for select to authenticated
  using ((select public.eh_da_equipe()));

------------------------------------------------------------------------------
-- 4. Logs: as cobranças entram no rastreio da dona
------------------------------------------------------------------------------

-- Mesma função do 05-mensalidades.sql, com o "onde" de cobrancas (aluna e mês
-- da mensalidade, como em pagamentos).
create or replace function public.registrar_alteracao() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  antes jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  depois jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  linha jsonb := coalesce(depois, antes);
  alteracoes jsonb := '{}';
  campo text;
  onde text;
begin
  for campo in select jsonb_object_keys(linha) loop
    continue when campo in ('id', 'criada_em', 'aluna_id', 'turma_id', 'mensalidade_id', 'registrado_em');
    if coalesce(antes -> campo, 'null') <> coalesce(depois -> campo, 'null') then
      alteracoes := alteracoes || jsonb_build_object(
        campo, jsonb_build_object('antes', antes -> campo, 'depois', depois -> campo));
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

drop trigger if exists registrar_alteracao on cobrancas;
create trigger registrar_alteracao after insert or update or delete on cobrancas
  for each row execute function public.registrar_alteracao();

-- Ação nova no Log: o Asaas avisou um pagamento de uma mensalidade que já
-- tinha baixa (o responsável pagou duas vezes). A dona devolve pelo painel do
-- Asaas. A lista é a do 06-configuracoes.sql mais esta.
alter table public.logs drop constraint if exists logs_acao_check;
alter table public.logs add constraint logs_acao_check check (acao in (
  'criou', 'alterou', 'removeu', 'entrou', 'saiu', 'senha_errada', 'sem_acesso',
  'trocou_senha',         -- a dona trocou a senha de um login
  'confirmacao_errada',   -- a dona errou a própria senha ao confirmar uma troca
  'pagamento_em_dobro'    -- o Asaas recebeu de uma mensalidade que já estava paga
));

------------------------------------------------------------------------------
-- 5. Baixa do Asaas não pode ser desfeita pelo sistema
------------------------------------------------------------------------------

-- Mesma função do 05-mensalidades.sql, com uma regra a mais no desfazer: o
-- dinheiro de uma baixa do Asaas entrou de verdade na conta. Desfazer pelo
-- sistema deixaria a mensalidade "atrasada" e ela ganharia uma segunda
-- cobrança. Estorno, se for preciso, é no painel do Asaas.
create or replace function public.proteger_pagamento() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.mensalidade_id, new.forma, new.valor_recebido, new.pago_em, new.comprovante, new.registrado_por, new.registrado_em)
     is distinct from
     (old.id, old.mensalidade_id, old.forma, old.valor_recebido, old.pago_em, old.comprovante, old.registrado_por, old.registrado_em) then
    raise exception 'Uma baixa registrada não pode ser alterada. A dona pode desfazê-la e registrar outra.';
  end if;
  if old.desfeito_em is not null then
    raise exception 'Esta baixa já foi desfeita.';
  end if;

  if new.desfeito_em is not null then
    if old.forma = 'asaas' then
      raise exception 'Uma baixa do Asaas não pode ser desfeita pelo sistema.';
    end if;
    if coalesce(trim(new.motivo_desfeito), '') = '' then
      raise exception 'Explique por que a baixa está sendo desfeita.';
    end if;
    new.desfeito_em := now();
    if auth.uid() is not null then
      new.desfeito_por := auth.uid();
    end if;
  elsif new.desfeito_por is distinct from old.desfeito_por or new.motivo_desfeito is distinct from old.motivo_desfeito then
    raise exception 'Para desfazer a baixa, informe o motivo.';
  end if;

  if new.conferido_em is distinct from old.conferido_em then
    if old.conferido_em is not null then
      raise exception 'Esta baixa já foi conferida.';
    end if;
    if new.desfeito_em is not null then
      raise exception 'Uma baixa desfeita não pode ser conferida.';
    end if;
    new.conferido_em := now();
    if auth.uid() is not null then
      new.conferido_por := auth.uid();
    end if;
  elsif new.conferido_por is distinct from old.conferido_por then
    raise exception 'Para conferir a baixa, use o botão Conferir.';
  end if;
  return new;
end
$$;

------------------------------------------------------------------------------
-- 6. Aviso de pagamento do Asaas
------------------------------------------------------------------------------

-- Chamada pela rota /api/asaas/aviso (com a chave secreta) quando o Asaas
-- avisa que uma cobrança foi paga. Decide tudo numa transação só, com a
-- cobrança travada ("for update"): se o Asaas mandar o mesmo aviso duas vezes
-- ao mesmo tempo, o segundo espera o primeiro e encontra a cobrança já paga.
-- Devolve o que aconteceu:
--   'desconhecida'  a cobrança não é deste sistema (nada gravado)
--   'repetido'      aviso repetido de uma cobrança já paga (nada gravado)
--   'em_dobro'      a mensalidade já tinha baixa: registro no Log da dona
--   'baixa'         baixa "asaas" gravada, e a mensalidade fica paga
-- Vale também para cobrança cancelada: se a baixa manual foi desfeita, o
-- dinheiro que entrou vira a baixa; se não, é pagamento em dobro.
create or replace function public.registrar_pagamento_asaas(p_asaas_id text, p_valor numeric, p_pago_em date)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_cobranca public.cobrancas%rowtype;
  v_onde text;
begin
  select * into v_cobranca from public.cobrancas where asaas_id = p_asaas_id for update;
  if not found then
    return 'desconhecida';
  end if;
  if v_cobranca.situacao = 'paga' then
    return 'repetido';
  end if;

  if exists (
    select 1 from public.pagamentos
    where mensalidade_id = v_cobranca.mensalidade_id and desfeito_em is null
  ) then
    select a.nome || ', ' || m.referencia into v_onde
    from public.mensalidades m join public.alunas a on a.id = m.aluna_id
    where m.id = v_cobranca.mensalidade_id;
    insert into public.logs (quem, acao, tabela, registro_id, descricao)
    values ('Sistema', 'pagamento_em_dobro', 'cobrancas', v_cobranca.id::text,
            coalesce(v_onde, '(mensalidade removida)') || ', R$ ' || replace(to_char(p_valor, 'FM9999990.00'), '.', ','));
    update public.cobrancas set situacao = 'paga' where id = v_cobranca.id;
    return 'em_dobro';
  end if;

  -- A data vem do Asaas. Se o relógio dele estiver à frente do "hoje" do
  -- studio (fuso), a regra "pagamento não pode ser no futuro" recusaria a
  -- baixa para sempre: nesse caso vale hoje.
  insert into public.pagamentos (mensalidade_id, forma, valor_recebido, pago_em)
  values (v_cobranca.mensalidade_id, 'asaas', p_valor, least(p_pago_em, public.hoje_no_studio()));
  update public.cobrancas set situacao = 'paga' where id = v_cobranca.id;
  return 'baixa';
end
$$;

-- Só o servidor (chave secreta). Ninguém da equipe "paga" uma mensalidade por
-- aqui, nem quem descobrir o nome da função.
revoke execute on function public.registrar_pagamento_asaas(text, numeric, date) from public, anon, authenticated;
grant execute on function public.registrar_pagamento_asaas(text, numeric, date) to service_role;
