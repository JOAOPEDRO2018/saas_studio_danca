# Ficha cadastral e cobrança pelo Asaas (sandbox) — Plano de implementação (0.9.0)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a aluna ganha a ficha cadastral completa; uma mensalidade atrasada gera, por botão, uma cobrança no Asaas (boleto com Pix, com multa de 2%, vencendo em 3 dias); o aviso de pagamento do Asaas dá a baixa sozinho; e a baixa manual cancela a cobrança aberta.

**Architecture:**
- **Banco** (`supabase/07-asaas.sql`):
  - colunas novas em `alunas`;
  - as tabelas `clientes_asaas` (CPF → cliente) e `cobrancas`, que a equipe só lê;
  - a função `registrar_pagamento_asaas`, que decide de forma atômica o que um aviso de pagamento faz (baixa, repetido, em dobro ou desconhecido);
  - a trava que impede desfazer uma baixa "asaas".
- **No app, regras puras testadas com `node:test`:**
  - `cadastro.ts`: validação da ficha;
  - `cobranca.ts`: quem paga, valor, vencimento e limite do lote;
  - `aviso-asaas.ts`: token e leitura do aviso.
- **No app, as peças que falam com o Asaas e com o banco:**
  - `asaas.ts`: cliente HTTP do Asaas, sem `server-only`, para os scripts usarem;
  - `gerar-cobrancas.ts`: a função compartilhada que o botão chama agora e a rotina da Etapa 10 vai chamar.
- **A rota `/api/asaas/aviso`:** recebe o webhook.

**Tech Stack:** Next 16.4.6 (Server Actions, Route Handler), Supabase Postgres, API v3 do Asaas (sandbox `https://api-sandbox.asaas.com/v3`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-28-etapa9-asaas-design.md`

## Global Constraints

- Textos em português do Brasil, no tom das telas atuais. Formulários dentro de `DescartaAoSair`. Leitura de data e banco depois de `await connection()` e dentro de `<Suspense>`.
- Cobrança:
  - valor = `comMulta(valor)` (2%, sem juros);
  - vencimento = hoje (Brasília) + 3 dias;
  - `billingType: "BOLETO"`;
  - **não enviar** `fine`, `interest` nem `discount`;
  - `externalReference` = id da mensalidade.
- Lote ("Gerar cobranças atrasadas" e a rotina futura): só mensalidades vencidas há **no máximo 30 dias**. O botão individual não tem limite.
- Cliente no Asaas: `name`, `cpfCnpj`, `mobilePhone` (DDD + número, sem o 55), `email` se houver, `notificationDisabled: true`. Procurar antes por `GET /v3/customers?cpfCnpj=`. Guardar em `clientes_asaas`.
- Cabeçalhos do Asaas: `access_token: <chave>`, `Content-Type: application/json`, `User-Agent: IsaDance/<versão>`.
- Variáveis: `ASAAS_URL`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`.
  - O Next expande `$` nos arquivos `.env`. Por isso, nos arquivos `.env`, a chave é escrita como `\$aact_...`, e `configAsaas()` tira a barra.
  - Se a chave não começar com `$aact_`, `configAsaas()` lança a mensagem: "A chave do Asaas chegou cortada. No arquivo .env, escreva \$aact_... (com a barra antes do $)."
- Webhook:
  - só aceita `asaas-access-token` igual a `ASAAS_WEBHOOK_TOKEN`, comparado em tempo constante; senão responde 401;
  - qualquer aviso aceito responde **200** (o Asaas conta como falha qualquer outro código e pausa a fila depois de 15 seguidas);
  - erro do banco responde 500, para o Asaas tentar de novo.
- O evento que dá baixa é `PAYMENT_RECEIVED`. `billingType === "RECEIVED_IN_CASH"` é ignorado em produção e **aceito só quando `ASAAS_URL` contém `sandbox`**. A justificativa está no Ruling R1.
- LGPD: CPF, nascimento, restrição médica e o corpo do aviso **nunca** vão para `console.*`, URL nem mensagem de erro. A chave do Asaas nunca aparece em log, erro nem tela.
- Só CPFs fictícios válidos nos testes e nos dados de demonstração.
- O SQL é rodado **pelo usuário**, antes do push. Antes do push, conferir que o intervalo de commits não tem `sb_secret_`, `sb_publishable_` nem `$aact_` com valor, nem `.env` além do `.env.example`.
- Arquivos com CRLF: editar com a ferramenta Edit.
- Versão 0.9.0.

**Ruling R1 (decidido no plano):** pela documentação, o sandbox não tem botão nem API para simular pagamento de boleto ou Pix. O único jeito documentado é "confirmar recebimento em dinheiro" (`receiveInCash`), que gera `PAYMENT_RECEIVED` com `billingType: RECEIVED_IN_CASH`. A especificação proíbe que isso dê baixa (o dinheiro do studio tem baixa manual com foto). Então a regra vale em produção, e no sandbox o `RECEIVED_IN_CASH` é aceito para dar para testar. **Custo se estiver errado:** nenhum em produção, porque a exceção depende da URL do sandbox.

## Review Focus

1. **`$` da chave do Asaas cortado** pelo `.env` do Next. A pessoa via "chave inválida" sem entender. → teste `configAsaas recusa chave cortada e tira a barra` (Task 4).
2. **Aviso do Asaas mandado para /login pelo `proxy.ts`** (307). O Asaas conta como falha e pausa a fila. → verificação "aviso sem token responde 401, não redireciona" (Task 6).
3. **Duplo clique ou duas pessoas** gerando a cobrança da mesma mensalidade. Precisa ficar uma só aberta, e a cobrança órfã criada no Asaas é cancelada. → verificação "gerar duas vezes a mesma mensalidade deixa uma cobrança aberta" (Task 4).
4. **Data do pagamento do Asaas "no futuro" para o banco** (fuso). O gatilho de `pagamentos` recusaria, e o aviso falharia para sempre. → caso "data futura vira hoje" no script (Task 1/4).
5. **Aluna antiga sem CPF nem nascimento** sendo editada: precisa salvar, mostrar o aviso, e não pode apagar o responsável. → teste `validarCadastroAluna: aluna antiga sem dados salva` (Task 2) e passo de navegador (Task 3).

---

### Task 1: Banco — `supabase/07-asaas.sql` e as travas

**Files:**
- Create: `supabase/07-asaas.sql`
- Modify: `supabase/testes/05-travas.sql` (cabeçalho: rodar depois de 05, 06 e 07; casos novos)

**Interfaces:**
- Produces (todas idempotentes: `add column if not exists`, `drop constraint if exists` antes do `add`, `create table if not exists`, `drop trigger/policy if exists`):
  - `alunas` ganha:
    - `data_nascimento date`, `cpf text`, `email text`;
    - `endereco text`, `bairro text`, `cidade text`, `uf text`, `cep text`;
    - `responsavel_cpf text`, `responsavel_telefone text`, `restricao_medica text`;
    - checks: `cpf ~ '^\d{11}$'`, `responsavel_cpf ~ '^\d{11}$'`, `uf ~ '^[A-Z]{2}$'`, `cep ~ '^\d{8}$'` (nulos passam).
  - `clientes_asaas(cpf text primary key check (cpf ~ '^\d{11}$'), asaas_id text not null unique, criado_em timestamptz not null default now())`: RLS ligado, **sem** regras (só a chave secreta).
  - `cobrancas`:
    - colunas: `id uuid pk default gen_random_uuid()`, `mensalidade_id uuid not null references mensalidades on delete restrict`, `asaas_id text not null unique`, `valor numeric(10,2) not null check (valor > 0)`, `vencimento date not null`, `link text not null`, `situacao text not null default 'aberta' check (situacao in ('aberta','paga','cancelamento_pendente','cancelada'))`, `pedida_por uuid references equipe(user_id)`, `criada_em timestamptz not null default now()`;
    - índice único parcial `cobrancas_uma_aberta on (mensalidade_id) where situacao in ('aberta','cancelamento_pendente')`;
    - RLS: só `"equipe le cobrancas"` (select, `eh_da_equipe()`).
  - `registrar_alteracao()` redefinida (cópia da do 05) com o caso `when 'cobrancas'` igual ao de `pagamentos`, e o gatilho `registrar_alteracao` em `cobrancas`.
  - `logs_acao_check` recriado com a lista do 06 + `'pagamento_em_dobro'`.
  - `proteger_pagamento()` redefinida (cópia da do 05) com, logo no começo do ramo de desfazer: `if old.forma = 'asaas' then raise exception 'Uma baixa do Asaas não pode ser desfeita pelo sistema.'; end if;`.
  - `registrar_pagamento_asaas(p_asaas_id text, p_valor numeric, p_pago_em date) returns text`: `security definer`, `search_path = ''`, executável **só** por `service_role`. Faz, em ordem:
    1. `select ... for update` da cobrança pelo `asaas_id`. Se não achar, devolve `'desconhecida'`.
    2. Se `situacao = 'paga'`, devolve `'repetido'`.
    3. Se a mensalidade já tem baixa valendo (`desfeito_em is null`):
       - insere em `logs`: `acao 'pagamento_em_dobro'`, `quem 'Sistema'`, `tabela 'cobrancas'`, `registro_id` = id da cobrança, `descricao` = "<aluna>, <referência>, R$ <valor>";
       - marca a cobrança `'paga'`;
       - devolve `'em_dobro'`.
    4. Senão:
       - insere em `pagamentos`: `forma 'asaas'`, `valor_recebido p_valor`, `pago_em least(p_pago_em, public.hoje_no_studio())`;
       - marca a cobrança `'paga'`;
       - devolve `'baixa'`.
    - Vale para a cobrança em qualquer situação, inclusive `cancelada` e `cancelamento_pendente` (spec, item 5).

- [ ] **Step 1: Escrever os casos novos em `05-travas.sql`** (de 24 para 31), no estilo `teste_travas_linha`:
  - a recepção não insere em `cobrancas`;
  - a dona não altera `cobrancas`;
  - a recepção lê `cobrancas` (1 linha de teste criada como admin);
  - a recepção lê 0 linhas de `clientes_asaas`;
  - a dona não desfaz uma baixa `forma='asaas'`, e a mensagem contém "Asaas";
  - `authenticated` não executa `registrar_pagamento_asaas`;
  - uma segunda cobrança `aberta` da mesma mensalidade é recusada (como admin, `unique_violation`).
- [ ] **Step 2: Escrever `07-asaas.sql`** com tudo do bloco Produces, comentado em português como os anteriores (o 05 é o modelo).
- [ ] **Step 3: Passo do usuário.** Pedir que rode o `07-asaas.sql` e depois o `05-travas.sql` no SQL Editor.
  - Expected: o relatório termina com "31 ok" e "0 falha(s)".
  - Esta é uma parada: o resto do plano depende do 07 aplicado.
- [ ] **Step 4: Commit**: `git add supabase/07-asaas.sql supabase/testes/05-travas.sql`, com a mensagem "Etapa 9: banco da ficha cadastral e das cobranças do Asaas".

### Task 2: Regras puras — ficha, cobrança e aviso

**Files:**
- Create: `web/src/lib/cadastro.ts`, `web/src/lib/cadastro.test.ts`
- Create: `web/src/lib/cobranca.ts`, `web/src/lib/cobranca.test.ts`
- Create: `web/src/lib/aviso-asaas.ts`, `web/src/lib/aviso-asaas.test.ts`

**Interfaces** (imports relativos com `.ts`, como os outros de `lib/`):

**`cadastro.ts`, as funções de cada campo:**
- `normalizarCpf(texto: string): string | null`: 11 dígitos com os verificadores certos; recusa os 11 dígitos iguais.
- `normalizarCep(texto: string): string | null`: 8 dígitos.
- `normalizarUf(texto: string): string | null`: uma das 27 siglas, em maiúsculas.
- `emailValido(texto: string): boolean`.
- `lerNascimento(texto: string, hoje: Date): Date | null`: "AAAA-MM-DD"; a data precisa ser real, não futura, e de 1900 em diante.
- `idadeEm(nascimento: Date, hoje: Date): number`.
- `ehMenor(nascimento: Date, hoje: Date): boolean`: idade < 18.

**`cadastro.ts`, `validarCadastroAluna(campos: Record<string, string>, hoje: Date, nova: boolean): { erros: Record<string, string>; aluna: CadastroAluna }`:**
- `CadastroAluna` tem as colunas do banco: `nome`, `whatsapp`, `data_nascimento` ("AAAA-MM-DD" | null), `cpf`, `email`, `endereco`, `bairro`, `cidade`, `uf`, `cep`, `responsavel`, `responsavel_cpf`, `responsavel_telefone`, `restricao_medica`. Campo vazio vira `null`.
- Nomes dos campos no formulário: `nome`, `dataNascimento`, `cpf`, `whatsapp`, `email`, `endereco`, `bairro`, `cidade`, `uf`, `cep`, `responsavel`, `responsavelCpf`, `responsavelTelefone`, `temRestricao` ("sim"/"nao"), `restricaoMedica`.
- Nome e WhatsApp continuam obrigatórios sempre, com as mensagens atuais de `alunas/acoes.ts`.
- **Só quando `nova`:**
  - nascimento obrigatório;
  - aluna menor: `responsavel`, `responsavelCpf` e `responsavelTelefone` obrigatórios;
  - aluna maior: `cpf` obrigatório.
- **Sempre:** campo preenchido precisa ser válido.
- `restricao_medica` = o texto se `temRestricao === "sim"`, senão `null`.
- Mensagens exatas:

| Caso | Mensagem |
|---|---|
| Sem data de nascimento | "Informe a data de nascimento." |
| Data de nascimento inválida | "Data de nascimento inválida." |
| CPF com dígitos errados | "CPF inválido. Confira os 11 números." |
| Aluna maior sem CPF | "Informe o CPF da aluna (é ela quem paga)." |
| Aluna menor sem CPF do responsável | "Informe o CPF do responsável (é quem paga)." |
| Sem nome do responsável | "Informe o nome do responsável." |
| Sem telefone do responsável | "Informe o celular do responsável com DDD." |
| E-mail inválido | "E-mail inválido." |
| UF inválida | "UF inválida." |
| CEP inválido | "O CEP precisa ter 8 números." |
| Restrição "sim" sem o "Qual?" | "Conte qual é a restrição médica." |

**`cobranca.ts`:**
- `type DadosPagador = { nome: string; cpf: string | null; whatsapp: string; email: string | null; dataNascimento: Date | null; responsavel: string | null; responsavelCpf: string | null; responsavelTelefone: string | null }`.
- `type Pagador = { nome: string; cpf: string; telefone: string; email: string | null }`. `telefone` vai sem o 55: "11984521100".
- `quemPaga(a: DadosPagador, hoje: Date): { pagador: Pagador } | { falta: string }`:
  - aluna menor → o responsável, sem e-mail;
  - aluna maior → a aluna;
  - mensagens de `falta`, nesta ordem: "Falta a data de nascimento", "Falta o nome do responsável", "Falta o celular do responsável", "Falta o CPF de quem paga".
- `valorDaCobranca(valor: number): number`: o `comMulta` de `mensalidades.ts`.
- `vencimentoDaCobranca(hoje: Date): string`: "AAAA-MM-DD" de hoje + 3 dias.
- `entraNoLote(m: { vencimento: Date; pagaEm: Date | null }, hoje: Date): boolean`: atrasada e vencida há no máximo 30 dias.

**`aviso-asaas.ts`:**
- `tokenConfere(recebido: string | null, esperado: string): boolean`: `timingSafeEqual` sobre o sha256 dos dois; `esperado` vazio → `false`.
- `type AvisoPagamento = { asaasId: string; valor: number; pagoEm: string }`.
- `lerAviso(corpo: unknown, sandbox: boolean): AvisoPagamento | null`:
  - só `event === "PAYMENT_RECEIVED"`;
  - `payment.id` texto, `payment.value` > 0;
  - `pagoEm` = `payment.paymentDate ?? payment.clientPaymentDate`, no formato AAAA-MM-DD;
  - `billingType === "RECEIVED_IN_CASH"` → `null`, a menos que `sandbox`;
  - qualquer formato inesperado → `null`, sem lançar erro.

- [ ] **Step 1: Escrever os testes**, entre eles:
  - `normalizarCpf`: `"529.982.247-25"` → `"52998224725"`; `"52998224724"` → null; `"11111111111"` → null.
  - `ehMenor`: hoje 2026-11-28, nascimento 2008-11-28 → false (fez 18 hoje); 2008-11-29 → true.
  - `validarCadastroAluna`:
    - nova, menor, sem CPF do responsável → erro com a mensagem exata;
    - nova, maior, sem CPF → erro;
    - **aluna antiga sem dados salva** (`nova=false`, só nome e WhatsApp) → sem erros, e `responsavel` preservado;
    - CPF preenchido inválido na edição → erro;
    - `temRestricao=sim` vazio → erro.
  - `quemPaga`: menor → pagador é o responsável, com telefone sem 55; maior sem CPF → `{ falta: "Falta o CPF de quem paga" }`; sem nascimento → "Falta a data de nascimento".
  - `valorDaCobranca(128.75)` → 131.33.
  - `vencimentoDaCobranca(28/11/2026)` → "2026-12-01".
  - `entraNoLote`: vencida há 30 dias → true; 31 dias → false; paga → false; vence hoje → false.
  - `tokenConfere`: igual → true; diferente, nulo ou esperado vazio → false.
  - `lerAviso`:
    - `PAYMENT_RECEIVED` + `BOLETO` → aviso;
    - `PAYMENT_CREATED` → null;
    - `RECEIVED_IN_CASH` → null com `sandbox=false` e aviso com `sandbox=true`;
    - `corpo = "x"` → null.
- [ ] **Step 2:** `cd web && npm test`. Expected: falha porque os módulos não existem.
- [ ] **Step 3:** implementar os três módulos.
- [ ] **Step 4:** `cd web && npm test`. Expected: todos passam (os 60 antigos mais os novos).
- [ ] **Step 5: Commit** "Etapa 9: regras da ficha cadastral, da cobrança e do aviso do Asaas".

### Task 3: Ficha cadastral na tela da aluna

**Files:**
- Modify: `web/src/lib/dados.ts`: `Aluna` ganha os campos da ficha, em camelCase (`dataNascimento: Date | null`, `cpf`, `email`, `endereco`, `bairro`, `cidade`, `uf`, `cep`, `responsavelCpf`, `responsavelTelefone`, `restricaoMedica`); atualizar `colunasAluna`, `LinhaAluna` e `paraAluna` (data via `lerData`).
- Modify: `web/src/app/(painel)/alunas/acoes.ts`: usar `validarCadastroAluna(campos, await hoje(), id === null)` e gravar `aluna` + `dia_vencimento`, `valor_mensalidade`, `ativa`.
- Modify: `web/src/app/(painel)/alunas/formulario-aluna.tsx`, e as páginas `nova` e `[id]`, que passam a prop `hojeIso`.
- Create: `web/scripts/completar-demo.ts`

**Interfaces:**
- Consumes: `validarCadastroAluna`, `ehMenor`, `quemPaga` (Task 2).
- `FormularioAluna` recebe `{ aluna?: Aluna; turmas: Turma[]; hojeIso: string }`. `hojeIso` vem do servidor (`hoje()`), para a idade calculada no navegador não divergir.
- **Blocos**, nesta ordem e com títulos simples (`<h2>`): Aluna, Endereço, Responsável, Saúde, Turmas e cobrança.
  - Os campos de data, e-mail e CEP usam `type="date"`, `type="email"` e `inputMode="numeric"`.
- **Bloco Responsável:** aparece se a aluna é menor, ou se falta a data, ou se já existe algum dado de responsável. O estado é recalculado no `onChange` da data.
  - Escondido, os campos continuam no formulário (`hidden`) com o valor atual, para salvar não apagar nada.
- **Saúde:** dois rádios, "Não" e "Sim". O campo "Qual?" aparece com "Sim".
- **Aviso na edição de aluna sem os dados de quem paga:** um `Cartao` âmbar no topo do formulário, com o texto "{falta}: a cobrança no Asaas não pode ser gerada." (o `falta` vem de `quemPaga`).
- `completar-demo.ts` (rodar com `node --env-file=.env.local scripts/completar-demo.ts`):
  - para as 8 alunas de demonstração (nomes do `dados-demo.mjs`), grava data de nascimento e CPFs fictícios válidos, gerados com `normalizarCpf` para conferir;
  - Beatriz, Helena, Sofia e Valentina ficam menores, com responsável fictício (nome, CPF e celular);
  - Camila, Laura, Marina e Patrícia ficam maiores, com CPF próprio;
  - recusa rodar se não achar exatamente essas 8 alunas;
  - não imprime CPF.

- [ ] **Step 1:** atualizar `dados.ts` e `acoes.ts`. Rodar `npx tsc --noEmit`; Expected: só os erros do formulário, que ainda não usa os campos.
- [ ] **Step 2:** reescrever o formulário com os blocos. Rodar `npx tsc --noEmit` e `npm run lint`; Expected: limpos.
- [ ] **Step 3:** escrever e rodar `completar-demo.ts`. Expected: "8 alunas completadas".
- [ ] **Step 4: Navegador** (servidor de dev na 3010, sessão que o usuário já abriu; nunca digitar credenciais; mirar o formulário por `getElementById('nome').form`, nunca "o primeiro submit"), em largura de 390 px:
  1. Nova aluna menor sem CPF do responsável → mensagem exata.
  2. Corrigir e salvar → aparece na lista.
  3. Editar uma aluna antiga sem nascimento (criar uma pelo script, sem os campos novos) → aviso âmbar; salvar uma troca de turma funciona; o responsável continua salvo.
  4. Data de maior de idade → o bloco Responsável some, e os valores continuam no formulário.
- [ ] **Step 5:** `cd web && npm test`. Expected: tudo passa.
- [ ] **Step 6: Commit** "Etapa 9: ficha cadastral completa na tela da aluna".

### Task 4: Cliente do Asaas e a função compartilhada de gerar cobranças

**Pré-requisito do usuário (pedir no começo da Task 1, para ele fazer enquanto as Tasks 1–3 andam):**
- criar a conta no sandbox do Asaas e gerar a chave de API;
- inventar a senha do aviso (de 32 a 255 caracteres, sem espaço);
- pôr no `web/.env.local`:
  - `ASAAS_URL=https://api-sandbox.asaas.com/v3`;
  - `ASAAS_API_KEY=\$aact_...`;
  - `ASAAS_WEBHOOK_TOKEN=...`;
- na conta do sandbox, não configurar multa nem juros padrão.

**Files:**
- Create: `web/src/lib/asaas.ts`, `web/src/lib/asaas.test.ts`
- Create: `web/src/lib/gerar-cobrancas.ts`
- Create: `web/scripts/verificar-asaas.ts`
- Modify: `web/.env.example` (as 3 variáveis comentadas, com a nota do `\$`)

**Interfaces:**

**`asaas.ts`** (sem `server-only` e com imports relativos `.ts`, para rodar no script; nunca registra a chave):
- `type ConfigAsaas = { url: string; chave: string; sandbox: boolean }`.
- `configAsaas(env?: Record<string, string | undefined>): ConfigAsaas`:
  - lê do `process.env` por padrão;
  - tira uma `\` antes do `$`;
  - lança a mensagem das Global Constraints se a chave não começar com `$aact_`;
  - `sandbox = url.includes("sandbox")`.
- `class ErroAsaas extends Error { status: number }`: a mensagem é o `errors[0].description` do Asaas, ou "Asaas respondeu <status>".
- `type CobrancaAsaas = { id: string; link: string; valor: number; vencimento: string; status: string }`. `link` = `invoiceUrl`.
- `buscarOuCriarCliente(cfg, p: Pagador): Promise<string>`: GET por `cpfCnpj` (usa o primeiro `data[]` não `deleted`); senão POST.
- `buscarCobrancaPorReferencia(cfg, mensalidadeId: string): Promise<CobrancaAsaas[]>`: GET `?externalReference=`, sem as `deleted`.
- `criarCobrancaAsaas(cfg, d: { cliente: string; valor: number; vencimento: string; mensalidadeId: string; descricao: string }): Promise<CobrancaAsaas>`.
- `cancelarCobrancaAsaas(cfg, asaasId: string): Promise<void>`: DELETE; 404 conta como sucesso.

**`gerar-cobrancas.ts`** (recebe o cliente com a chave secreta; não confere login, quem chama confere):
- `type ResultadoGeracao = { geradas: number; semDados: { aluna: string; falta: string }[]; falhas: { aluna: string; erro: string }[] }`.
- `gerarCobrancas(admin: SupabaseClient, cfg: ConfigAsaas, o: { mensalidadeIds?: string[]; pedidaPor: string | null; hoje: Date }): Promise<ResultadoGeracao>`:
  1. Roda `cancelarPendentes` antes de tudo.
  2. Escolhe as mensalidades:
     - **sem `mensalidadeIds`:** as que passam em `entraNoLote`;
     - **com `mensalidadeIds`:** as atrasadas desses ids, sem o limite de 30 dias.
     - Nos dois casos, só as que não têm cobrança `aberta`/`cancelamento_pendente`.
  3. Para cada uma:
     - aplica `quemPaga`; se faltar algo, a mensalidade entra em `semDados`;
     - pega o cliente em `clientes_asaas`, ou usa `buscarOuCriarCliente` e grava o resultado;
     - **recuperação:** procura por referência uma cobrança do Asaas cujo `asaas_id` ainda não está em `cobrancas`. Se achar, reaproveita; senão cria;
     - insere em `cobrancas` com `pedida_por`;
     - se a inserção der `23505` (outra pessoa gerou ao mesmo tempo), cancela no Asaas a cobrança recém-criada e não conta em `geradas`.
  4. Descrição da cobrança: "Mensalidade <Mês de AAAA> — <aluna>".
- `cancelarCobrancaAberta(admin, mensalidadeId: string, cfg?: ConfigAsaas): Promise<void>`:
  1. Marca `cancelamento_pendente` (só no banco).
  2. Dentro de try, obtém o `cfg` (ou `configAsaas()`) e chama `cancelarCobrancaAsaas`.
  3. Se der certo, marca `cancelada`. Se falhar, só `console.error` sem dados pessoais, e a cobrança fica pendente.
- `cancelarPendentes(admin, cfg): Promise<number>`: tenta de novo todas as `cancelamento_pendente`.

**`verificar-asaas.ts`** (estilo dos `verificar-*.ts`):
- recusa rodar se `cfg.sandbox` for falso;
- cria uma aluna, uma mensalidade vencida e um CPF fictício, todos temporários, e no fim apaga o que criou no banco (pagamentos → cobranças → mensalidade → aluna).

- [ ] **Step 1: Testes em `asaas.test.ts`** (sem rede):
  - `configAsaas recusa chave cortada e tira a barra`:
    - `{ASAAS_API_KEY:"\\$aact_x", ASAAS_URL:"https://api-sandbox.asaas.com/v3"}` → `chave === "$aact_x"` e `sandbox === true`;
    - `{ASAAS_API_KEY:"_x"}` → lança a mensagem exata.
- [ ] **Step 2:** `npm test`. Expected: falha. Implementar `asaas.ts`. Rodar de novo `npm test`. Expected: passa.
- [ ] **Step 3:** implementar `gerar-cobrancas.ts`.
- [ ] **Step 4:** escrever `verificar-asaas.ts`. Ele confere no sandbox de verdade:
  - o mesmo CPF devolve o mesmo cliente duas vezes;
  - `gerarCobrancas` com o id gera 1, com valor = `comMulta` e vencimento = hoje + 3;
  - **gerar duas vezes a mesma mensalidade deixa uma cobrança aberta** (a segunda chamada gera 0);
  - a cobrança é achada pela referência;
  - `cancelarCobrancaAberta` → situação `cancelada`, e a referência não acha mais nenhuma;
  - `registrar_pagamento_asaas`:
    - id inexistente → `desconhecida`;
    - nova cobrança → `baixa`, mensalidade paga com `forma='asaas'`;
    - de novo → `repetido`;
    - **data futura vira hoje**: `pago_em` = hoje;
    - uma segunda mensalidade com baixa manual (inserida como admin com `forma='dinheiro'` + foto de teste no balde, como o `verificar-mensalidades.ts`) → `em_dobro`, com um log `pagamento_em_dobro`;
  - nenhuma linha impressa contém CPF nem a chave.
- [ ] **Step 5:** rodar `cd web && node --env-file=.env.local scripts/verificar-asaas.ts`. Expected: todas as linhas "ok", "0 falha(s)".
- [ ] **Step 6: Commit** "Etapa 9: cliente do Asaas e geração das cobranças".

### Task 5: Tela Mensalidades — gerar, copiar link e cancelar na baixa

**Files:**
- Modify: `web/src/lib/dados.ts`:
  - `Mensalidade` ganha `cobranca: { situacao: "aberta" | "paga" | "cancelamento_pendente" | "cancelada"; link: string; vencimento: Date; criadaEm: Date } | null` (a não cancelada mais recente) e `pagador: DadosPagador`;
  - `colunasMensalidade` passa a ler os campos da aluna e `cobrancas(situacao, link, vencimento, criada_em)`.
- Create: `web/src/app/(painel)/mensalidades/acoes.ts`
- Create: `web/src/app/(painel)/mensalidades/botoes-cobranca.tsx` (client)
- Modify: `web/src/app/(painel)/mensalidades/page.tsx`
- Modify: `web/src/app/(painel)/mensalidades/[id]/baixa/acoes.ts`

**Interfaces:**
- Consumes: `gerarCobrancas`, `cancelarCobrancaAberta`, `configAsaas` (Task 4); `quemPaga`, `entraNoLote` (Task 2).
- `gerarCobranca(mensalidadeId: string): Promise<{ erro?: string }>` e `gerarCobrancasAtrasadas(): Promise<{ mensagem: string }>`:
  - as duas chamam primeiro `supabaseDaEquipe()`; `pedidaPor` vem do `sub` de `getClaims()`;
  - as duas chamam `gerarCobrancas(supabaseAdmin(), configAsaas(), …)` e depois `revalidatePath("/", "layout")`.
  - Mensagem do lote: "{n} cobrança(s) gerada(s)." e, quando houver, " {k} sem os dados de quem paga." e " {f} com erro no Asaas, tente de novo.".
  - Lote sem nenhuma elegível: "Nenhuma mensalidade atrasada dos últimos 30 dias sem cobrança.".
  - Erro individual: "Não foi possível gerar a cobrança: {mensagem do ErroAsaas}".
- **Coluna "Cobrança"** (troca "Cobrança no WhatsApp"):

| Situação | Mostra |
|---|---|
| Paga, ou ainda não venceu | "—" |
| Atrasada, sem cobrança, com `quemPaga` ok | botão **Gerar cobrança** |
| Atrasada e falta dado de quem paga | "{falta}" com link para `/alunas/{alunaId}` |
| Cobrança aberta ou com cancelamento pendente | "Gerada em dd/mm · vence dd/mm" e o botão **Copiar link** |

- **Copiar link:** `navigator.clipboard.writeText`. O botão mostra "Link copiado" por 2 s. Se o clipboard falhar, mostra o link selecionável.
- **Botão "Gerar cobranças atrasadas"** no `Cabecalho` (prop `acao`), com a mensagem do resultado embaixo (`role="status"`).
- **Texto do topo** (exato): "**Cobrança pelo Asaas:** quando a mensalidade vence sem pagamento, use **Gerar cobrança** (ou **Gerar cobranças atrasadas**, para as que venceram nos últimos 30 dias) e mande o link para quem paga pelo WhatsApp. O boleto com Pix vence em 3 dias e já inclui a multa de 2%. Quando o pagamento cai, a mensalidade fica paga sozinha. Pagamento recebido no studio? Use **Dar baixa** e anexe a foto do comprovante."
- **`registrarBaixa`:** depois de gravar e antes do `redirect`, `await cancelarCobrancaAberta(supabaseAdmin(), mensalidadeId)` dentro de try/catch. Nada disso impede a baixa.

- [ ] **Step 1:** `dados.ts` + `acoes.ts`. Rodar `npx tsc --noEmit`. Expected: limpo.
- [ ] **Step 2:** `botoes-cobranca.tsx` + `page.tsx`. Rodar `npx tsc --noEmit` e `npm run lint`. Expected: limpos.
- [ ] **Step 3:** cancelar na baixa, em `baixa/acoes.ts`.
- [ ] **Step 4: Navegador** (390 px e desktop):
  1. Mensalidade atrasada de uma aluna da demonstração → **Gerar cobrança** → aparece "Gerada em…".
  2. **Copiar link** → o link abre a fatura do sandbox.
  3. Aluna sem CPF → mostra "Falta o CPF de quem paga".
  4. **Gerar cobranças atrasadas** → mensagem com as contagens.
  5. Dar baixa manual numa mensalidade com cobrança aberta (foto de teste) → no banco (consulta com a chave secreta), a cobrança fica `cancelada`.
- [ ] **Step 5:** `npm test` e `npm run build` (derrubar antes o dev na porta 3010; religar depois). Expected: passam.
- [ ] **Step 6: Commit** "Etapa 9: gerar cobrança e copiar o link na tela Mensalidades".

### Task 6: Aviso de pagamento (webhook)

**Files:**
- Create: `web/src/app/api/asaas/aviso/route.ts`
- Modify: `web/src/proxy.ts`: o caminho `/api/asaas/aviso` passa direto, sem login e sem redirecionar.
- Modify: `web/scripts/verificar-asaas.ts`: seção da rota.

**Interfaces:**
- Consumes: `tokenConfere`, `lerAviso` (Task 2); `configAsaas` (Task 4); a RPC `registrar_pagamento_asaas` (Task 1).
- `export async function POST(request: Request): Promise<Response>`:
  1. `tokenConfere(request.headers.get("asaas-access-token"), process.env.ASAAS_WEBHOOK_TOKEN ?? "")`; se não conferir → 401, sem corpo.
  2. JSON inválido → 200.
  3. `lerAviso(corpo, configAsaas().sandbox)` → `null` → 200 `{ recebido: true }`.
  4. Senão, `supabaseAdmin().rpc("registrar_pagamento_asaas", { p_asaas_id, p_valor, p_pago_em })`. Erro → `console.error("Aviso do Asaas não gravado:", error.code)` e 500.
  5. Sucesso → `revalidatePath("/", "layout")` → 200 `{ recebido: true, resultado }`.

- [ ] **Step 1:** escrever a seção da rota no script (precisa do dev na 3010 e de `ASAAS_WEBHOOK_TOKEN` no `.env.local`):
  - **aviso sem token responde 401, não redireciona** (`redirect: "manual"`, status 401);
  - token errado → 401;
  - token certo, id desconhecido → 200;
  - token certo e a cobrança temporária → 200, mensalidade paga com `forma='asaas'`;
  - repetir → 200, ainda uma baixa só.
- [ ] **Step 2:** rodar o script. Expected: a seção da rota falha (a rota não existe: 307 para /login).
- [ ] **Step 3:** implementar `route.ts` e a exceção no `proxy.ts`.
- [ ] **Step 4:** rodar o script de novo. Expected: "0 falha(s)".
- [ ] **Step 5:** rodar `npm test`, `npx tsc --noEmit` e `npm run lint`. Expected: limpos.
- [ ] **Step 6: Commit** "Etapa 9: aviso de pagamento do Asaas dá baixa sozinho".

### Task 7: Configuração, documentação, versão e publicação

**Files:**
- Modify: `amplify.yml`:
  - o laço de nomes passa a conferir também `ASAAS_URL`, `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN`;
  - a gravação no `.env.production` passa a incluir `ASAAS_` e escapa o `$` (`sed 's/\$/\\$/g'` só nas linhas `ASAAS_API_KEY=`).
- Modify: `web/README.md`: seção "Asaas (sandbox)" com o passo a passo 1–6 da spec (item 7), o `\$` e o tamanho da senha do aviso.
- Modify: `CHANGELOG.md` (entrada 0.9.0, com "Para atualizar: rodar `supabase/07-asaas.sql` antes de publicar e cadastrar as 3 variáveis no console da Amplify"), `docs/plano.md` (Etapa 9 feita), `web/package.json` e o lockfile em 0.9.0.

- [ ] **Step 1:** fazer as mudanças acima. Testar o `sed` localmente num arquivo de mentira com `ASAAS_API_KEY=$aact_abc`. Expected: sai `ASAAS_API_KEY=\$aact_abc`.
- [ ] **Step 2:** rodar `npm test`, `npx tsc --noEmit`, `npm run lint` e `npm run build`. Expected: limpos.
- [ ] **Step 3:** revisão final (um revisor opus em todo o intervalo da etapa), correções, e o commit "Etapa 9: documentação e versão 0.9.0".
- [ ] **Step 4: Passos do usuário, antes do push:**
  - cadastrar as 3 variáveis no console da Amplify;
  - confirmar que o 07 já rodou (Task 1).
- [ ] **Step 5:**
  - Conferir o intervalo de commits atrás de chaves (`sb_secret_`, `sb_publishable_`, `$aact_`) e de `.env`.
  - `git push`, tag `v0.9.0` com mensagem e `git push --tags`.
  - Acompanhar o build da Amplify.
- [ ] **Step 6: Passos do usuário, ponta a ponta no sistema publicado:**
  1. Cadastrar o webhook no painel do sandbox com `https://<app>.amplifyapp.com/api/asaas/aviso` e a senha do aviso. Eventos de cobrança.
  2. Gerar a cobrança de uma mensalidade atrasada no sistema publicado.
  3. No painel do sandbox, "confirmar recebimento em dinheiro" dessa cobrança.
  4. Expected: em segundos, a mensalidade aparece paga com "Asaas", e o Log mostra a baixa do "Sistema".
