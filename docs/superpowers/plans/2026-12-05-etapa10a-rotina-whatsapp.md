# Etapa 10a — Cobrança às 9h e WhatsApp pelo Asaas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rotina diária às 9h (EventBridge → Lambda → `/api/rotina`) que gera as cobranças atrasadas de alunas ativas, com as notificações do Asaas só por WhatsApp e um modo de teste que, numa conta real, só cobra e avisa o celular de teste.

**Architecture:** Regras puras novas em `src/lib` (modo de teste, notificações, pedido da rotina, mensagem do lote), testadas com `node:test`. `gerarCobrancas` ganha cursor por id + orçamento de tempo, filtro de ativas no lote e sincronização do cliente do Asaas (celular + notificações). Um Route Handler protegido por senha é chamado pela Lambda, que repete enquanto houver `proximo`.

**Tech Stack:** Next.js 16 (Route Handler, Server Actions), Supabase (service role), API v3 do Asaas, AWS Lambda (Node.js, sem dependências) + EventBridge Scheduler.

**Spec:** `docs/superpowers/specs/2026-12-05-etapa10a-rotina-whatsapp-design.md`

## Global Constraints

- Nunca imprimir CPF, nascimento, celular, restrição médica, corpo de aviso, chaves ou senhas (log, console, URL, erro).
- `ASAAS_WHATSAPP_TESTE` preenchida = modo de teste em qualquer conta; `ASAAS_LIBERAR_TODOS=sim` só na Etapa 12.
- Falha fechada: `ASAAS_URL` fora do sandbox, sem `ASAAS_WHATSAPP_TESTE` e sem `ASAAS_LIBERAR_TODOS=sim` → `configAsaas` lança erro.
- Notificações ligadas: `PAYMENT_CREATED`, a `PAYMENT_OVERDUE` do dia em que vence (offset confirmado na Task 1), `PAYMENT_RECEIVED`; só `whatsappEnabledForCustomer`; tudo o mais `enabled: false`.
- Lote (rotina e botão "Gerar cobranças atrasadas") só alunas ativas; botão de uma mensalidade, qualquer aluna.
- Rotina às `cron(0 9 * * ? *)`, fuso `America/Sao_Paulo`, região us-east-2.
- Lambda: máx. 12 chamadas, timeout 5 min, invocação assíncrona com 2 novas tentativas em 1 h (corrigido na revisão final); Scheduler: política de repetição só para falha de entrega.
- Orçamento de tempo por chamada do lote: 15 000 ms.
- Testes nunca usam números do sistema; scripts não imprimem dados pessoais.
- SQL novo rodado pelo usuário antes do push. Versão 0.10.0.
- Imports relativos em `src/lib` com extensão `.ts` (padrão do projeto).

## Review Focus

1. Celular de teste digitado com +55, parênteses, traço ou espaço → casa com o celular do cadastro do mesmo jeito (Task 2).
2. Conta real sem as variáveis → nenhuma cobrança, erro claro; nunca "cobra todo mundo" (Task 2).
3. Rotina rodada duas vezes no mesmo dia (nova tentativa do agendador) → nenhuma cobrança duplicada, nenhuma mensagem a mais (Task 5).
4. Celular de quem paga trocado na ficha depois da primeira cobrança → o Asaas recebe o celular novo antes da próxima (Task 5).
5. Corpo do `POST /api/rotina` malformado (`aPartirDe` que não é uuid, JSON inválido) → 400, sem tocar no banco (Task 6).

---

### Task 1: Sondar as notificações no sandbox

**Files:**
- Create (rascunho, fora do repo): `<scratchpad>/sondar-notificacoes.ts`

**Interfaces:**
- Produces: no ledger, como `Ruling:`: (a) a lista de notificações de um cliente novo (event, scheduleOffset, flags); (b) qual `scheduleOffset` da `PAYMENT_OVERDUE` é "no dia em que vence sem pagamento" (`offsetVencida`); (c) se `POST /customers/{id}` aceita mudar `notificationDisabled` e se o valor muda no `GET /customers/{id}`; (d) o formato exato do corpo de `PUT /notifications/batch` aceito.

- [ ] **Step 1:** Script que, só com `ASAAS_URL` de sandbox: cria um cliente **sem celular e sem e-mail** (CPF fictício `20000001180`, `notificationDisabled: true`), lê `GET /customers/{id}/notifications`, tenta `POST /customers/{id}` com `notificationDisabled: false` e relê o cliente, manda um `PUT /notifications/batch` com todas `enabled: false`, relê a lista, e por fim `DELETE /customers/{id}`. Imprime só event/offset/flags e status HTTP. Nenhuma cobrança é criada (nada é enviado).
- [ ] **Step 2:** Rodar: `node --env-file=.env.local <scratchpad>/sondar-notificacoes.ts` (dentro de `web/`). Expected: lista impressa e cliente removido.
- [ ] **Step 3:** Registrar (a)–(d) no ledger. Se algo contradiz o spec, ajustar as Tasks 2–5 com um `Ruling:`.

### Task 2: Regras puras — modo de teste e notificações

**Files:**
- Modify: `web/src/lib/asaas.ts` (ConfigAsaas e configAsaas)
- Modify: `web/src/lib/cobranca.ts`
- Create: `web/src/lib/notificacoes.ts`
- Test: `web/src/lib/asaas.test.ts`, `web/src/lib/cobranca.test.ts`, `web/src/lib/notificacoes.test.ts`

**Interfaces:**
- Produces:
  - `type ConfigAsaas = { url: string; chave: string; sandbox: boolean; celularTeste: string | null; liberado: boolean }`
  - `configAsaas(env?)` — lê também `ASAAS_WHATSAPP_TESTE` (normalizado) e `ASAAS_LIBERAR_TODOS === "sim"`; falha fechada com a mensagem `"Conta real do Asaas sem modo de teste: preencha ASAAS_WHATSAPP_TESTE (ou, só na produção de verdade, ASAAS_LIBERAR_TODOS=sim)."`
  - `normalizarCelular(texto: string): string` (só dígitos; tira o `55` do começo quando sobram 10 ou 11 dígitos) — em `cobranca.ts`
  - `podeCobrar(cfg: Pick<ConfigAsaas, "celularTeste">, telefone: string): boolean`
  - `notificacoesLigadas(cfg: Pick<ConfigAsaas, "celularTeste" | "sandbox" | "liberado">, telefone: string): boolean`
  - `notificacoes.ts`: `type NotificacaoAsaas = { id: string; event: string; scheduleOffset: number; enabled: boolean }`, `const offsetVencida: number` (valor da Task 1), `type AjusteNotificacao = { id: string; enabled: boolean; emailEnabledForProvider: false; smsEnabledForProvider: false; emailEnabledForCustomer: false; smsEnabledForCustomer: false; phoneCallEnabledForCustomer: false; whatsappEnabledForCustomer: boolean }`, `ajustesDasNotificacoes(lista: NotificacaoAsaas[], ligadas: boolean): AjusteNotificacao[]`

- [ ] **Step 1: Testes que falham**

```ts
// asaas.test.ts
test("configAsaas: conta real sem modo de teste nem liberação é recusada", () => {
  assert.throws(() => configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: "https://api.asaas.com/v3" }), /ASAAS_WHATSAPP_TESTE/);
});
test("configAsaas: conta real com celular de teste ou liberada", () => {
  const t = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: "https://api.asaas.com/v3", ASAAS_WHATSAPP_TESTE: "+55 (11) 98452-1100" });
  assert.equal(t.celularTeste, "11984521100"); assert.equal(t.liberado, false);
  const l = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: "https://api.asaas.com/v3", ASAAS_LIBERAR_TODOS: "sim" });
  assert.equal(l.celularTeste, null); assert.equal(l.liberado, true);
});
test("configAsaas: sandbox sem variáveis continua como antes", () => {
  const s = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: sandbox });
  assert.equal(s.celularTeste, null); assert.equal(s.liberado, false);
});
// o teste existente "reconhece produção" passa a incluir ASAAS_LIBERAR_TODOS: "sim"

// cobranca.test.ts
test("normalizarCelular: com ou sem 55 e pontuação dá o mesmo número", () => {
  for (const t of ["11984521100", "5511984521100", "+55 (11) 98452-1100", "(11) 98452-1100"]) assert.equal(normalizarCelular(t), "11984521100");
});
test("podeCobrar: sem modo de teste cobra todos; com modo, só o celular de teste", () => {
  assert.equal(podeCobrar({ celularTeste: null }, "11999990000"), true);
  assert.equal(podeCobrar({ celularTeste: "11984521100" }, "5511984521100"), true);
  assert.equal(podeCobrar({ celularTeste: "11984521100" }, "11999990000"), false);
});
test("notificacoesLigadas: teste só o celular de teste; sandbox sem teste desligada; real liberada ligada", () => {
  assert.equal(notificacoesLigadas({ celularTeste: "11984521100", sandbox: false, liberado: false }, "11984521100"), true);
  assert.equal(notificacoesLigadas({ celularTeste: "11984521100", sandbox: true, liberado: false }, "11999990000"), false);
  assert.equal(notificacoesLigadas({ celularTeste: null, sandbox: true, liberado: false }, "11984521100"), false);
  assert.equal(notificacoesLigadas({ celularTeste: null, sandbox: false, liberado: true }, "11999990000"), true);
});

// notificacoes.test.ts — lista no formato da Task 1
test("ajustesDasNotificacoes ligadas: só as 3 combinadas, só WhatsApp", () => { /* PAYMENT_CREATED, PAYMENT_OVERDUE com offsetVencida, PAYMENT_RECEIVED → enabled true e whatsappEnabledForCustomer true; PAYMENT_OVERDUE 7, PAYMENT_DUEDATE_WARNING, PAYMENT_UPDATED, SEND_LINHA_DIGITAVEL → enabled false; todos os outros canais false */ });
test("ajustesDasNotificacoes desligadas: todas enabled false e WhatsApp false", () => { /* … */ });
test("ajustesDasNotificacoes: evento desconhecido fica desligado", () => { /* … */ });
```

- [ ] **Step 2:** `cd web && npm test` → Expected: FAIL (funções não existem / configAsaas não lança).
- [ ] **Step 3:** Implementar as funções acima nos arquivos indicados. `configAsaas` usa `normalizarCelular` (importar de `cobranca.ts` cria ciclo? `cobranca.ts` não importa `asaas.ts`; se criar ciclo, mover `normalizarCelular` para `cadastro.ts`).
- [ ] **Step 4:** `npm test` → Expected: todos passam.
- [ ] **Step 5:** Commit `Etapa 10a: modo de teste do Asaas e regra das notificações`.

### Task 3: Banco — `clientes_asaas` guarda o celular e as notificações

**Files:**
- Create: `supabase/08-rotina.sql`
- Modify: `supabase/testes/05-travas.sql` (nenhum caso novo: as colunas não têm regra de acesso nova; só conferir que o arquivo continua rodando)

- [ ] **Step 1:** `alter table clientes_asaas add column if not exists telefone text; add column if not exists notificacoes boolean not null default false;` com comentário explicando (o que foi configurado no Asaas da última vez; nulo = desconhecido, força a sincronização).
- [ ] **Step 2:** Pedir ao usuário para rodar `08-rotina.sql` no SQL Editor (é pré-requisito da Task 5). Enquanto isso, seguir com a Task 4.
- [ ] **Step 3:** Conferir pelo script admin que as colunas existem (select `telefone, notificacoes` de `clientes_asaas` limit 0 sem erro).
- [ ] **Step 4:** Commit `Etapa 10a: clientes_asaas guarda celular e notificações`.

### Task 4: Cliente do Asaas — atualizar e configurar notificações

**Files:**
- Modify: `web/src/lib/asaas.ts`

**Interfaces:**
- Consumes: `NotificacaoAsaas`, `AjusteNotificacao` (Task 2); formatos da Task 1.
- Produces:
  - `buscarOuCriarCliente(cfg, p: Pagador, notificacoes: boolean): Promise<string>` (`notificationDisabled: !notificacoes` ao criar)
  - `atualizarCliente(cfg, clienteId: string, d: { telefone: string; notificacoes: boolean }): Promise<void>` → `POST /customers/{id}` com `mobilePhone` e `notificationDisabled` (se a Task 1 mostrar que não é aceito, só `mobilePhone`)
  - `listarNotificacoes(cfg, clienteId: string): Promise<NotificacaoAsaas[]>` → `GET /customers/{id}/notifications`
  - `ajustarNotificacoes(cfg, clienteId: string, ajustes: AjusteNotificacao[]): Promise<void>` → `PUT /notifications/batch` `{ customer, notifications }`

- [ ] **Step 1:** Implementar (rede; coberto pela Task 5 no sandbox). Comentário de cada função em português, como as outras.
- [ ] **Step 2:** `npm test` e `npx tsc --noEmit` → Expected: verdes (a chamada antiga de `buscarOuCriarCliente` em `gerar-cobrancas.ts` e em `verificar-asaas.ts` passa `false` por enquanto).
- [ ] **Step 3:** Commit `Etapa 10a: atualizar cliente e notificações no Asaas`.

### Task 5: Geração — ativas, cursor, modo de teste e sincronização do cliente

**Files:**
- Modify: `web/src/lib/gerar-cobrancas.ts`
- Modify: `web/scripts/verificar-asaas.ts`

**Interfaces:**
- Consumes: Tasks 2 e 4; colunas da Task 3.
- Produces:
  - `type ResultadoGeracao = { geradas: number; semDados: {aluna,falta}[]; falhas: {aluna,erro}[]; foraDoTeste: number; proximo: string | null }`
  - `gerarCobrancas(admin, cfg, o: { mensalidadeIds?: string[]; pedidaPor: string | null; hoje: Date; aPartirDe?: string | null; orcamentoMs?: number })`
  - `const orcamentoDoLoteMs = 15_000` (exportado)

Comportamento:
- Lote (sem ids): `alunas.ativa = true` no join `!inner`. Com ids: sem esse filtro.
- Ordem por `id`; com `aPartirDe`, só `id > aPartirDe`. Antes de cada candidata, se passou de `orcamentoMs` desde o início, parar e devolver `proximo` = id da última candidata tentada; ao terminar, `proximo = null`. Cada candidata entra uma vez por chamada.
- Depois de `quemPaga`: se `!podeCobrar(cfg, pagador.telefone)` → `foraDoTeste++` e segue (nada vai ao Asaas).
- `clienteDe(admin, cfg, p)`: `desejado = notificacoesLigadas(cfg, p.telefone)`. Linha salva com o mesmo `telefone` e `notificacoes === desejado` → devolve o id. Senão: id salvo ou `buscarOuCriarCliente(cfg, p, desejado)`; se a linha existia ou o cliente já existia no Asaas → `atualizarCliente`; sempre → `ajustarNotificacoes(cfg, id, ajustesDasNotificacoes(await listarNotificacoes(cfg, id), desejado))`; `upsert` `{cpf, asaas_id, telefone, notificacoes: desejado}` (onConflict cpf, atualizando). Falha em qualquer passo → lança (a cobrança não é criada).
- `cancelarPendentes` só na primeira chamada do lote (`!aPartirDe`).

- [ ] **Step 1: Conferências novas no `verificar-asaas.ts` (falham antes da implementação)**, com `cfgTeste = { ...cfg, celularTeste: "11900000001" }` (fictício) e celulares fictícios `119000000xx`:
  - "modo de teste: pagador fora do teste não gera cobrança e conta em foraDoTeste" (foraDoTeste 1, geradas 0, nenhuma linha em `cobrancas`).
  - "modo de teste: pagador com o celular de teste gera, e o cliente fica com as 3 notificações só por WhatsApp" (`listarNotificacoes` confere flags) e linha `clientes_asaas` com `notificacoes = true`.
  - "celular trocado: o cliente do Asaas recebe o celular novo" (troca o whatsapp da aluna de teste, gera outra mensalidade, `GET /customers/{id}` → `mobilePhone` novo; `clientes_asaas.telefone` novo).
  - "lote: aluna inativa não entra; botão da mensalidade dela gera" (ativa=false → lote 0; com `mensalidadeIds` → 1).
  - "cursor: orcamentoMs 0 tenta uma por chamada e devolve proximo; a última chamada devolve null".
  - "rotina repetida: segunda chamada no mesmo dia gera 0" (Review Focus 3).
- [ ] **Step 2:** `node --env-file=.env.local scripts/verificar-asaas.ts` (dev na 3010 ligado) → Expected: as novas FALHAM (tipos/foraDoTeste ausentes), as antigas passam.
- [ ] **Step 3:** Implementar o comportamento acima.
- [ ] **Step 4:** Rodar de novo → Expected: todas `ok`, `0 falha(s)`. `npm test` verde, `npx tsc --noEmit` limpo.
- [ ] **Step 5:** Commit `Etapa 10a: lote só de ativas, cursor, modo de teste e cliente sincronizado`.

### Task 6: Endereço da rotina `POST /api/rotina`

**Files:**
- Create: `web/src/lib/rotina.ts`, `web/src/lib/rotina.test.ts`
- Create: `web/src/app/api/rotina/route.ts`
- Modify: `web/src/proxy.ts` (matcher exclui `api/rotina$`)
- Modify: `web/scripts/verificar-asaas.ts` (chamadas HTTP ao dev)

**Interfaces:**
- Consumes: `gerarCobrancas`, `orcamentoDoLoteMs` (Task 5); `tokenConfere` (`aviso-asaas.ts`).
- Produces: `lerPedidoRotina(corpo: unknown): { aPartirDe: string | null } | null` (corpo vazio/`{}` → `{aPartirDe:null}`; `aPartirDe` uuid → ele; outro tipo/formato → `null`); resposta `{ geradas: number; semDados: number; falhas: number; foraDoTeste: number; proximo: string | null }`.

- [ ] **Step 1: Testes que falham** (`rotina.test.ts`): `{}`, `null`/corpo ausente → `{aPartirDe:null}`; uuid válido → ele; `"abc"`, `123`, `{aPartirDe: 5}`, array → `null`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar `lerPedidoRotina`; a rota: `Authorization: Bearer <ROTINA_TOKEN>` via `tokenConfere` (401 sem); JSON inválido → 400; `lerPedidoRotina` null → 400; `hoje = diaEmBrasilia(new Date())`; `pedidaPor: null`; `revalidatePath("/", "layout")` se `geradas > 0`; erro → `console.error` só da mensagem e 500. Responde só números e `proximo`.
- [ ] **Step 4:** Conferências HTTP no `verificar-asaas.ts` (precisa de `ROTINA_TOKEN` no `.env.local`): sem senha → 401; senha errada → 401; `aPartirDe: "abc"` → 400; certa → 200 com as 5 chaves numéricas/`proximo`. `npm test` verde.
- [ ] **Step 5:** Commit `Etapa 10a: endereço da rotina diária`.

### Task 7: Botões da tela Mensalidades

**Files:**
- Modify: `web/src/app/(painel)/mensalidades/acoes.ts`, `web/src/app/(painel)/mensalidades/botoes-cobranca.tsx`
- Modify: `web/src/lib/cobranca.ts`, `web/src/lib/cobranca.test.ts`

**Interfaces:**
- Produces: `type TotaisDoLote = { geradas: number; semDados: number; falhas: number; foraDoTeste: number }`; `mensagemDoLote(t: TotaisDoLote): string`; `gerarCobrancasAtrasadas(aPartirDe: string | null): Promise<{ totais: TotaisDoLote; proximo: string | null } | { erro: string }>`.

- [ ] **Step 1: Testes que falham**: `mensagemDoLote` — tudo zero → `"Nenhuma mensalidade atrasada dos últimos 30 dias sem cobrança."`; `{geradas:2, semDados:1, falhas:1, foraDoTeste:3}` → `"2 cobrança(s) gerada(s). 1 sem os dados de quem paga. 1 com erro no Asaas, tente de novo. 3 fora do modo de teste."`; só foraDoTeste → `"0 cobrança(s) gerada(s). 3 fora do modo de teste."`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar; `BotaoGerarAtrasadas` chama a ação em laço repassando `proximo` (no máx. 20 voltas), soma os totais e mostra `mensagemDoLote`; erro mostra `Não foi possível gerar as cobranças: …`. `gerarCobranca` (uma mensalidade): `foraDoTeste === 1` → `"Modo de teste: só o celular de teste recebe cobranças."`.
- [ ] **Step 4:** `npm test` verde, `npx tsc --noEmit`, e no navegador (dev 3010, sessão do usuário): clicar "Gerar cobranças atrasadas" mostra a mensagem somada.
- [ ] **Step 5:** Commit `Etapa 10a: botões usam o lote em partes`.

### Task 8: Lambda da rotina

**Files:**
- Create: `aws/rotina-diaria/index.mjs`, `aws/rotina-diaria/index.test.mjs`

**Interfaces:**
- Produces: `rodarRotina({ url, token, buscar = fetch, maxChamadas = 12 }): Promise<{ chamadas: number; geradas: number; semDados: number; falhas: number; foraDoTeste: number }>`; `handler = async () => rodarRotina({ url: process.env.ROTINA_URL, token: process.env.ROTINA_TOKEN })` (loga só os totais).

- [ ] **Step 1: Testes que falham** (buscar falso): repassa `proximo` até `null` e soma (3 respostas → chamadas 3); resposta não 200 → lança `Rotina respondeu <status>`; 12 chamadas sem `null` → lança `Rotina não terminou em 12 chamadas`; sem url/token → lança antes de chamar.
- [ ] **Step 2:** `node --test aws/rotina-diaria/` → FAIL.
- [ ] **Step 3:** Implementar (sem dependências; timeout de 60 s por chamada com `AbortSignal.timeout`).
- [ ] **Step 4:** `node --test aws/rotina-diaria/` → PASS. Rodar contra o dev: `ROTINA_URL=http://localhost:3010/api/rotina ROTINA_TOKEN=… node -e "import('./aws/rotina-diaria/index.mjs').then(m=>m.handler()).then(console.log)"` → totais impressos.
- [ ] **Step 5:** Commit `Etapa 10a: Lambda da rotina diária`.

### Task 9: Scripts da troca de conta e do teste do WhatsApp

**Files:**
- Create: `web/scripts/trocar-conta-asaas.ts`, `web/scripts/teste-whatsapp.ts`

**Interfaces:**
- Consumes: `normalizarCelular` (Task 2).

- [ ] **Step 1:** `trocar-conta-asaas.ts`: sem `--confirmar`, só conta (linhas de `clientes_asaas`; cobranças `aberta`/`cancelamento_pendente`) e explica; com `--confirmar`, apaga `clientes_asaas` e marca essas cobranças `cancelada`. Não chama o Asaas.
- [ ] **Step 2:** `teste-whatsapp.ts preparar|apagar`: acha **uma** aluna ativa cujo `whatsapp` normalizado = `ASAAS_WHATSAPP_TESTE` (0 ou >1 → para e explica). `preparar`: a mensalidade em aberto mais antiga dela vai para vencimento = ontem (Brasília); sem nenhuma, cria a do mês com o valor da matrícula/aluna. `apagar`: pagamentos → cobranças → mensalidades → `clientes_asaas` do CPF dela → aluna; trava recusou → para e explica. Nunca imprime nome, CPF ou celular (só "aluna de teste").
- [ ] **Step 3:** Conferir: `trocar-conta-asaas.ts` sem `--confirmar` imprime as contagens; `teste-whatsapp.ts preparar` sem a variável → mensagem pedindo `ASAAS_WHATSAPP_TESTE`. (As execuções de verdade ficam para o dia do teste, com o usuário.)
- [ ] **Step 4:** Commit `Etapa 10a: scripts da troca de conta e do teste do WhatsApp`.

### Task 10: Configuração, documentação e versão

**Files:**
- Modify: `amplify.yml`, `web/.env.example`, `web/README.md`, `CHANGELOG.md`, `docs/plano.md`, `web/package.json` + lockfile

- [ ] **Step 1:** `amplify.yml`: exigir `ROTINA_TOKEN`; repassar `ROTINA_TOKEN`, `ASAAS_WHATSAPP_TESTE`, `ASAAS_LIBERAR_TODOS` ao `.env.production` (as `ASAAS_` pelo mesmo `sed`).
- [ ] **Step 2:** `.env.example`: as três variáveis novas, explicadas (modo de teste, liberação só na Etapa 12, senha da rotina de 32+ caracteres).
- [ ] **Step 3:** README: seção "Rotina diária (AWS)" — o que faz; passo a passo no console (Lambda `isadance-rotina-diaria`, Node.js, colar `index.mjs`, variáveis, timeout 5 min, novas tentativas 0; Scheduler `isadance-cobranca-9h`, cron, fuso, 2 tentativas em 1 h); "Trocar de conta do Asaas" (ordem: chave sem saque, webhook, variáveis, `trocar-conta-asaas.ts --confirmar`, publicar); "Teste do WhatsApp" (roteiro do spec §7). Nunca clicar em "Ativar recursos avançados".
- [ ] **Step 4:** CHANGELOG 0.10.0 (para o usuário), `npm version 0.10.0 --no-git-tag-version`, plano.md: Etapa 10 "10a feita (v0.10.0); 10b: mensalidades na AWS e limpeza dos logs".
- [ ] **Step 5:** `npm test`, `npx tsc --noEmit`, `npm run build` (matar o dev da 3010 antes) → verdes.
- [ ] **Step 6:** Commit `Etapa 10a: documentação e versão 0.10.0`.
