# Etapa 8: mensalidades automáticas e baixa manual — Plano de implementação

> **Para quem for executar:** use superpowers:executing-plans (ou superpowers:subagent-driven-development) para seguir este plano tarefa por tarefa. Os passos usam caixas de marcar (`- [ ]`).

**Objetivo:** o sistema cria sozinho a mensalidade de cada mês e a equipe registra pagamentos recebidos no studio (dinheiro, Pix, cartão) com foto obrigatória do comprovante. A dona confere essas baixas uma vez por mês. As atrasadas mostram a multa de 2%, e a aluna ganha o campo Responsável.

**Arquitetura:**
- As regras que protegem dinheiro moram **no banco** (`supabase/05-mensalidades.sql`): RLS, triggers e uma função `gerar_mensalidades()` disparada todo dia pelo pg_cron.
- O Next.js só mostra e envia: as Server Actions validam de novo, sobem a foto ao Storage privado e gravam em `pagamentos`.
- `mensalidades.paga_em` passa a ser preenchida só por trigger, a partir de `pagamentos`.

**Tecnologias:** Supabase (Postgres, RLS, Storage, pg_cron), Next.js 16.4.6 (Server Actions, `cacheComponents`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-28-etapa8-mensalidades-design.md`. Leia antes, porque as regras de negócio estão lá.

## Regras gerais

- **Fuso:** "hoje" é sempre Brasília.
  - No banco: `(now() at time zone 'America/Sao_Paulo')::date`.
  - No Next: `hoje()` de `src/lib/hoje.ts` e `diaEmBrasilia` de `src/lib/fuso.ts`.
- **Multa:** `taxaMulta = 0.02`, numa constante só (`src/lib/mensalidades.ts`). Arredondar para centavos. Sem juros.
- **Formas:**
  - banco: `dinheiro`, `pix`, `cartao`, `asaas`;
  - manuais (tela e insert da equipe): `dinheiro`, `pix`, `cartao`;
  - rótulos na tela: "Dinheiro", "Pix", "Cartão".
- **Foto:** balde privado `comprovantes`, até 2 MB, `image/jpeg|png|webp`, caminho `AAAA/MM/<id do pagamento>.jpg` (AAAA/MM = mês do `pago_em`). Link assinado de 300 segundos.
- **Chave secreta** (`supabaseAdmin()`): só para chamar `gerar_mensalidades` depois de salvar a aluna e nos scripts de verificação. Nunca em leitura de tela.
- **Segredos:** nunca imprimir chaves. Antes do push, conferir o intervalo de commits em busca de `sb_secret_`/`sb_publishable_` com valor e de `.env` fora o `.env.example`.
- **Dados reais:** a planilha do cliente não entra no repositório. Os testes usam só dados fictícios.
- **Textos de tela:** português, frases curtas, no estilo das telas atuais.
- Cada formulário novo fica dentro de `DescartaAoSair dados={props}` (`components/formulario.tsx`).
- Imports entre arquivos de `src/lib` usam a extensão `.ts`, por causa do `node --test`.

## Pontos de atenção (o que mais pode dar errado com a equipe usando)

1. **Foto grande do celular** (iPhone em HEIC, 4–12 MB): precisa ser reduzida para JPEG abaixo de 2 MB antes de sair do aparelho. Se o navegador não conseguir ler a imagem, a tela avisa "Não foi possível ler esta foto. Tire outra ou envie um print." em vez de travar. → Tarefa 4, passo no navegador com uma foto grande.
2. **Duas pessoas (ou duplo clique) dando baixa na mesma mensalidade:** só uma baixa vale. A outra recebe "Esta mensalidade já tem baixa." → Tarefa 1 (índice único, teste no script) e Tarefa 4 (mensagem para o código `23505`).
3. **Baixa às 22h de Brasília com a data de hoje:** aceita, mesmo com o servidor em UTC já no dia seguinte. → Tarefa 1 (trigger em Brasília, teste) e Tarefa 4 (`validarBaixa` recebe `hoje`, teste).
4. **Valor digitado com vírgula** ("122,40"): vale 122.40. → teste em `validarBaixa`.
5. **Desfazer e dar baixa de novo** na mesma mensalidade: permitido, e a mensalidade volta a ficar paga. → Tarefa 1, teste no script.

---

### Tarefa 1: Banco — geração, pagamentos, travas e Storage

**Arquivos:**
- Criar: `supabase/05-mensalidades.sql`
- Criar: `web/scripts/verificar-mensalidades.ts`, no estilo de `web/scripts/verificar-logs.ts` (`conferir()`, `exigir()`, cliente `admin` e `anonimo`)
- Criar: `supabase/testes/05-travas.sql`, rodado pelo usuário no SQL Editor

**Interfaces (produz):**
- `alunas.responsavel text null`, `alunas.cobrar_desde date not null`.
- Tabela `pagamentos`, com as colunas da spec. FK `registrado_por`/`conferido_por`/`desfeito_por` → `equipe(user_id)`. `registrado_por uuid not null default auth.uid()`, então a tela não precisa enviar o id.
- `public.gerar_mensalidades(p_aluna uuid default null, p_hoje date default null) returns integer`. `p_hoje` null = hoje em Brasília. Retorna quantas mensalidades criou.
- Balde `comprovantes`. Job pg_cron `gerar-mensalidades`, `'0 6 * * *'`, `select public.gerar_mensalidades()`.

**O que o `05-mensalidades.sql` faz** (comentado em português, como os scripts 01–04, e reexecutável quando possível com `if not exists`/`on conflict`):

1. **`alunas`:**
   - adicionar `responsavel` e `cobrar_desde`;
   - preencher as existentes com `(criada_em at time zone 'America/Sao_Paulo')::date`;
   - default = hoje em Brasília.
   - Trigger `before update`: quando `ativa` passa de false para true, `cobrar_desde` = hoje em Brasília.
2. **`gerar_mensalidades`** (`security definer`, `search_path = ''`):
   - para cada aluna ativa (filtrada por `p_aluna` se vier), insere `(aluna_id, referencia = to_char(hoje,'YYYY-MM'), vencimento = make_date(ano, mês, dia_vencimento), valor = valor_mensalidade)`;
   - só quando `vencimento >= cobrar_desde`;
   - usa `on conflict (aluna_id, referencia) do nothing`;
   - `revoke execute ... from public, anon, authenticated`; `grant` para `service_role`.
3. **`pagamentos`:** tabela, `check (valor_recebido > 0)`, `check` de forma e índice único parcial `(mensalidade_id) where desfeito_em is null`.
   - Trigger **antes do insert**:
     - `registrado_em = now()`;
     - conferido_* e desfeito_* nulos;
     - recusar `pago_em` > hoje em Brasília;
     - forma manual exige comprovante **existente** em `storage.objects` (`bucket_id = 'comprovantes'`).
   - Trigger **antes do update** (vale para todos, inclusive a chave secreta):
     - recusar mudança em qualquer coluna fora conferido_* e desfeito_*/motivo;
     - recusar desfazer sem motivo (vazio após `trim`), mexer em pagamento já desfeito e conferir um desfeito;
     - conferir e desfazer gravam `*_por = auth.uid()` e `*_em = now()`, mas o valor de `*_por` só é forçado quando `auth.uid()` não é nulo.
   - Trigger **depois do insert/update** (`security definer`): `mensalidades.paga_em` = `pago_em` do pagamento ativo, ou null se não houver.
   - Mensagens dos `raise exception` em português, porque aparecem na tela.
4. **RLS:**
   - `drop policy "equipe acessa mensalidades"`; criar `for select` para a equipe;
   - `pagamentos`:
     - `select` para a equipe;
     - `insert` com `with check (eh_da_equipe() and registrado_por = auth.uid() and forma in ('dinheiro','pix','cartao') and comprovante is not null)`;
     - `update` com `using/with check (eh_dona())`;
     - sem policy de delete.
5. **Logs:** trigger `registrar_alteracao` em `pagamentos`. No `case` do "onde": aluna + referência da mensalidade (`'Nome, AAAA-MM'`).
6. **Storage:**
   - `insert into storage.buckets` (privado, `file_size_limit = 2097152`, tipos acima) com `on conflict do nothing`;
   - policies em `storage.objects` `for insert` e `for select` `to authenticated` com `bucket_id = 'comprovantes' and (select public.eh_da_equipe())`;
   - sem update nem delete.
7. **pg_cron:** `create extension if not exists pg_cron;` e `select cron.schedule('gerar-mensalidades', '0 6 * * *', $$select public.gerar_mensalidades()$$);`. Se o Supabase recusar a extensão por SQL, o comentário manda ativar em Database → Extensions e rodar de novo.

- [ ] **Passo 1: Escrever `verificar-mensalidades.ts`.** Ele cria e remove os próprios dados de teste: alunas "Teste mensalidade …", foto mínima JPEG subida com a chave secreta. Confere:
  - **geração com `p_hoje = '2026-11-20'`, sempre passando `p_aluna`** (para não gerar novembro para as alunas de exemplo):
    - aluna com `cobrar_desde = '2026-11-20'`, dia 10 → 0 criadas;
    - aluna com `cobrar_desde = '2026-11-20'`, dia 20 → 1 (no dia do vencimento conta);
    - aluna com `cobrar_desde = '2026-11-05'`, dia 10 → 1, com `vencimento = 2026-11-10` e `valor = valor_mensalidade`;
    - aluna inativa → 0;
    - rodar de novo → 0 (idempotente).
  - **reativação:** desativar e reativar → `cobrar_desde` = hoje em Brasília.
  - **pagamento pela chave secreta:**
    - insert manual com comprovante inexistente → recusado;
    - `pago_em` amanhã (Brasília) → recusado;
    - `pago_em` hoje → aceito, e a mensalidade fica com `paga_em` igual;
    - segundo pagamento ativo na mesma mensalidade → recusado (código `23505`);
    - update de `valor_recebido` → recusado;
    - desfazer sem motivo → recusado;
    - desfazer com motivo → `paga_em` volta a null;
    - nova baixa depois de desfeita → aceita e `paga_em` preenchida.
  - **sem login (`anonimo`):** não lê `pagamentos` nem `mensalidades`, não baixa a foto do balde.
  - **logs:** existe registro de `pagamentos` com descrição "Teste mensalidade …, 2026-11".
  - **limpeza:** apagar pagamentos, alunas (as mensalidades vão em cascata) e a foto.
- [ ] **Passo 2: Rodar e ver falhar** (o SQL ainda não existe). Na pasta `web`: `node --env-file=.env.local scripts/verificar-mensalidades.ts`. Esperado: erro de coluna `cobrar_desde` ou de função inexistente.
- [ ] **Passo 3: Escrever `05-mensalidades.sql`** com o conteúdo descrito acima.
- [ ] **Passo 4: Escrever `supabase/testes/05-travas.sql`:**
  - é **um** bloco `do $$ … $$`;
  - cria, dentro da transação, dois usuários falsos em `auth.users` (só `id` e `email`) e as linhas em `equipe` (`dona`, `recepcao`), mais uma aluna, uma mensalidade e um objeto falso em `storage.objects`;
  - troca de papel com `set_config('role','authenticated',true)` e `set_config('request.jwt.claims', '{"sub":"<id>","role":"authenticated"}', true)`; volta com `set_config('role','postgres',true)`;
  - cada caso vira uma linha "ok"/"FALHOU" num texto;
  - no fim, `raise exception` com o relatório. Isso desfaz tudo; o comentário do topo explica que o "erro" é proposital.
  - **Casos:**
    - recepção não altera `paga_em` (update afeta 0 linhas) e não apaga mensalidade;
    - recepção insere pagamento com comprovante → ok; sem comprovante → recusado; com `registrado_por` de outra pessoa → recusado; com forma `asaas` → recusado;
    - recepção não altera nem apaga pagamento;
    - recepção não executa `gerar_mensalidades`;
    - dona confere (grava `conferido_por` = id da dona) e desfaz com motivo;
    - o job `gerar-mensalidades` existe em `cron.job` com `'0 6 * * *'`;
    - `pg_policies` de `storage.objects` tem insert e select de `comprovantes` e nenhuma de update/delete.
- [ ] **Passo 5: Você roda o SQL** (usuário): `05-mensalidades.sql` e depois `testes/05-travas.sql` no SQL Editor. Esperado: o primeiro sem erro; o segundo termina com a mensagem "RELATÓRIO … 0 falhas". Cole o relatório no chat.
- [ ] **Passo 6: Rodar o script de novo.** Esperado: todas as linhas `ok`, terminando com "0 falhas".
- [ ] **Passo 7: Commit:** `git add supabase/05-mensalidades.sql supabase/testes/05-travas.sql web/scripts/verificar-mensalidades.ts` e commit "Etapa 8: banco das mensalidades automáticas e das baixas".

### Tarefa 2: Responsável e mensalidade na hora do cadastro

**Arquivos:**
- Modificar: `web/src/lib/dados.ts` (`Aluna.responsavel: string | null`, `colunasAluna`, `paraAluna`)
- Modificar: `web/src/app/(painel)/alunas/acoes.ts`, `formulario-aluna.tsx`, `page.tsx` (lista)
- Modificar: `web/src/lib/logs-formatar.ts` + teste

**Interfaces:** consome `gerar_mensalidades` (Tarefa 1); produz `Aluna.responsavel`.

- [ ] **Passo 1: Teste em `logs-formatar.test.ts`.** `descreverAlteracoes("alterou", { responsavel: { antes: null, depois: "Carla" } })` → `["Responsável: — → Carla"]`, no mesmo formato das linhas que já existem nos testes. `cobrar_desde` "2026-11-20" → "Cobrar desde: 20/11/2026".
- [ ] **Passo 2: `npm test`** → falha.
- [ ] **Passo 3: Rótulos em `campos`** de `logs-formatar.ts`: `responsavel` ("Responsável") e `cobrar_desde` ("Cobrar desde", com `formatarDia`). `npm test` → passa.
- [ ] **Passo 4: Formulário:**
  - campo opcional "Responsável" logo abaixo de Nome, com a dica "Para alunas menores: quem recebe a cobrança.";
  - a action grava `responsavel` (texto aparado, vazio → null);
  - depois de salvar uma aluna **nova** ou **reativada** (`ativa` era false e agora é true; ler o `ativa` atual antes do update), chama `supabaseAdmin().rpc("gerar_mensalidades", { p_aluna: alunaId })`; se falhar, só `console.error`, porque a rotina da madrugada cobre.
  - A lista de alunas mostra o responsável em texto menor abaixo do nome, quando houver.
- [ ] **Passo 5: Verificar** com `npm run lint`, `npx tsc --noEmit` e `npm test`. No navegador (sessão do usuário): criar a aluna fictícia "Teste Responsável", com vencimento num dia ≥ hoje, e ver a mensalidade do mês aparecer em Mensalidades. Depois inativá-la (dado de teste, removido no fim da Tarefa 6).
- [ ] **Passo 6: Commit** "Etapa 8: campo Responsável e mensalidade gerada ao cadastrar".

### Tarefa 3: Multa e lista de Mensalidades com a situação da baixa

**Arquivos:**
- Modificar: `web/src/lib/mensalidades.ts` + `mensalidades.test.ts` (criar se não existir)
- Modificar: `web/src/lib/dados.ts` (`Mensalidade.pagamento`)
- Modificar: `web/src/app/(painel)/mensalidades/page.tsx`, `web/src/app/(painel)/page.tsx` (Painel)

**Interfaces (produz):**
- `export const taxaMulta = 0.02`
- `export function valorComMulta(m: Mensalidade, hoje: Date): number`: o valor se não estiver atrasada; senão `Math.round(m.valor * (1 + taxaMulta) * 100) / 100`.
- `export type FormaPagamento = "dinheiro" | "pix" | "cartao" | "asaas"`
- `Mensalidade.pagamento: { id: string; forma: FormaPagamento; valorRecebido: number; conferido: boolean } | null`, que é o pagamento não desfeito. `listarMensalidades` lê com `pagamentos(id, forma, valor_recebido, conferido_em, desfeito_em)` e escolhe o com `desfeito_em` nulo.

- [ ] **Passo 1: Testes de `valorComMulta`:**
  - vencimento 10/11, hoje 10/11 → 120;
  - hoje 11/11 → 122.4;
  - valor 85, atrasada → 86.7;
  - paga → valor sem multa.
- [ ] **Passo 2: `npm test`** → falha. **Passo 3:** implementar. **Passo 4:** `npm test` → passa.
- [ ] **Passo 5: Telas:**
  - **Mensalidades:**
    - coluna Valor das atrasadas: "R$ 120,00 + 2% = R$ 122,40";
    - não paga ganha o link **Dar baixa** → `/mensalidades/<id>/baixa`;
    - paga com pagamento manual mostra "Dinheiro · R$ 122,40", "Pix · …" ou "Cartão · …" e um selo "a conferir" (âmbar) ou "conferida" (verde);
    - paga pelo Asaas ou sem pagamento (dados antigos) fica como hoje.
    - O texto do cartão do topo ganha uma frase sobre a baixa manual ("Pagamento recebido no studio? Use Dar baixa e anexe a foto do comprovante.").
  - **Painel:** "Recebido no mês" soma `pagamento?.valorRecebido ?? valor`.
- [ ] **Passo 6: Verificar** com lint, tsc e testes; no navegador, conferir a lista com os dados de exemplo (as atrasadas de novembro mostram a multa).
- [ ] **Passo 7: Commit** "Etapa 8: multa de 2% e situação da baixa nas mensalidades".

### Tarefa 4: Dar baixa com foto do comprovante

**Arquivos:**
- Criar: `web/src/lib/baixa.ts` + `baixa.test.ts`
- Criar: `web/src/app/(painel)/mensalidades/[id]/baixa/page.tsx`, `formulario-baixa.tsx` (`"use client"`), `acoes.ts`
- Criar: `web/src/components/foto-comprovante.tsx` (`"use client"`; campo de foto com redução e prévia)
- Modificar: `web/src/lib/dados.ts` (`buscarMensalidade(id): Promise<Mensalidade | null>`, mesmo formato da lista)
- Modificar: `web/next.config.ts` (`experimental.serverActions.bodySizeLimit: "3mb"`, conforme `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md`)
- Modificar: `web/src/lib/logs-formatar.ts` + teste (`nomesTabelas.pagamentos = "o pagamento"`; rótulos `forma`, `valor_recebido`, `pago_em`, `comprovante` → "foto anexada", `conferido_em` → "Conferido em", `desfeito_em` → "Desfeito em", `motivo_desfeito` → "Motivo"; ignorar `registrado_por`, `conferido_por`, `desfeito_por` e `registrado_em` na lista de detalhes)

**Interfaces (produz):**
- `export const formasManuais = ["dinheiro", "pix", "cartao"] as const; export type FormaManual = (typeof formasManuais)[number]`
- `export const rotuloDaForma: Record<FormaPagamento, string>`: Dinheiro, Pix, Cartão, Asaas.
- `export function orientacaoDaForma(forma: FormaManual): string`, com o texto exato:
  - pix → "Anexe o print do comprovante do Pix.";
  - cartao → "Anexe a foto do recibo da maquininha.";
  - dinheiro → "Anexe a foto do recibo assinado pelo responsável. Sem recibo, fotografe o dinheiro recebido."
- `export type EntradaBaixa = { forma: string; valor: string; pagoEm: string; temFoto: boolean; tamanhoFoto: number }`
- `export function validarBaixa(e: EntradaBaixa, hoje: Date): { erros: Record<string, string>; valor: number }`, com as mensagens:
  - forma fora da lista → `forma`: "Escolha a forma de pagamento.";
  - valor (aceita vírgula) ≤ 0 ou inválido → `valor`: "Informe o valor recebido.";
  - data vazia ou inválida → `pagoEm`: "Informe a data do pagamento."; data > hoje → `pagoEm`: "A data do pagamento não pode ser no futuro.";
  - sem foto → `foto`: "Anexe a foto do comprovante."; foto > 2 MB → `foto`: "A foto ficou grande demais. Tire outra ou envie um print."

- [ ] **Passo 1: Testes de `baixa.ts`:**
  - `validarBaixa` com hoje = 20/11/2026:
    - tudo certo com "122,40" → sem erros e `valor` 122.4;
    - pagoEm "2026-11-20" → ok;
    - "2026-11-21" → erro de futuro;
    - forma "asaas" → erro de forma;
    - sem foto → erro de foto;
    - 2 MB + 1 byte → erro de tamanho;
    - valor "0" → erro de valor.
  - `orientacaoDaForma` dos três textos.
  - Rótulos de log dos campos novos.
- [ ] **Passo 2: `npm test`** → falha. **Passo 3:** implementar `baixa.ts` e os rótulos. **Passo 4:** `npm test` → passa.
- [ ] **Passo 5: `foto-comprovante.tsx`:**
  - `<input type="file" name="foto" accept="image/*">`;
  - no `change`, reduz no navegador: `createImageBitmap` → canvas com o maior lado ≤ 1600 px → `toBlob("image/jpeg", 0.8)`;
  - troca o arquivo do input pelo JPEG (`DataTransfer`) e mostra a prévia e o tamanho final;
  - se a leitura falhar, limpa o input e mostra o texto do Ponto de atenção 1.
- [ ] **Passo 6: Tela e action:**
  - **Página:**
    - mostra aluna, referência, vencimento e valor sugerido (`valorComMulta`), com a frase "Inclui a multa de 2% por atraso. Se não cobrou a multa, corrija o valor.", quando atrasada;
    - se a mensalidade não existe → `notFound()`; se já tem pagamento ativo → aviso "Esta mensalidade já tem baixa." e link de volta, sem formulário.
  - **Formulário:**
    - forma em botões de rádio, e a orientação muda conforme a forma escolhida;
    - valor (sugerido), data (padrão hoje, `max` = hoje) e foto.
  - **`registrarBaixa(mensalidadeId, _estado, formData)`:**
    - `supabaseDaEquipe()` primeiro;
    - `validarBaixa` com `hoje()`;
    - gera o id com `crypto.randomUUID()` e sobe a foto em `AAAA/MM/<id>.jpg` com `contentType: "image/jpeg"`;
    - insere o pagamento com esse `id` e o caminho (`registrado_por` vem do default `auth.uid()` do banco);
    - erro `23505` → `geral`: "Esta mensalidade já tem baixa."; outros erros → "Não foi possível salvar: …";
    - `revalidatePath("/", "layout")` e `redirect("/mensalidades")`.
    - A foto órfã (subiu, mas o insert falhou) fica registrada no README como aceitável.
  - Envolver o formulário em `DescartaAoSair`.
- [ ] **Passo 7: Verificar:**
  - lint, tsc, testes e `npm run build` (antes, parar o `next dev` pela porta 3010).
  - No navegador, como dona (o usuário entra; eu nunca clico em Entrar), na largura de 390 px:
    - dar baixa em Pix numa mensalidade fictícia atrasada, com uma foto grande (≥ 4 MB, gerada no scratchpad) → a prévia mostra < 2 MB, a lista mostra "Pix · R$ … · a conferir" e os Logs mostram "Criou o pagamento";
    - tentar sem foto → mensagem de foto;
    - abrir `/mensalidades/<id>/baixa` de novo → "Esta mensalidade já tem baixa.";
    - cancelar no meio e reabrir → formulário limpo.
- [ ] **Passo 8: Commit** "Etapa 8: baixa manual com foto do comprovante".

### Tarefa 5: Conferência da dona

**Arquivos:**
- Criar: `web/src/app/(painel)/conferencia/page.tsx`, `acoes.ts`, `botoes-conferencia.tsx` (`"use client"`; Conferir e Desfazer, este com campo de motivo)
- Criar: `web/src/lib/conferencia.ts` + `conferencia.test.ts`
- Modificar: `web/src/lib/dados.ts` (`listarPagamentosAConferir()`, `linkDoComprovante(caminho)`)
- Modificar: `web/src/app/(painel)/layout.tsx` (item "Conferência" no menu, só para a dona, junto de "Logs")

**Interfaces (produz):**
- `export type PagamentoAConferir = { id: string; mensalidadeId: string; alunaNome: string; referencia: string; forma: FormaManual; valorRecebido: number; pagoEm: Date; registradoPor: string; registradoEm: Date; comprovante: string }`. `registradoPor` é o nome, vindo do join com `equipe`.
- `listarPagamentosAConferir(): Promise<PagamentoAConferir[]>`: não conferidos, não desfeitos, forma manual, do mais antigo para o mais novo.
- `linkDoComprovante(caminho: string): Promise<string | null>`: `createSignedUrl(caminho, 300)` com o cliente da equipe.
- `export function totaisPorPessoaEForma(lista: PagamentoAConferir[]): { pessoa: string; forma: FormaManual; quantidade: number; total: number }[]`, ordenado por pessoa e depois por forma.
- Actions: `conferirPagamento(id: string)` e `desfazerPagamento(id: string, _estado, formData)` (motivo obrigatório: "Explique por que a baixa está sendo desfeita.").

- [ ] **Passo 1: Testes de `totaisPorPessoaEForma`:**
  - Ana dinheiro 120 + Ana dinheiro 122,40 + Ana pix 100 + Bia cartão 85 → `[Ana/dinheiro 2/242.4, Ana/pix 1/100, Bia/cartao 1/85]`;
  - lista vazia → `[]`.
- [ ] **Passo 2: `npm test`** → falha. **Passo 3:** implementar. **Passo 4:** `npm test` → passa.
- [ ] **Passo 5: Tela:**
  - `notFound()` para quem não é dona (igual aos Logs);
  - cabeçalho "Conferência" com a descrição "Baixas feitas no studio que ainda não foram conferidas com o extrato ou o dinheiro entregue.";
  - quadro dos totais, depois a lista com o link "Ver foto" (abre o link assinado numa aba nova) e os botões;
  - lista vazia → "Nenhuma baixa para conferir.";
  - as actions chamam `membroAtual()`, recusam quem não é dona (o banco também recusa), fazem update de `conferido_em = now` ou de `desfeito_em = now` + `motivo_desfeito` (os `*_por` o trigger preenche), e depois `revalidatePath("/", "layout")`.
- [ ] **Passo 6: Verificar:**
  - lint, tsc, testes e build;
  - no navegador, como dona: a baixa da Tarefa 4 aparece com o total certo; "Ver foto" abre a imagem; conferir faz a baixa sair da lista e a Mensalidades mostrar "conferida"; dar outra baixa fictícia e desfazer sem motivo dá erro, com motivo faz a mensalidade voltar a "atrasada"; Logs mostram as duas ações.
  - **Você testa com o acesso de recepção** (usuário): o menu não tem "Conferência" e `/conferencia` mostra "página não encontrada".
- [ ] **Passo 7: Commit** "Etapa 8: conferência das baixas pela dona".

### Tarefa 6: Fechamento da etapa (v0.8.0)

**Arquivos:** `web/README.md`, `CHANGELOG.md`, `docs/plano.md`, `web/package.json` + `package-lock.json`

- [ ] **Passo 1: README:**
  - mapa de arquivos (os novos);
  - seção "Mensalidades e baixas": a regra da primeira mensalidade, o pg_cron e a transição na Etapa 10, a foto órfã, como rodar `verificar-mensalidades.ts` e `testes/05-travas.sql`;
  - o horário 06:00 UTC = 03:00 Brasília.
- [ ] **Passo 2: `docs/plano.md`:** Etapa 8 "feito (v0.8.0)". Em "Fluxo de cobrança", acrescentar: baixa manual com foto (dinheiro, Pix, cartão), conferência mensal da dona, multa única de 2% sem juros, campo Responsável.
- [ ] **Passo 3: Versão:** `package.json` 0.8.0 (`npm version 0.8.0 --no-git-tag-version` na pasta `web`) e entrada 0.8.0 no CHANGELOG, voltada à equipe do studio.
- [ ] **Passo 4: Limpeza:** remover a aluna "Teste Responsável" e as baixas fictícias pelo script admin. Pagamentos de teste: apagar com a chave secreta (a RLS não deixa a equipe apagar). Restaurar os dados de exemplo se algum foi alterado (`.superpowers/sdd/2026-11-14-deploy-amplify/dados-demo.mjs`, se preciso).
- [ ] **Passo 5: Verificação final:**
  - `npm test`, lint, tsc, `npm run build` e `verificar-mensalidades.ts` → "0 falhas";
  - revisor novo no modelo mais capaz lendo o branch inteiro contra a spec; corrigir o que ele achar e for confirmado.
- [ ] **Passo 6: Commit, tag e push:**
  - conferir segredos no intervalo de commits;
  - commit "Etapa 8: mensalidades automáticas e baixa manual (v0.8.0)";
  - `git tag -a v0.8.0 -m "Etapa 8: mensalidades automáticas e baixa manual"`;
  - `git push && git push --tags`.
  - Depois, conferir no ar (Amplify): a versão 0.8.0 no rodapé e a tela de baixa abrindo.
- [ ] **Passo 7: Amanhã às 3h** (usuário ou eu, no dia seguinte): no SQL Editor, `select * from cron.job_run_details order by start_time desc limit 3;` deve mostrar a execução com `status = 'succeeded'`.
