-- Etapa 8: mensalidades automáticas, baixa manual com comprovante e campo
-- Responsável. Rode depois de 01 a 04, no SQL Editor. Pode ser rodado de novo
-- sem estragar nada (cada parte confere se já existe).
-- Regras de negócio: docs/superpowers/specs/2026-11-28-etapa8-mensalidades-design.md

-- "Hoje" no horário do studio. O servidor do banco roda em UTC: das 21h à
-- meia-noite, current_date já seria o dia seguinte.
create or replace function public.hoje_no_studio() returns date
language sql stable set search_path = ''
as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

------------------------------------------------------------------------------
-- 0. Equipe: desligar alguém sem apagar
------------------------------------------------------------------------------

-- Quem já deu baixa não pode ser apagado da equipe (o histórico precisa saber
-- quem foi). Para tirar o acesso: update equipe set ativa = false where ...
-- Pessoa inativa não passa nas regras de acesso e o sistema não a deixa entrar.
alter table equipe add column if not exists ativa boolean not null default true;

create or replace function public.eh_da_equipe() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.equipe where user_id = auth.uid() and ativa)
$$;

create or replace function public.eh_dona() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.equipe where user_id = auth.uid() and perfil = 'dona' and ativa)
$$;

------------------------------------------------------------------------------
-- 1. Alunas: responsável e "cobrar desde"
------------------------------------------------------------------------------

-- Quem responde pela aluna (mãe, pai...). Opcional: alunas adultas não têm.
alter table alunas add column if not exists responsavel text;

-- A partir de quando a aluna paga: a primeira mensalidade é a do primeiro
-- vencimento nesse dia ou depois. É a data do cadastro, ou a da reativação.
alter table alunas add column if not exists cobrar_desde date;
update alunas set cobrar_desde = (criada_em at time zone 'America/Sao_Paulo')::date where cobrar_desde is null;
alter table alunas alter column cobrar_desde set default public.hoje_no_studio();
alter table alunas alter column cobrar_desde set not null;

-- Quem decide o "cobrar desde" é o banco, não a tela: senão alguém poderia
-- empurrar a data para o futuro e a aluna nunca mais teria mensalidade, sem
-- nada aparecer na tela. Para a equipe logada: no cadastro é hoje; na
-- reativação vira hoje (os meses inativa não são cobrados); fora isso não
-- muda. Sem pessoa logada (servidor, SQL Editor) vale o que vier, menos na
-- reativação, que é sempre hoje.
create or replace function public.reativar_cobranca() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not old.ativa and new.ativa then
    new.cobrar_desde := public.hoje_no_studio();
  elsif auth.uid() is not null then
    new.cobrar_desde := case when tg_op = 'INSERT' then public.hoje_no_studio() else old.cobrar_desde end;
  end if;
  return new;
end
$$;

drop trigger if exists reativar_cobranca on alunas;
create trigger reativar_cobranca before insert or update on alunas
  for each row execute function public.reativar_cobranca();

-- Ninguém da equipe apaga aluna (nenhuma tela apaga: quem sai fica inativa).
-- Antes a regra era "pode tudo", e apagar a aluna levava junto, em cascata,
-- as mensalidades em aberto dela: uma dívida podia sumir sem rastro na tela.
drop policy if exists "equipe acessa alunas" on alunas;
drop policy if exists "equipe le alunas" on alunas;
create policy "equipe le alunas" on alunas
  for select to authenticated using ((select public.eh_da_equipe()));
drop policy if exists "equipe cadastra alunas" on alunas;
create policy "equipe cadastra alunas" on alunas
  for insert to authenticated with check ((select public.eh_da_equipe()));
drop policy if exists "equipe edita alunas" on alunas;
create policy "equipe edita alunas" on alunas
  for update to authenticated
  using ((select public.eh_da_equipe())) with check ((select public.eh_da_equipe()));

-- E mesmo por fora (chave secreta, SQL Editor), apagar uma aluna que tem
-- mensalidade é recusado, em vez de apagar as mensalidades junto.
alter table mensalidades drop constraint if exists mensalidades_aluna_id_fkey;
alter table mensalidades add constraint mensalidades_aluna_id_fkey
  foreign key (aluna_id) references alunas (id) on delete restrict;

------------------------------------------------------------------------------
-- 2. Geração das mensalidades
------------------------------------------------------------------------------

-- Cria a mensalidade do mês de cada aluna ativa que ainda não tem, com o valor
-- e o dia de vencimento do cadastro. Pode rodar quantas vezes for: o
-- "on conflict do nothing" usa a regra unique (aluna_id, referencia) da tabela
-- e não duplica nada. p_aluna: só essa aluna (usado logo depois de cadastrar).
-- p_hoje: um "hoje" de mentira, só para os testes. Devolve quantas criou.
create or replace function public.gerar_mensalidades(p_aluna uuid default null, p_hoje date default null)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  dia date := coalesce(p_hoje, public.hoje_no_studio());
  ano integer := extract(year from dia);
  mes integer := extract(month from dia);
  criadas integer;
begin
  insert into public.mensalidades (aluna_id, referencia, vencimento, valor)
  select a.id, to_char(dia, 'YYYY-MM'), make_date(ano, mes, a.dia_vencimento), a.valor_mensalidade
  from public.alunas a
  where a.ativa
    and (p_aluna is null or a.id = p_aluna)
    and make_date(ano, mes, a.dia_vencimento) >= a.cobrar_desde
  on conflict (aluna_id, referencia) do nothing;
  get diagnostics criadas = row_count;
  return criadas;
end
$$;

-- Só o servidor (chave secreta) e o agendador rodam a geração.
revoke execute on function public.gerar_mensalidades(uuid, date) from public, anon, authenticated;
grant execute on function public.gerar_mensalidades(uuid, date) to service_role;

------------------------------------------------------------------------------
-- 3. Pagamentos: o "livro-caixa" das baixas
------------------------------------------------------------------------------

-- Cada baixa é uma linha nova. Ninguém altera nem apaga: a dona confere ou
-- desfaz (com motivo), e a linha desfeita continua aqui, como histórico.
create table if not exists pagamentos (
  id uuid primary key default gen_random_uuid(),
  mensalidade_id uuid not null references mensalidades (id) on delete restrict,
  forma text not null check (forma in ('dinheiro', 'pix', 'cartao', 'asaas')),
  valor_recebido numeric(10, 2) not null check (valor_recebido > 0),
  pago_em date not null,
  comprovante text,                         -- caminho da foto no balde "comprovantes"
  registrado_por uuid default auth.uid() references equipe (user_id),
  registrado_em timestamptz not null default now(),
  conferido_por uuid references equipe (user_id),
  conferido_em timestamptz,
  desfeito_por uuid references equipe (user_id),
  desfeito_em timestamptz,
  motivo_desfeito text,
  -- Baixa manual (tudo menos o Asaas) sempre tem foto e quem registrou.
  constraint baixa_manual_completa check (forma = 'asaas' or (comprovante is not null and registrado_por is not null))
);

-- No máximo uma baixa valendo por mensalidade (duas pessoas ao mesmo tempo,
-- ou um duplo clique, esbarram aqui). As desfeitas não contam.
create unique index if not exists pagamentos_um_valendo on pagamentos (mensalidade_id) where desfeito_em is null;

-- Uma foto, uma baixa.
create unique index if not exists pagamentos_comprovante_unico on pagamentos (comprovante) where comprovante is not null;

alter table pagamentos enable row level security;

-- Antes de gravar uma baixa nova. Roda com a permissão de quem grava (sem
-- "security definer"): a equipe enxerga as fotos do balde pelas regras do
-- Storage, e a chave secreta enxerga tudo.
create or replace function public.validar_pagamento_novo() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.registrado_em := now();
  new.conferido_por := null;
  new.conferido_em := null;
  new.desfeito_por := null;
  new.desfeito_em := null;
  new.motivo_desfeito := null;
  if new.pago_em > public.hoje_no_studio() then
    raise exception 'A data do pagamento não pode ser no futuro.';
  end if;
  -- A foto precisa existir de verdade no balde, não ser um arquivo vazio e ser
  -- desta baixa: o nome dela leva o id do pagamento (AAAA/MM/<id>.jpg). Assim
  -- a foto de uma baixa não serve de "comprovante" para outra.
  if new.forma <> 'asaas' and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'comprovantes'
      and o.name = new.comprovante
      and o.name like '%/' || new.id::text || '.%'
      and coalesce((o.metadata ->> 'size')::bigint, 0) > 0
  ) then
    raise exception 'Anexe a foto do comprovante.';
  end if;
  return new;
end
$$;

drop trigger if exists validar_pagamento_novo on pagamentos;
create trigger validar_pagamento_novo before insert on pagamentos
  for each row execute function public.validar_pagamento_novo();

-- Antes de alterar uma baixa: só conferir ou desfazer. Vale para todo mundo,
-- inclusive a chave secreta. Quem conferiu ou desfez e quando, o banco
-- preenche sozinho (com a pessoa logada; sem pessoa logada, fica o que veio).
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

drop trigger if exists proteger_pagamento on pagamentos;
create trigger proteger_pagamento before update on pagamentos
  for each row execute function public.proteger_pagamento();

-- Depois de cada mudança: a data de pagamento da mensalidade passa a ser a da
-- baixa que vale (ou nenhuma). Assim as telas continuam lendo paga_em, mas
-- quem decide se está paga é a tabela pagamentos.
create or replace function public.atualizar_paga_em() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  alvo uuid := coalesce(new.mensalidade_id, old.mensalidade_id);
  data_paga date;
begin
  select p.pago_em into data_paga from public.pagamentos p where p.mensalidade_id = alvo and p.desfeito_em is null;
  update public.mensalidades set paga_em = data_paga where id = alvo and paga_em is distinct from data_paga;
  return null;
end
$$;

drop trigger if exists atualizar_paga_em on pagamentos;
create trigger atualizar_paga_em after insert or update or delete on pagamentos
  for each row execute function public.atualizar_paga_em();

------------------------------------------------------------------------------
-- 4. Regras de acesso (RLS)
------------------------------------------------------------------------------

-- Mensalidades: a equipe só lê. Quem cria é a geração automática; quem marca
-- como paga é a tabela pagamentos. Antes desta etapa a equipe podia tudo.
drop policy if exists "equipe acessa mensalidades" on mensalidades;
drop policy if exists "equipe le mensalidades" on mensalidades;
create policy "equipe le mensalidades" on mensalidades
  for select to authenticated
  using ((select public.eh_da_equipe()));

-- Pagamentos: a equipe lê e registra baixa manual em nome próprio, sempre com
-- foto; só a dona altera (conferir ou desfazer, ver proteger_pagamento);
-- ninguém apaga (não há regra de delete).
drop policy if exists "equipe le pagamentos" on pagamentos;
create policy "equipe le pagamentos" on pagamentos
  for select to authenticated
  using ((select public.eh_da_equipe()));

drop policy if exists "equipe registra baixa manual" on pagamentos;
create policy "equipe registra baixa manual" on pagamentos
  for insert to authenticated
  with check (
    (select public.eh_da_equipe())
    and registrado_por = (select auth.uid())
    and forma in ('dinheiro', 'pix', 'cartao')
    and comprovante is not null
  );

-- A dona vê o nome de toda a equipe, para saber quem deu cada baixa na
-- Conferência. A recepção continua vendo só o próprio cadastro (03-login.sql).
drop policy if exists "dona ve a equipe" on equipe;
create policy "dona ve a equipe" on equipe
  for select to authenticated
  using ((select public.eh_dona()));

drop policy if exists "dona confere e desfaz" on pagamentos;
create policy "dona confere e desfaz" on pagamentos
  for update to authenticated
  using ((select public.eh_dona())) with check ((select public.eh_dona()));

------------------------------------------------------------------------------
-- 5. Logs: as baixas entram no rastreio da dona
------------------------------------------------------------------------------

-- Mesma função do 04-logs.sql, com duas mudanças: o "onde" de pagamentos
-- (aluna e mês da mensalidade) e alguns campos técnicos a mais ignorados.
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

drop trigger if exists registrar_alteracao on pagamentos;
create trigger registrar_alteracao after insert or update or delete on pagamentos
  for each row execute function public.registrar_alteracao();

------------------------------------------------------------------------------
-- 6. Fotos dos comprovantes (Storage)
------------------------------------------------------------------------------

-- Balde privado: só a equipe logada envia e vê. Até 2 MB por foto (o sistema
-- reduz a foto no celular antes de enviar).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Ninguém troca nem apaga uma foto (não há regra de update nem de delete).
drop policy if exists "equipe envia comprovantes" on storage.objects;
create policy "equipe envia comprovantes" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'comprovantes' and (select public.eh_da_equipe()));

drop policy if exists "equipe ve comprovantes" on storage.objects;
create policy "equipe ve comprovantes" on storage.objects
  for select to authenticated
  using (bucket_id = 'comprovantes' and (select public.eh_da_equipe()));

------------------------------------------------------------------------------
-- 7. Agendador: gera as mensalidades todo dia às 3h de Brasília
------------------------------------------------------------------------------

-- O pg_cron é o "despertador" do Postgres. O horário dele é UTC: 06:00 UTC =
-- 03:00 em Brasília. Rodar todo dia (e não só no dia 1) pega aluna nova e
-- reativada no meio do mês, e um dia que falhe é corrigido no seguinte.
-- Se der erro aqui dizendo que a extensão não pode ser criada, ative o
-- pg_cron em Database → Extensions no painel do Supabase e rode de novo.
-- Na Etapa 10 a rotina diária da AWS passa a chamar a mesma função e este
-- agendamento é desligado: select cron.unschedule('gerar-mensalidades');
create extension if not exists pg_cron;
select cron.schedule('gerar-mensalidades', '0 6 * * *', $$select public.gerar_mensalidades()$$);
