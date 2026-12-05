-- Etapa 10a: cobrança automática às 9h e WhatsApp pelo Asaas.
-- Rode depois de 01 a 07, no SQL Editor. Pode ser rodado de novo sem estragar
-- nada (cada parte confere se já existe).
-- Regras de negócio: docs/superpowers/specs/2026-12-05-etapa10a-rotina-whatsapp-design.md

-- O que foi configurado no cliente do Asaas da última vez: o celular e se as
-- notificações (WhatsApp) ficaram ligadas. Antes de cada cobrança o sistema
-- compara com o cadastro da aluna; se o celular mudou (ou o modo de teste
-- mudou), atualiza o cliente no Asaas, para a mensagem não ir para o número
-- antigo. Celular vazio = desconhecido (clientes da Etapa 9): força a
-- atualização na próxima cobrança.
alter table clientes_asaas add column if not exists telefone text;
alter table clientes_asaas add column if not exists notificacoes boolean not null default false;
