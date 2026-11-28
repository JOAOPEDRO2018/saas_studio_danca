-- Configurações da dona (versão 0.8.1): lista dos logins da equipe, registro
-- da troca de senha no log e fim das sessões de um login. Rode no SQL Editor
-- depois do 05-mensalidades.sql. Pode rodar de novo sem problema.
--
-- Quem grava a senha nova é o servidor do sistema, com a chave secreta
-- (web/src/app/(painel)/configuracoes/acoes.ts), depois de conferir que é a
-- dona e que a senha dela está certa. O banco não guarda a senha em lugar
-- nenhum além do próprio Supabase Auth, que guarda só o "embaralhado".

------------------------------------------------------------------------------
-- 1. A sessão do crachá ainda existe?
------------------------------------------------------------------------------
-- O login gera um crachá (token) que vale por até 1 hora, e o banco confere só
-- a assinatura dele. Para que trocar a senha tire a pessoa do sistema na hora,
-- as regras de acesso passam a exigir também que a sessão do crachá ainda
-- exista em auth.sessions (encerrar_sessoes, abaixo, apaga as sessões).
create or replace function public.sessao_ativa() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions
    where id = nullif(auth.jwt() ->> 'session_id', '')::uuid and user_id = auth.uid()
  )
$$;

create or replace function public.eh_da_equipe() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.equipe where user_id = auth.uid() and ativa) and public.sessao_ativa()
$$;

create or replace function public.eh_dona() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.equipe where user_id = auth.uid() and perfil = 'dona' and ativa)
    and public.sessao_ativa()
$$;

-- Quem é a pessoa logada, para o sistema (web/src/lib/supabase.ts). Sem linha
-- = fora da equipe, desligada ou com a sessão encerrada: volta para o login.
create or replace function public.membro_da_sessao() returns table (nome text, perfil text)
language sql stable security definer set search_path = ''
as $$
  select e.nome, e.perfil from public.equipe e
  where e.user_id = auth.uid() and e.ativa and public.sessao_ativa()
$$;

revoke execute on function public.sessao_ativa() from public, anon;
grant execute on function public.sessao_ativa() to authenticated;
revoke execute on function public.membro_da_sessao() from public, anon;
grant execute on function public.membro_da_sessao() to authenticated;

------------------------------------------------------------------------------
-- 2. Lista dos logins (tela Configurações, só a dona)
------------------------------------------------------------------------------
-- O e-mail mora em auth.users, que a equipe não lê direto.
create or replace function public.logins_da_equipe()
returns table (user_id uuid, nome text, perfil text, ativa boolean, email text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.eh_dona() then
    raise exception 'Só a dona vê os logins.' using errcode = '42501';
  end if;
  return query
    select e.user_id, e.nome, e.perfil, e.ativa, u.email::text
    from public.equipe e join auth.users u on u.id = e.user_id
    order by (e.perfil <> 'dona'), e.nome;
end
$$;

revoke execute on function public.logins_da_equipe() from public, anon;
grant execute on function public.logins_da_equipe() to authenticated;

------------------------------------------------------------------------------
-- 3. Log da troca de senha
------------------------------------------------------------------------------
alter table public.logs drop constraint if exists logs_acao_check;
alter table public.logs add constraint logs_acao_check check (acao in (
  'criou', 'alterou', 'removeu', 'entrou', 'saiu', 'senha_errada', 'sem_acesso',
  'trocou_senha',         -- a dona trocou a senha de um login
  'confirmacao_errada'    -- a dona errou a própria senha ao confirmar uma troca
));

-- Chamada pelo sistema com o login da dona. Quem fez vem do crachá (não do
-- que o navegador manda), e a senha nunca passa por aqui.
create or replace function public.registrar_troca_de_senha(p_alvo uuid, p_acao text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_alvo text;
begin
  if p_acao not in ('trocou_senha', 'confirmacao_errada') then
    raise exception 'Ação inválida: %', p_acao;
  end if;
  if not public.eh_dona() then
    raise exception 'Só a dona troca senhas.' using errcode = '42501';
  end if;
  select nome into v_alvo from public.equipe where user_id = p_alvo;
  if v_alvo is null then
    raise exception 'Login fora da equipe.';
  end if;
  insert into public.logs (user_id, quem, acao, tabela, registro_id, descricao)
  select e.user_id, e.nome, p_acao, 'equipe', p_alvo::text, v_alvo
  from public.equipe e where e.user_id = auth.uid();
end
$$;

revoke execute on function public.registrar_troca_de_senha(uuid, text) from public, anon;
grant execute on function public.registrar_troca_de_senha(uuid, text) to authenticated;

------------------------------------------------------------------------------
-- 4. Fim das sessões de um login (só o servidor, com a chave secreta)
------------------------------------------------------------------------------
-- Apaga as sessões; os "tokens de renovação" delas vão junto. Todo aparelho
-- com aquele login precisa entrar de novo. Devolve quantas sessões apagou.
create or replace function public.encerrar_sessoes(p_user uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
begin
  delete from auth.sessions where user_id = p_user;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

revoke execute on function public.encerrar_sessoes(uuid) from public, anon, authenticated;
grant execute on function public.encerrar_sessoes(uuid) to service_role;
