# Configurações da dona e olho na senha — Plano de implementação (0.8.1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a dona vê os logins da equipe e troca a senha de qualquer um (inclusive a dela), confirmando com a própria senha; todo campo de senha tem o olho.

**Architecture:**
- O banco ganha `06-configuracoes.sql` com quatro coisas:
  - a lista dos logins com e-mail, só para a dona;
  - o registro da troca no log;
  - o encerramento das sessões de um login;
  - a checagem de que a sessão ainda existe, dentro de `eh_da_equipe()`, `eh_dona()` e da nova `membro_da_sessao()`.
- A troca é uma Server Action que confere a dona, confere a senha dela com um login descartável e grava a senha nova com a chave secreta (`auth.admin.updateUserById`). Depois registra no log e encerra as sessões do login trocado.

**Tech Stack:** Next 16.4.6 (Server Actions, `useActionState`), Supabase Auth/Postgres, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-28-configuracoes-senha-design.md`

## Global Constraints

- Textos da tela em português. Mensagens exatas:
  - "Sua senha atual não confere."
  - "As senhas não são iguais."
  - "A senha precisa ter pelo menos 8 caracteres."
  - "Senha trocada. Os aparelhos com este login vão precisar entrar de novo."
  - "Senha trocada. Entre com a senha nova."
- Mínimo de 8 caracteres. As duas senhas novas precisam ser iguais. A dona confirma com a senha dela em toda troca.
- Senha **nunca** aparece em log, em mensagem, em URL nem no estado devolvido pela action. Senha não é aparada (`trim`).
- Só a dona: a recepção recebe `notFound()` na página, e a action e as funções do banco recusam.
- Trocar a senha encerra todas as sessões daquele login.
- `supabaseAdmin()` só dentro da Server Action, nunca para montar tela (regra do `lib/supabase.ts`).
- Versão 0.8.1. A 0.8.0 é publicada antes, separada.
- Arquivos com CRLF: editar com a ferramenta Edit.

## Review Focus

1. **A dona troca a própria senha.** A sessão dela é encerrada no meio da action, e ela precisa cair no `/login` com "Senha trocada. Entre com a senha nova.", não numa tela de erro. Coberto no passo de navegador da Tarefa 4.
2. **Senha com espaço no começo ou no fim.** Precisa ser gravada como foi digitada, e o login aceita igual. Teste `validarTrocaDeSenha não apara espaços` (Tarefa 2).
3. **Senha com mais de 72 bytes** (limite do bcrypt; acentos contam 2). Recusada com mensagem clara, em vez do erro cru do Supabase. Teste `senha acima de 72 bytes` (Tarefa 2).
4. **Id de um login que não é da equipe** (formulário ou URL forjados). Nada muda, e a página dá `notFound`. Na action, o alvo precisa estar em `logins_da_equipe()` (Tarefa 4). No script, "registrar_troca_de_senha com alvo fora da equipe é recusado" (Tarefa 3).
5. **Sessão velha depois da troca.** O token de acesso antigo continua válido por até 1 hora. O RLS precisa recusá-lo, e o app precisa mandar para o login na hora. No script: "token antigo não lê mensalidades depois da troca" (Tarefa 3).

---

### Tarefa 1: Campo de senha com olho e aviso no login

**Files:**
- Create: `web/src/components/campo-senha.tsx`
- Create: `web/src/app/login/formulario-login.tsx` (o conteúdo atual de `login/page.tsx`, com o `CampoSenha`)
- Modify: `web/src/app/login/page.tsx` (passa a ser server: lê `searchParams` e passa `aviso` ao formulário)

**Interfaces:**
- Produces: `CampoSenha({ id, name, autoComplete, className?, "aria-invalid"?, "aria-describedby"? })`, um componente client.
  - Renderiza um `<input type="password|text">` com um `<button type="button">` dentro da caixa, à direita.
  - O botão tem `aria-label` "Mostrar senha" / "Esconder senha", `aria-pressed` e o ícone de olho em SVG inline (o projeto não tem biblioteca de ícones).
  - Usa `estiloEntrada` com `pr-11`.
- Produces: `/login?senha=trocada` mostra um aviso verde "Senha trocada. Entre com a senha nova.", com `role="status"`, acima do formulário. Qualquer outro valor não mostra nada.
- `login/page.tsx`: `export default async function PaginaLogin(props: PageProps<"/login">)` lê `(await props.searchParams).senha === "trocada"` e renderiza `<FormularioLogin aviso={...} />`.

- [ ] **Passo 1:** escrever `CampoSenha` e trocar o `<input type="password">` do login por ele.
  - Componente visual sem lógica testável em `node:test`. A prova é o navegador (ver o Ruling no ledger).
- [ ] **Passo 2:** separar `login/page.tsx` (server) e `formulario-login.tsx` (client, com `useActionState(entrar, {})` como hoje).
- [ ] **Passo 3 — verificar no navegador** (o `/login` não precisa de sessão). Expected:
  - o campo nasce com `type="password"`;
  - o clique no olho troca para `text` e o `aria-label` para "Esconder senha"; o segundo clique volta;
  - `/login?senha=trocada` mostra o aviso, e `/login` e `/login?senha=x` não mostram;
  - em 390 px o botão fica dentro da caixa (harness com iframe);
  - Tab chega ao botão e Enter no campo de senha ainda envia o formulário.
- [ ] **Passo 4:** `npx tsc --noEmit` e `npm run lint`. Expected: sem erros.
- [ ] **Passo 5 — commit:** `Configurações: olho no campo de senha e aviso de senha trocada no login`.

### Tarefa 2: Regras da senha nova

**Files:**
- Create: `web/src/lib/senha.ts`
- Test: `web/src/lib/senha.test.ts`

**Interfaces:**
- Produces: `type EntradaTrocaSenha = { novaSenha: string; repetir: string; senhaAtual: string }`
- Produces: `validarTrocaDeSenha(e: EntradaTrocaSenha): Partial<Record<"novaSenha" | "repetir" | "senhaAtual", string>>` (objeto vazio = tudo certo)
- Produces: `mensagemDoErroDeSenha(codigo: string | undefined): string`, que traduz o erro do Supabase ao gravar a senha.
- Produces: `const tamanhoMinimoSenha = 8`, `const bytesMaximoSenha = 72`

- [ ] **Passo 1 — testes primeiro** (`senha.test.ts`):

```ts
const ok = { novaSenha: "abcdefgh", repetir: "abcdefgh", senhaAtual: "x" };
test("senha válida: sem erros", () => assert.deepEqual(validarTrocaDeSenha(ok), {}));
test("senha com 7 caracteres", () =>
  assert.equal(validarTrocaDeSenha({ ...ok, novaSenha: "abcdefg", repetir: "abcdefg" }).novaSenha, "A senha precisa ter pelo menos 8 caracteres."));
test("senhas diferentes", () =>
  assert.equal(validarTrocaDeSenha({ ...ok, repetir: "abcdefgX" }).repetir, "As senhas não são iguais."));
test("sem a senha atual", () =>
  assert.equal(validarTrocaDeSenha({ ...ok, senhaAtual: "" }).senhaAtual, "Informe a sua senha atual."));
test("validarTrocaDeSenha não apara espaços", () => {
  // " abcdefg" tem 8 caracteres contando o espaço: vale. E "abcdefgh " ≠ "abcdefgh".
  assert.deepEqual(validarTrocaDeSenha({ ...ok, novaSenha: " abcdefg", repetir: " abcdefg" }), {});
  assert.equal(validarTrocaDeSenha({ ...ok, repetir: "abcdefgh " }).repetir, "As senhas não são iguais.");
});
test("senha acima de 72 bytes", () => {
  const longa = "é".repeat(37); // 37 caracteres, 74 bytes
  assert.equal(validarTrocaDeSenha({ ...ok, novaSenha: longa, repetir: longa }).novaSenha, "A senha pode ter no máximo 72 caracteres (sem acento).");
});
test("erro do Supabase traduzido", () => {
  assert.equal(mensagemDoErroDeSenha("same_password"), "A senha nova precisa ser diferente da atual.");
  assert.equal(mensagemDoErroDeSenha("weak_password"), "Senha fraca demais. Use uma senha mais longa, com letras e números.");
  assert.equal(mensagemDoErroDeSenha(undefined), "Não foi possível trocar a senha agora. Tente de novo em instantes.");
});
```

- [ ] **Passo 2:** `npm test`. Expected: FAIL (o módulo `./senha.ts` não existe).
- [ ] **Passo 3:** implementar `senha.ts`. O tamanho conta em caracteres (`[...s].length`) e em bytes (`new TextEncoder().encode(s).length`). Quando há mais de um erro no mesmo campo, vale o de tamanho.
- [ ] **Passo 4:** `npm test`. Expected: PASS, suíte 52 + 7.
- [ ] **Passo 5 — commit:** `Configurações: regras da senha nova`.

### Tarefa 3: Banco — logins da equipe, log da troca e fim das sessões

**Files:**
- Create: `supabase/06-configuracoes.sql` (pode rodar de novo; rodar depois do 05)
- Modify: `supabase/testes/05-travas.sql` (os usuários de mentira ganham uma linha em `auth.sessions`, e o "crachá" leva `session_id`)
- Modify: `web/src/lib/supabase.ts` (`buscarMembro` passa a usar a rpc `membro_da_sessao`)
- Modify: `web/src/app/login/acoes.ts` (chamada de `buscarMembro`)
- Modify: `web/src/lib/logs-formatar.ts` e `logs-formatar.test.ts` (ações novas)
- Create: `web/scripts/verificar-configuracoes.ts`

**Interfaces (SQL):**
- `eh_da_equipe()` e `eh_dona()` redefinidas: além de `ativa`, exigem `exists (select 1 from auth.sessions where id = nullif(auth.jwt()->>'session_id','')::uuid)`.
- `membro_da_sessao() returns table (nome text, perfil text)`: security definer. Devolve uma linha só se a pessoa logada é da equipe, está ativa e a sessão existe. Grant para `authenticated`.
- `logins_da_equipe() returns table (user_id uuid, nome text, perfil text, ativa boolean, email text)`: security definer, faz join de `equipe` com `auth.users`, ordena por perfil (dona primeiro) e depois nome. Se não for `eh_dona()`, levanta a exceção 'Só a dona vê os logins.'. Grant para `authenticated`.
- `registrar_troca_de_senha(p_alvo uuid, p_acao text) returns void`:
  - security definer;
  - `p_acao in ('trocou_senha','confirmacao_errada')`;
  - exige `eh_dona()`;
  - para `trocou_senha`, exige que `p_alvo` esteja na equipe;
  - insere em `logs` com `user_id = auth.uid()`, `quem` = nome da dona, `acao = p_acao`, `tabela = 'equipe'`, `registro_id = p_alvo` e `descricao` = nome do login alvo;
  - grant para `authenticated`.
- `encerrar_sessoes(p_user uuid) returns integer`: security definer. Roda `delete from auth.sessions where user_id = p_user` (os refresh tokens caem em cascata) e devolve quantas apagou. Revoke de public/anon/authenticated, grant só para `service_role`.
- `logs_acao_check` recriado com `'trocou_senha'` e `'confirmacao_errada'`.

**Interfaces (TS):**
- `AcaoLog` ganha `"trocou_senha" | "confirmacao_errada"`.
  - `descreverAcao` para `trocou_senha`: "Trocou a senha".
  - `descreverAcao` para `confirmacao_errada`: "Errou a própria senha ao trocar uma senha".
- `buscarMembro(cliente): Promise<MembroDaEquipe | null>`. Sai o parâmetro `userId`, e a função chama `cliente.rpc("membro_da_sessao").maybeSingle()`.

- [ ] **Passo 1 — testes primeiro:**
  - Em `logs-formatar.test.ts`, os dois textos de `descreverAcao` acima.
  - O script `verificar-configuracoes.ts` cria dois logins temporários pelo `admin.auth.admin.createUser`:
    - e-mails `teste-config-<aleatório>@exemplo.invalid` com `email_confirm: true`;
    - senhas geradas com `crypto.randomUUID()` e nunca impressas;
    - linhas na equipe "Dona (teste config)" (dona) e "Recepção (teste config)" (recepcao).
  - O script confere:
    1. a recepção não chama `logins_da_equipe` (erro);
    2. a dona chama `logins_da_equipe` e vê os dois logins de teste com e-mail;
    3. a recepção não chama `encerrar_sessoes` (erro de permissão);
    4. a recepção não chama `registrar_troca_de_senha` (erro);
    5. a dona registra `trocou_senha` para a recepção, e o log tem `descricao = 'Recepção (teste config)'` e nenhuma senha;
    6. `registrar_troca_de_senha` com alvo fora da equipe (um `randomUUID`) é recusado;
    7. depois de `admin.updateUserById(recepcao, {password: nova})` e de `admin.rpc('encerrar_sessoes', {p_user: recepcao})` (que devolve ≥ 1), o **token antigo** da recepção não lê mensalidades (0 linhas ou erro) e `membro_da_sessao` volta vazio;
    8. renovar a sessão antiga (`refreshSession`) falha;
    9. entrar com a senha antiga falha e com a nova funciona.
  - Limpeza: apaga as duas linhas da equipe e os dois usuários (`admin.auth.admin.deleteUser`). As linhas do log ficam, como nos outros scripts.
- [ ] **Passo 2 — RED:**
  - `npm test`: FAIL nos dois textos novos.
  - Rodar o script **antes** do 06. Expected: FAIL a partir do item 1 (as funções não existem). Anotar no ledger também o item 7 rodado à mão: com a troca de senha e sem encerrar sessões, o token antigo ainda lê mensalidades. Essa é a prova do problema.
- [ ] **Passo 3:** escrever o `06-configuracoes.sql`, ajustar o `05-travas.sql`, `buscarMembro`, `login/acoes.ts` e `logs-formatar.ts`.
- [ ] **Passo 4:** `npm test`. Expected: PASS. Depois `npx tsc --noEmit`, que também pega a chamada antiga de `buscarMembro`.
- [ ] **Passo 5 — PARAR e pedir ao usuário**, nesta ordem:
  1. rodar o `06-configuracoes.sql`;
  2. rodar o `05-travas.sql` (23 ok, 0 falha(s)).

  Até ele rodar, o app local vai para `/sem-acesso`, porque `membro_da_sessao` ainda não existe. Ordem de publicação: SQL antes do push.
- [ ] **Passo 6:** rodar `node --env-file=.env.local scripts/verificar-configuracoes.ts`. Expected: "0 falhas". Rodar também o `verificar-mensalidades.ts`. Expected: 26/26.
- [ ] **Passo 7 — commit:** `Configurações: logins da equipe, log da troca de senha e fim das sessões no banco`.

### Tarefa 4: Tela Configurações e troca de senha

**Files:**
- Create: `web/src/app/(painel)/configuracoes/page.tsx`
- Create: `web/src/app/(painel)/configuracoes/[id]/senha/page.tsx`
- Create: `web/src/app/(painel)/configuracoes/[id]/senha/formulario-senha.tsx`
- Create: `web/src/app/(painel)/configuracoes/acoes.ts`
- Modify: `web/src/lib/dados.ts` (`listarLoginsDaEquipe`)
- Modify: `web/src/components/menu.tsx` (`itensDona` ganha `{ href: "/configuracoes", rotulo: "Configurações" }` depois de Logs)

**Interfaces:**
- Consumes:
  - da Tarefa 1: `CampoSenha`;
  - da Tarefa 2: `validarTrocaDeSenha`, `mensagemDoErroDeSenha`;
  - da Tarefa 3: as rpcs `logins_da_equipe`, `registrar_troca_de_senha`, `encerrar_sessoes`.
- Produces: `type LoginDaEquipe = { userId: string; nome: string; perfil: Perfil; ativa: boolean; email: string }` e `listarLoginsDaEquipe(): Promise<LoginDaEquipe[]>` (via `supabaseDaEquipe().rpc("logins_da_equipe")`).
- Produces: `type EstadoTrocaSenha = { erros: Partial<Record<"novaSenha" | "repetir" | "senhaAtual" | "geral", string>>; trocada?: boolean }`. Nunca carrega senha.
- Produces: `trocarSenha(alvoId: string, _estado: EstadoTrocaSenha, formData: FormData): Promise<EstadoTrocaSenha>`. Os campos do formulário são `novaSenha`, `repetir` e `senhaAtual`. A ordem dentro da action importa:
  1. `supabaseDaEquipe()`; se `membroAtual().perfil !== "dona"`, lança "Só a dona troca senhas.".
  2. `validarTrocaDeSenha`; se houver erro, devolve `{ erros }`.
  3. Busca a lista de `logins_da_equipe`. Se `alvoId` não está nela, devolve `{ erros: { geral: "Login não encontrado." } }`.
  4. Pega o e-mail da dona com `(await db.auth.getClaims()).data.claims.email`.
  5. Confere a senha da dona com um cliente descartável: `createClient(URL, PUBLISHABLE, { auth: { persistSession: false, autoRefreshToken: false } })` e `signInWithPassword`.
     - `invalid_credentials`: chama a rpc `registrar_troca_de_senha(alvoId, 'confirmacao_errada')` com o cliente da dona e devolve o erro em `senhaAtual`, "Sua senha atual não confere.".
     - Outro erro: devolve em `geral` "Não foi possível conferir a sua senha agora. Tente de novo em instantes.".
     - Deu certo: `signOut({ scope: "local" })` no descartável. **Nunca** `global`, que derrubaria a própria dona.
  6. `supabaseAdmin().auth.admin.updateUserById(alvoId, { password })`. Se der erro, devolve `geral` com `mensagemDoErroDeSenha(error.code)`.
  7. Rpc `registrar_troca_de_senha(alvoId, 'trocou_senha')` com o cliente da dona, **antes** de encerrar as sessões. Se falhar, vai só para o `console.error`, como o `registrar` do login.
  8. `supabaseAdmin().rpc("encerrar_sessoes", { p_user: alvoId })`.
  9. Se o alvo é a própria dona: `db.auth.signOut({ scope: "local" })` para limpar os cookies e `redirect("/login?senha=trocada")`. Senão: `revalidatePath("/configuracoes")` e devolve `{ erros: {}, trocada: true }`.
- Telas:
  - `/configuracoes`: dona só, senão `notFound()`. `Cabecalho titulo="Configurações" descricao="Logins da equipe. A senha não pode ser vista, só trocada."`. Tabela com Nome, Perfil (Dona/Recepção), E-mail para entrar, Acesso (ativo/desligado) e o link "Trocar senha" para `/configuracoes/<userId>/senha`.
  - `/configuracoes/[id]/senha`: dona só. Se `id` não está na lista, `notFound()`. Título "Trocar senha de <nome>". O formulário fica dentro de `DescartaAoSair`, com três `CampoSenha` (autoComplete `new-password`, `new-password` e `current-password`), os rótulos "Nova senha", "Repita a nova senha" e "Sua senha atual (dona)", e os botões "Trocar senha" e "Cancelar" (volta para `/configuracoes`). Com `trocada`, o formulário some e aparece "Senha trocada. Os aparelhos com este login vão precisar entrar de novo." com o link "Voltar para Configurações".

- [ ] **Passo 1:** `listarLoginsDaEquipe` em `dados.ts`, a página da lista e o item do menu.
- [ ] **Passo 2:** a action `trocarSenha` e a página e o formulário da troca.
- [ ] **Passo 3:** `npm test`, `npx tsc --noEmit` e `npm run lint`. Expected: sem erros.
- [ ] **Passo 4 — navegador:** depende do **usuário logado como dona**, porque eu não digito a senha real dele. Expected:
  - o menu tem "Configurações";
  - a lista mostra os logins com e-mail;
  - trocar senha com a confirmação errada mostra "Sua senha atual não confere." e o Log tem "Errou a própria senha…";
  - senhas diferentes e senha curta mostram as mensagens certas, sem chegar ao Supabase;
  - `/configuracoes/<uuid qualquer>/senha` dá "página não encontrada";
  - 390 px sem rolagem lateral.
  - A troca de verdade (recepção e dona) quem faz é o usuário, e eu confiro o resultado: o Log mostra "Trocou a senha · Recepção"; trocando a dele, cai no login com o aviso.
- [ ] **Passo 5 — commit:** `Configurações: tela da dona com os logins e troca de senha`.

### Tarefa 5: Documentação e versão 0.8.1

**Files:**
- Modify: `web/package.json` (0.8.1)
- Modify: `CHANGELOG.md` (entrada 0.8.1, com "Para atualizar: rodar `supabase/06-configuracoes.sql` **antes** de publicar o código")
- Modify: `web/README.md`:
  - `06-configuracoes.sql` na ordem de instalação;
  - o script novo na tabela de comandos;
  - a seção "Configurações";
  - o comando de tirar acesso continua via SQL.
- Modify: `docs/plano.md` (a 0.8.1 como extra da etapa 8)

- [ ] **Passo 1:** escrever.
- [ ] **Passo 2:** `npm test`, `npx tsc --noEmit`, `npm run lint` e `npm run build` (antes, parar o servidor de desenvolvimento na porta 3010). Expected: tudo verde.
- [ ] **Passo 3 — commit:** `Configurações: documentação e versão 0.8.1`.
