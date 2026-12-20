# Etapa 10b — Logs para sempre, mensalidades na AWS, alarme e backup — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Logs guardados para sempre sem valores sensíveis, com filtros e download CSV na aba Logs; mensalidades geradas pela rotina das 9h; alarme de falha por e-mail; backup semanal no S3 com restauração testada (parcial).

**Architecture:** SQL novo (`09`) troca o gatilho de log (oculta campos sensíveis) e a trava (nunca apaga). Regras puras novas em `src/lib` (filtro dos logs, CSV, pedido do backup) com `node:test`. Duas rotas protegidas por senha chamadas pela Lambda (`/api/rotina` passa a gerar mensalidades; `/api/backup` nova, só leitura, em partes). A mesma Lambda ganha a tarefa `backup` e grava no S3. Script local de restauração via conexão direta do Postgres (`pg`).

**Tech Stack:** Next.js 16 (Route Handlers, Server Components), Supabase (service role, Storage com links assinados), AWS Lambda (Node.js, SDK v3 do S3 que já vem no runtime), S3, EventBridge Scheduler, CloudWatch + SNS, `pg` (só desenvolvimento).

**Spec:** `docs/superpowers/specs/2026-12-20-etapa10b-logs-mensalidades-backup-design.md`

## Global Constraints

- Nunca imprimir CPF, nascimento, celular, e-mail, endereço, restrição médica, chaves, `ROTINA_TOKEN`, `BACKUP_TOKEN`, `SUPABASE_DB_URL` (log, console, URL, erro, resposta de erro, log da Lambda).
- Campos ocultos no log (lista exata): `cpf`, `responsavel_cpf`, `data_nascimento`, `whatsapp`, `responsavel_telefone`, `email`, `endereco`, `bairro`, `cep`, `restricao_medica`. Valor não nulo → `"oculto"`; nulo continua nulo; a comparação usa os valores reais.
- Log: DELETE sempre recusado com a mensagem `Registros do log não podem ser apagados.`; UPDATE recusado como hoje.
- Filtro dos logs vira `WHERE` no banco; nenhuma consulta pede mais de 1000 linhas.
- CSV: UTF-8 com BOM, separador `;`, quebra `\r\n`; célula iniciada por `=`, `+`, `-`, `@`, tab ou CR ganha `'` na frente.
- `BACKUP_TOKEN` ≠ `ROTINA_TOKEN`; comparação com `tokenConfere`.
- `/api/backup` só lê. `clientes_asaas`, `matriculas` e `equipe` vão inteiras numa parte (sem cursor); as demais paginam por chave (`> aPartirDe`, nunca OFFSET).
- Ordem das tabelas no backup e na restauração (ordem das chaves estrangeiras): `turmas`, `alunas`, `matriculas`, `mensalidades`, `equipe`, `pagamentos`, `clientes_asaas`, `cobrancas`, `logs`, depois `comprovantes`.
- S3: `semanal/<AAAA-MM-DD>/<tabela>/<NNNN>.json` + `semanal/<AAAA-MM-DD>/pronto.json` por último; fotos em `comprovantes/<caminho>`, só se ainda não existem. Expiração de `semanal/` em 56 dias.
- Agendamento do backup: domingo 4h, `America/Sao_Paulo`, `{"tarefa":"backup"}`. Região us-east-2.
- Sem dependência nova no sistema publicado; `pg` só em `devDependencies`, com `npm audit`.
- `await connection()` antes do Supabase nas leituras; imports relativos em `src/lib` com `.ts`.
- SQL novo rodado pelo usuário no SQL Editor antes do push. Versão 0.10.2.

## Review Focus

1. Busca com `%`, `_` ou `\` digitados (ex.: "50%") → procura o texto literal, não curinga (Task 3).
2. Filtro "Até" num dia → inclui registros até 23:59 de Brasília daquele dia, e não corta 3 horas (Task 3).
3. Download com mais de 1000 registros → o arquivo tem todos, sem repetir nem pular nenhum na emenda das partes (Task 4).
4. Detalhe de log com `;`, aspas, quebra de linha ou começando com `=` → uma célula só, sem virar fórmula (Task 4).
5. Pedido malformado ao `/api/backup` (tabela desconhecida, `aPartirDe` fora do formato, CPF como cursor) → 400 sem tocar no banco (Task 6).

---

### Task 1: SQL 09 — log sem valores sensíveis, log nunca apagado, sem pg_cron

**Files:**
- Create: `supabase/09-logs-e-backup.sql`
- Modify: `supabase/testes/05-travas.sql:264-266` (conferência do agendador)
- Modify: `web/scripts/verificar-logs.ts`

**Interfaces:**
- Produces: logs com `alteracoes.<campo sensível> = {"antes": "oculto"|null, "depois": "oculto"|null}` (Task 2 lê).

- [ ] **Step 1: Teste (vermelho).** Em `verificar-logs.ts`, acrescentar conferências (com a chave secreta, numa aluna de teste criada pelo próprio script com CPF fictício `20000001180` e removida no fim):
  - alterar o CPF → o log mais recente da aluna tem `alteracoes.cpf` igual a `{antes: "oculto", depois: "oculto"}` (ou `antes: null` se ela foi criada sem CPF);
  - alterar só o nome → `alteracoes.nome` com os valores reais e sem chave `cpf`;
  - criar a aluna → nenhum valor de campo sensível aparece no `JSON.stringify` do log de inclusão (procura pelo CPF e pelo celular fictícios);
  - `delete` do log mais antigo com a chave secreta → erro.
  Trocar a conferência de "apaga só com mais de 1 ano" (se houver) pela de "nunca apaga".
- [ ] **Step 2:** `cd web && node --env-file=.env.local scripts/verificar-logs.ts`. Expected: FALHOU nas conferências de "oculto" (o banco ainda grava valores).
- [ ] **Step 3: `09-logs-e-backup.sql`.** Cabeçalho explicando a mudança (logs para sempre, opção B, pg_cron saiu). Conteúdo:
  - `create or replace function public.registrar_alteracao()` = versão de `07-asaas.sql:89-147` + array `sensiveis text[]` com a lista exata; a diferença é calculada com os valores reais e, ao montar `alteracoes`, cada lado não nulo (nem `'null'::jsonb`) de um campo sensível vira `'"oculto"'::jsonb`.
  - `create or replace function public.proteger_logs()`: INSERT igual; UPDATE igual; DELETE → `raise exception 'Registros do log não podem ser apagados.'`.
  - `revoke delete on logs from service_role;`
  - `do $$ begin perform cron.unschedule('gerar-mensalidades'); exception when others then null; end $$;`
- [ ] **Step 4:** Em `05-travas.sql`, a linha do agendador passa a conferir `not exists (select 1 from cron.job where jobname = 'gerar-mensalidades')` com o texto `'agendador "gerar-mensalidades" desligado (mensalidades na rotina das 9h, Etapa 10b)'`.
- [ ] **Step 5: Usuário roda** `09-logs-e-backup.sql` e depois `testes/05-travas.sql` no SQL Editor. Expected: `0 falha(s)` no relatório.
- [ ] **Step 6:** rodar de novo `verificar-logs.ts`. Expected: todas `ok`.
- [ ] **Step 7: Commit** `Etapa 10b: log sem dados sensíveis e nunca apagado (SQL 09)`.

### Task 2: Tela — "oculto" vira alterado / preenchido / apagado

**Files:**
- Modify: `web/src/lib/logs-formatar.ts` (`descreverAlteracoes`)
- Test: `web/src/lib/logs-formatar.test.ts`

**Interfaces:**
- Consumes: formato de Task 1.
- Produces: `descreverAlteracoes(acao, alteracoes, nomes)` (assinatura igual).

- [ ] **Step 1: Testes (vermelho):**
```ts
test("campo oculto: alteração, preenchimento e apagamento, sem o texto 'oculto'", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { cpf: { antes: "oculto", depois: "oculto" } }), ["CPF: alterado"]);
  assert.deepEqual(descreverAlteracoes("alterou", { whatsapp: { antes: null, depois: "oculto" } }), ["WhatsApp: preenchido"]);
  assert.deepEqual(descreverAlteracoes("alterou", { email: { antes: "oculto", depois: null } }), ["E-mail: apagado"]);
  assert.deepEqual(descreverAlteracoes("criou", { data_nascimento: { antes: null, depois: "oculto" } }), ["Nascimento: preenchido"]);
  assert.deepEqual(descreverAlteracoes("removeu", { restricao_medica: { antes: "oculto", depois: null } }), ["Restrição médica: preenchido"]);
});
test("campo não sensível com o texto 'oculto' aparece como valor", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { nome: { antes: "oculto", depois: "Ana" } }), ["Nome: oculto → Ana"]);
});
test("log antigo com valor real continua formatado como antes", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { cpf: { antes: "52998224725", depois: "11144477735" } }), ["CPF: 529.982.247-25 → 111.444.777-35"]);
});
```
- [ ] **Step 2:** `cd web && npm test`. Expected: FAIL nos dois primeiros.
- [ ] **Step 3:** Em `logs-formatar.ts`, `const camposSensiveis = new Set([...lista exata...])` e, em `descreverAlteracoes`, se o campo é sensível e `antes` ou `depois` é `"oculto"`: `alterou` → `alterado` (oculto→oculto), `preenchido` (nulo→oculto), `apagado` (oculto→nulo); `criou`/`removeu` → `preenchido`.
- [ ] **Step 4:** `npm test`. Expected: PASS (todos).
- [ ] **Step 5: Commit** `Etapa 10b: logs mostram campo sensível como alterado`.

### Task 3: Filtros da aba Logs

**Files:**
- Create: `web/src/lib/logs-filtro.ts`
- Test: `web/src/lib/logs-filtro.test.ts`
- Modify: `web/src/lib/logs.ts`, `web/src/app/(painel)/logs/page.tsx`
- Create: `web/src/app/(painel)/logs/filtros.tsx` (formulário GET, client só se precisar)

**Interfaces:**
- Produces (em `logs-filtro.ts`):
  - `type AreaLog = "alunas" | "turmas" | "matriculas" | "mensalidades" | "pagamentos" | "cobrancas" | "acessos"`
  - `const areasLog: Record<AreaLog, string>` (rótulos: Alunas, Turmas, Matrículas, Mensalidades, Pagamentos, Cobranças, Acessos)
  - `type FiltroLogs = { de: string | null; ate: string | null; quem: string | null; area: AreaLog | null; busca: string | null }` (datas `AAAA-MM-DD`)
  - `lerFiltroLogs(params: Record<string, string | string[] | undefined>): FiltroLogs` — data inválida, área desconhecida, texto vazio → `null`; texto aparado, máx. 100 caracteres.
  - `limitesDoPeriodo(f: FiltroLogs): { desde: string | null; antes: string | null }` — ISO com `-03:00` (Brasília, sem horário de verão desde 2019): `desde = <de>T00:00:00-03:00`; `antes = <ate + 1 dia>T00:00:00-03:00`.
  - `padraoBusca(texto: string): string` — `%texto%` com `\`, `%` e `_` escapados por `\`.
  - `filtroParaUrl(f: FiltroLogs): string` — query string sem os campos nulos (`de`, `ate`, `quem`, `area`, `busca`), vazia sem filtro.
- Produces (em `logs.ts`): `aplicarFiltro<Q>(consulta: Q, f: FiltroLogs): Q` (gte/lt `criado_em`, eq `quem`, área: `acessos` → `.or("tabela.is.null,tabela.eq.equipe")`, senão eq `tabela`; busca → `ilike("descricao", padraoBusca)`); `listarLogs(pagina: number, filtro: FiltroLogs)`.

- [ ] **Step 1: Testes (vermelho)** em `logs-filtro.test.ts`:
```ts
test("lê filtros válidos e ignora inválidos", () => {
  assert.deepEqual(lerFiltroLogs({ de: "2026-12-01", ate: "2026-13-40", quem: "Isa", area: "xyz", busca: "  Ana  " }),
    { de: "2026-12-01", ate: null, quem: "Isa", area: null, busca: "Ana" });
  assert.deepEqual(lerFiltroLogs({}), { de: null, ate: null, quem: null, area: null, busca: null });
});
test("'Até' inclui o dia inteiro em Brasília", () => {
  assert.deepEqual(limitesDoPeriodo({ de: "2026-12-01", ate: "2026-12-31", quem: null, area: null, busca: null }),
    { desde: "2026-12-01T00:00:00-03:00", antes: "2027-01-01T00:00:00-03:00" });
});
test("busca trata % _ e \\ como texto", () => {
  assert.equal(padraoBusca("50%_a\\b"), "%50\\%\\_a\\\\b%");
});
test("filtro vira query string sem campos vazios", () => {
  assert.equal(filtroParaUrl({ de: "2026-12-01", ate: null, quem: null, area: "acessos", busca: "Ana Lu" }), "de=2026-12-01&area=acessos&busca=Ana+Lu");
});
```
- [ ] **Step 2:** `npm test`. Expected: FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `logs-filtro.ts`; `listarLogs(pagina, filtro)` com `aplicarFiltro`.
- [ ] **Step 4:** Página: lê `lerFiltroLogs(await searchParams)`; formulário GET com De, Até (`type="date"`), Quem fez (select: equipe + "Sistema"), Área (select), Aluna/turma (texto), botão Filtrar e link "Limpar"; links de paginação levam `filtroParaUrl`; subtítulo vira `"Tudo o que foi feito no sistema, do mais recente para o mais antigo."`; sem resultado com filtro → `"Nenhuma atividade encontrada com esse filtro."`.
- [ ] **Step 5:** `npm test`, `npx tsc --noEmit`, `npx eslint src`. Expected: tudo limpo.
- [ ] **Step 6:** Conferir no navegador (dev, porta 3010, com a sessão de dona que o usuário abriu; nunca digitar senha real): filtrar por um dia, por "Acessos", por "Sistema" e por um nome; a paginação mantém o filtro. Expected: só os registros certos.
- [ ] **Step 7: Commit** `Etapa 10b: filtros na aba Logs`.

### Task 4: Download CSV

**Files:**
- Create: `web/src/lib/csv.ts`, `web/src/lib/csv.test.ts`
- Modify: `web/src/lib/logs-formatar.ts` (+ teste)
- Create: `web/src/app/(painel)/logs/baixar/route.ts`, `web/src/app/(painel)/logs/botao-baixar.tsx`
- Modify: `web/src/lib/logs.ts`, `web/src/app/(painel)/logs/page.tsx`

**Interfaces:**
- Produces:
  - `celulaCsv(valor: string): string`, `linhaCsv(celulas: string[]): string` (termina em `\r\n`), `const bomCsv = "﻿"`.
  - `colunasCsvLogs = ["Quando", "Quem", "O que fez", "Onde", "Detalhes"]`; `celulasDoLog(r: RegistroLog, nomes): string[]` (detalhes unidos por `" | "`, onde vazio → `""`).
  - `nomeArquivoLogs(f: FiltroLogs): string` (em `logs-filtro.ts`): `isadance-logs-<de|inicio>-a-<ate|hoje>.csv`, sem filtro de data `isadance-logs-tudo.csv`.
  - `lerParteLogs(filtro: FiltroLogs, antesDe: number | null): Promise<{ csv: string; proximo: number | null }>` em `logs.ts` — até 1000 registros por `id desc`, `id < antesDe`; `proximo` = menor id da parte se veio cheia, senão `null`.
  - `GET /logs/baixar?<filtro>&antesDe=<id>` → JSON `{ csv, proximo }`; não-dona → 404.

- [ ] **Step 1: Testes (vermelho):**
```ts
test("célula com ; aspas e quebra vira uma célula só", () => {
  assert.equal(celulaCsv('a;b "c"\nd'), '"a;b ""c""\nd"');
});
test("célula que parece fórmula ganha apóstrofo", () => {
  for (const v of ["=1+1", "+5", "-2", "@x", "\tx", "\rx"]) assert.ok(celulaCsv(v).replace(/^"/, "").startsWith("'"), v);
});
test("linha separa por ; e termina em CRLF", () => {
  assert.equal(linhaCsv(["a", "b"]), "a;b\r\n");
});
test("nome do arquivo segue o período", () => {
  assert.equal(nomeArquivoLogs({ de: "2026-12-01", ate: "2026-12-20", quem: null, area: null, busca: null }), "isadance-logs-2026-12-01-a-2026-12-20.csv");
  assert.equal(nomeArquivoLogs({ de: null, ate: null, quem: null, area: null, busca: null }), "isadance-logs-tudo.csv");
});
test("celulasDoLog junta os detalhes com |", () => { /* registro "alterou" com valor e nome → [data, quem, "Alterou a aluna", onde, "Nome: A → B | Valor: R$ 1,00 → R$ 2,00"] */ });
```
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implementar `csv.ts`, `celulasDoLog`, `nomeArquivoLogs`, `lerParteLogs` (reusa `aplicarFiltro`).
- [ ] **Step 4:** Rota `baixar/route.ts` (GET; `membroAtual()` → não-dona 404; `antesDe` só dígitos senão `null`). `botao-baixar.tsx` (client): recebe a query do filtro e o nome do arquivo; repete `fetch` com `antesDe = proximo` até `null`, junta `bomCsv + linhaCsv(colunas) + partes`, baixa com `Blob` + `<a download>`; mostra "Preparando… (N registros)" e, em erro, "Não foi possível baixar. Tente de novo." O botão fica ao lado do Filtrar.
- [ ] **Step 5:** `npm test`, `tsc`, `eslint`. Expected: limpo.
- [ ] **Step 6:** Navegador (dev): baixar sem filtro (>1000 registros hoje: 1.162+) e com filtro de um dia; abrir o CSV e conferir: total de linhas = total do banco para o filtro (contar com um script no scratchpad, só número), nenhum id repetido, acentos corretos. Como recepção: `GET /logs/baixar` → 404.
- [ ] **Step 7: Commit** `Etapa 10b: baixar os logs filtrados em CSV`.

### Task 5: Rotina das 9h gera as mensalidades

**Files:**
- Modify: `web/src/app/api/rotina/route.ts`
- Modify: `aws/rotina-diaria/index.mjs`, `aws/rotina-diaria/index.test.mjs`

**Interfaces:**
- Produces: resposta de `/api/rotina` com `mensalidadesCriadas: number` (0 quando `aPartirDe` vem preenchido). Totais da Lambda com `mensalidadesCriadas`.

- [ ] **Step 1: Teste (vermelho)** em `index.test.mjs`: `parte()` ganha `mensalidadesCriadas` (3 na primeira, 0 nas demais) e o primeiro teste espera `{ chamadas: 3, mensalidadesCriadas: 3, geradas: 3, semDados: 3, falhas: 0, foraDoTeste: 6 }`; outro teste: resposta sem o campo (sistema antigo) soma 0.
- [ ] **Step 2:** `node --test "aws/rotina-diaria/*.test.mjs"`. Expected: FAIL.
- [ ] **Step 3:** Lambda soma `parte.mensalidadesCriadas ?? 0`. Rota: se `pedido.aPartirDe === null`, `supabaseAdmin().rpc("gerar_mensalidades")` antes de `gerarCobrancas`; erro → `console.error("Rotina diária: geração das mensalidades falhou")` e 500; inclui `mensalidadesCriadas` na resposta; `revalidatePath` também se `mensalidadesCriadas > 0`. Atualizar o comentário do topo da rota.
- [ ] **Step 4:** Testes da Lambda passam. Dev: `POST http://localhost:3010/api/rotina` com o `ROTINA_TOKEN` (lido do `.env.local` por um script do scratchpad, sem imprimir) → 200 com `mensalidadesCriadas` (0 se o mês já existe). Expected: campo presente.
- [ ] **Step 5: Commit** `Etapa 10b: rotina das 9h gera as mensalidades do mês`.

### Task 6: Rota `/api/backup`

**Files:**
- Create: `web/src/lib/backup.ts`, `web/src/lib/backup.test.ts`, `web/src/app/api/backup/route.ts`
- Modify: `web/src/proxy.ts` (matcher: `api/backup$`), `amplify.yml` (conferência e `.env.production` com `BACKUP_TOKEN`), `web/.env.example` (`BACKUP_TOKEN=`)

**Interfaces:**
- Produces (em `backup.ts`):
  - `const tabelasDoBackup: readonly { nome: string; chave: string | null; tipoChave: "uuid" | "numero" | null }[]` na ordem global (`chave: null` = inteira); `comprovantes` com `chave: "id"` (de `pagamentos` com `comprovante` não nulo).
  - `type PedidoBackup = { tabela: string; aPartirDe: string | null }`; `lerPedidoBackup(corpo: unknown): PedidoBackup | null` — vazio → `{ tabela: "turmas", aPartirDe: null }`; tabela fora da lista, `aPartirDe` em tabela sem chave, ou fora do formato da chave → `null`.
  - `proximoPedido(tabela: string, ultimaChave: string | null, veioCheia: boolean): PedidoBackup | null` — cheia → mesma tabela a partir da última chave; senão → próxima tabela do início; depois de `comprovantes` → `null`.
  - `const tamanhoParteBackup = 1000`.
- Resposta da rota: `{ tabela, linhas?: unknown[], arquivos?: { caminho: string; url: string }[], proximo: PedidoBackup | null }`.

- [ ] **Step 1: Testes (vermelho):**
```ts
test("pedido vazio começa pela primeira tabela", () => assert.deepEqual(lerPedidoBackup(undefined), { tabela: "turmas", aPartirDe: null }));
test("recusa tabela desconhecida, cursor em tabela inteira e cursor fora do formato", () => {
  assert.equal(lerPedidoBackup({ tabela: "auth.users" }), null);
  assert.equal(lerPedidoBackup({ tabela: "clientes_asaas", aPartirDe: "52998224725" }), null);
  assert.equal(lerPedidoBackup({ tabela: "logs", aPartirDe: "abc" }), null);
  assert.equal(lerPedidoBackup({ tabela: "alunas", aPartirDe: "1" }), null);
});
test("aceita cursor numérico em logs e uuid em alunas", () => { /* "1500" e um uuid válido */ });
test("parte cheia continua na mesma tabela; incompleta passa para a próxima; fim depois das fotos", () => {
  assert.deepEqual(proximoPedido("logs", "1500", true), { tabela: "logs", aPartirDe: "1500" });
  assert.deepEqual(proximoPedido("logs", "1500", false), { tabela: "comprovantes", aPartirDe: null });
  assert.deepEqual(proximoPedido("mensalidades", null, false), { tabela: "equipe", aPartirDe: null });
  assert.equal(proximoPedido("comprovantes", null, false), null);
});
test("ordem das tabelas segue as chaves estrangeiras", () => {
  assert.deepEqual(tabelasDoBackup.map((t) => t.nome), ["turmas", "alunas", "matriculas", "mensalidades", "equipe", "pagamentos", "clientes_asaas", "cobrancas", "logs", "comprovantes"]);
});
```
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implementar `backup.ts` e a rota (mesmo esqueleto de `/api/rotina`: `tokenConfere(senha, process.env.BACKUP_TOKEN ?? "")` → 401; corpo inválido → 400; tabela com chave: `select("*").order(chave).gt(chave, aPartirDe).limit(1000)`; sem chave: `select("*")` paginado internamente com `.range` até acabar; `comprovantes`: `pagamentos` `id, comprovante` não nulo, e `createSignedUrls(caminhos, 300)`; erro → `console.error("Backup falhou na tabela", tabela)` e 500, sem mensagem do banco). Proxy, `amplify.yml` e `.env.example`.
- [ ] **Step 4:** `npm test`, `tsc`, `eslint`. Dev, com `BACKUP_TOKEN` provisório no `.env.local` (gerado por script, nunca impresso): script no scratchpad percorre a rota do início ao fim e imprime só `tabela: linhas/arquivos` e o número de partes; sem token → 401; `{tabela:"x"}` → 400. Expected: contagens iguais às do `medir_backup.ts` (turmas 5, alunas 8… logs ≥ 1.162, 3 fotos).
- [ ] **Step 5: Commit** `Etapa 10b: rota de backup (só leitura, em partes)`.

### Task 7: Lambda — tarefa de backup

**Files:**
- Modify: `aws/rotina-diaria/index.mjs`, `aws/rotina-diaria/index.test.mjs`

**Interfaces:**
- Consumes: resposta da Task 6.
- Produces:
  - `rodarBackup({ url, token, data, s3, buscar = fetch, maxChamadas = 2000 }): Promise<Record<string, number>>` — `data` = `AAAA-MM-DD` (Brasília); `s3 = { gravar(chave: string, corpo: string | Uint8Array, tipo: string): Promise<void>; existe(chave: string): Promise<boolean> }`. Cada parte com `linhas` → `semanal/<data>/<tabela>/<NNNN>.json` (NNNN = 0001…, por tabela); cada arquivo de `arquivos` → baixa a `url` e grava `comprovantes/<caminho>` se `!existe`; no fim, `semanal/<data>/pronto.json` com as contagens. Devolve contagens por tabela + `fotosNovas`.
  - `handler(event)`: `event?.tarefa ?? "rotina"`; `"rotina"` → `rodarRotina`; `"backup"` → `rodarBackup` com `BACKUP_URL`, `BACKUP_TOKEN`, `BACKUP_BALDE` e um `s3` real criado com `await import("@aws-sdk/client-s3")` (Put/HeadObject; `NotFound` → `false`); outra → erro `Tarefa desconhecida`.

- [ ] **Step 1: Testes (vermelho)** com `buscarFalso` e um `s3` falso (Map):
  - percorre `turmas` (1 parte), `logs` (2 partes), `comprovantes` (2 arquivos, 1 já existe) → grava `semanal/2026-12-20/turmas/0001.json`, `logs/0001.json`, `logs/0002.json`, 1 foto nova, e `pronto.json` **por último**;
  - repassa `proximo` como corpo do pedido seguinte; `Authorization: Bearer <token>`;
  - resposta ≠ 200 → rejeita com `Backup respondeu 500` e **não** grava `pronto.json`;
  - download de foto falhou → rejeita;
  - sem `url`, `token` ou `balde` → erro antes de chamar;
  - `handler({ tarefa: "x" })` → `Tarefa desconhecida`.
- [ ] **Step 2:** `node --test "aws/rotina-diaria/*.test.mjs"`. Expected: FAIL.
- [ ] **Step 3:** Implementar. Log da Lambda: `console.log("Backup semanal:", JSON.stringify(contagens))`. Atualizar o comentário do topo (duas tarefas, variáveis novas, permissão S3).
- [ ] **Step 4:** Testes passam. Expected: PASS (todos, inclusive os da rotina).
- [ ] **Step 5: Commit** `Etapa 10b: Lambda faz o backup semanal no S3`.

### Task 8: Restauração e verificação do backup

**Files:**
- Create: `web/scripts/restaurar-backup.ts`
- Modify: `web/package.json` (`pg` e `@types/pg` em `devDependencies`), `web/.env.example` (`SUPABASE_DB_URL=` com comentário: só local, nunca na Amplify)

**Interfaces:**
- Consumes: pasta local com `semanal/<data>/...` e `comprovantes/...` (layout da Task 7).
- Produces: `node --env-file=.env.local scripts/restaurar-backup.ts <pasta> --esquema <nome> [--preparar-teste] [--conferir] [--limpar]`.

- [ ] **Step 1:** Script:
  - Sempre: lê `pronto.json` (recusa sem ele: cópia incompleta); conecta por `SUPABASE_DB_URL`; nunca imprime a URL nem linhas.
  - `--preparar-teste` (só com `--esquema restauracao_teste`): `create schema`; para cada tabela, `create table restauracao_teste.<t> (like public.<t> including all)`; recria as chaves estrangeiras entre as tabelas copiadas (lidas de `pg_constraint` de `public`, menos as que apontam para `auth`).
  - Carga, numa transação, na ordem global: `insert into <esquema>.<t> overriding system value select * from jsonb_populate_recordset(null::<esquema>.<t>, $1)` por arquivo de parte. Se `--esquema public`: recusa se `public.alunas` ou `public.logs` tiver linhas; `set local session_replication_role = replica` antes da carga; depois envia as fotos ao balde `comprovantes` (variáveis `RESTAURAR_SUPABASE_URL`/`RESTAURAR_SECRET_KEY`, e recusa se `RESTAURAR_SUPABASE_URL` = `SUPABASE_URL`).
  - `--conferir`: por tabela, `count(*)` de `(<esquema>.t except public.t)` (deve ser 0) e de `(public.t except <esquema>.t)` (logs: só registros com `criado_em` ≤ hora do `pronto.json`); fotos: sha256 de cada arquivo local = sha256 do download do Storage. Imprime só tabela + contagens + `ok`/`FALHOU`.
  - `--limpar`: `drop schema restauracao_teste cascade` (recusa qualquer outro nome).
- [ ] **Step 2:** `npm install -D pg @types/pg`, `npm audit`. Expected: 0 vulnerabilidades altas.
- [ ] **Step 3:** Ensaio local sem AWS: script do scratchpad grava em `<scratchpad>/backup-local/` o mesmo layout da Task 7 percorrendo a rota de dev da Task 6 (reaproveita `rodarBackup` com um `s3` de disco). Usuário põe `SUPABASE_DB_URL` no `.env.local`. Rodar `--preparar-teste`, carga, `--conferir`. Expected: todas as tabelas `ok`, fotos `ok`.
- [ ] **Step 4:** `--limpar`. Expected: esquema removido. Apagar `<scratchpad>/backup-local/` (contém dados pessoais).
- [ ] **Step 5:** `tsc`, `eslint scripts`. **Commit** `Etapa 10b: script de restauração e conferência do backup`.

### Task 9: Documentação e versão

**Files:**
- Modify: `web/README.md`, `docs/plano.md` (linhas 33 e 50; teste completo da restauração pendente na etapa 12), `CHANGELOG.md` (`## 0.10.2 (<data>)`), `web/package.json` e `web/package-lock.json` (0.10.2)

- [ ] **Step 1: README** — seções: "Logs" (para sempre, campos ocultos, filtros, download); "Rotina diária" (agora gera mensalidades; pg_cron desligado); "Alarme" (SNS `isadance-alertas` + alarme `Errors` ≥ 1 em 1 h, link `https://us-east-2.console.aws.amazon.com/sns/v3/home?region=us-east-2` e `https://us-east-2.console.aws.amazon.com/cloudwatch/home?region=us-east-2#alarmsV2:`); "Backup" (balde: nome `isadance-backup-<sufixo>`, bloqueio público, SSE-S3, ciclo de vida `semanal/` 56 dias; política da função da Lambda só nesse balde — `s3:PutObject`, `s3:GetObject`, `s3:ListBucket`; variáveis `BACKUP_URL`, `BACKUP_TOKEN`, `BACKUP_BALDE`; tempo limite; agendamento `isadance-backup-semanal` `cron(0 4 ? * SUN *)`; baixar uma cópia pelo CloudShell com `aws s3 cp --recursive`; restaurar e conferir com o script).
- [ ] **Step 2:** plano, CHANGELOG (em português, para o usuário), versão.
- [ ] **Step 3:** `npm test`, `node --test "aws/rotina-diaria/*.test.mjs"`, `tsc`, `eslint`, `npm run build` (matar a porta 3010 antes). Expected: tudo verde.
- [ ] **Step 4: Commit** `Etapa 10b: documentação e versão 0.10.2`.

### Task 10: Revisões e push

- [ ] **Step 1:** Em paralelo: `seguranca` e `governanca-dados` sobre o intervalo da etapa; revisão geral (opus) com o pacote do `review-package`.
- [ ] **Step 2:** Conferir cada achado; corrigir os importantes (teste vermelho → verde); registrar no ledger.
- [ ] **Step 3:** Varredura de segredos no intervalo (`sb_secret_`, `sb_publishable_`, `$aact_` com valor, `.env` fora `.env.example`). Usuário já rodou o `09`. Push (sem tag ainda).

### Task 11: AWS de verdade e teste ponta a ponta

- [ ] **Step 1 (usuário, com o README):** `BACKUP_TOKEN` na Amplify (novo, ≠ `ROTINA_TOKEN`); esperar o deploy (sondar `/api/backup` sem token → 401, com o token → 200).
- [ ] **Step 2 (usuário):** colar o novo `index.mjs` na Lambda; variáveis; tempo limite; criar o balde, a permissão, o agendamento do backup, o tópico SNS (confirmar o e-mail) e o alarme.
- [ ] **Step 3:** Teste na Lambda com `{"tarefa":"backup"}` → log com contagens; `pronto.json` no balde. Teste com `{}` → rotina com `mensalidadesCriadas`. Teste com `{"tarefa":"x"}` → falha → e-mail do alarme chega.
- [ ] **Step 4 (usuário):** baixar a cópia pelo CloudShell; rodar a restauração no esquema de teste, `--conferir`, `--limpar` (Task 8, agora com a cópia real do S3). Expected: tudo `ok`.
- [ ] **Step 5:** Tag anotada `v0.10.2` e push com `--tags`; atualizar a memória do projeto.
