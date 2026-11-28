// Confere, no banco de verdade, as regras do supabase/06-configuracoes.sql:
// lista dos logins só para a dona, registro da troca de senha no log e fim das
// sessões de um login quando a senha dele é trocada.
// Rode dentro da pasta web:  node --env-file=.env.local scripts/verificar-configuracoes.ts
// Cria dois logins temporários (uma dona e uma recepção de teste, com e-mails
// @exemplo.invalid e senhas geradas aqui, que nunca são impressas) e os apaga
// no final. Os registros que eles geram no log ficam, como nos outros scripts.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { gravarTrocaDeSenha } from "../src/lib/log-troca-senha.ts";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

const url = variavel("SUPABASE_URL");
const chavePublica = variavel("SUPABASE_PUBLISHABLE_KEY");
const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, variavel("SUPABASE_SECRET_KEY"), opcoes);

let falhas = 0;
function conferir(descricao: string, certo: boolean, encontrado?: unknown) {
  console.log(`${certo ? "ok     " : "FALHOU "} ${descricao}`);
  if (!certo) {
    falhas++;
    if (encontrado !== undefined) console.log("        encontrado:", JSON.stringify(encontrado));
  }
}

const sufixo = crypto.randomUUID().slice(0, 8);
const novaSenha = () => `${crypto.randomUUID()}-Aa1`;
type Login = { id: string; email: string; senha: string; nome: string };
const criados: Login[] = [];

async function criarLogin(nome: string, perfil: "dona" | "recepcao"): Promise<Login> {
  const email = `teste-config-${perfil}-${sufixo}@exemplo.invalid`;
  const senha = novaSenha();
  const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error) throw new Error(`Não foi possível criar o login de teste: ${error.message}`);
  const login = { id: data.user.id, email, senha, nome };
  criados.push(login);
  const r = await admin.from("equipe").insert({ user_id: login.id, nome, perfil });
  if (r.error) throw new Error(`Não foi possível pôr o login de teste na equipe: ${r.error.message}`);
  return login;
}

async function entrar(email: string, senha: string): Promise<SupabaseClient | null> {
  const cliente = createClient(url, chavePublica, opcoes);
  const { error } = await cliente.auth.signInWithPassword({ email, password: senha });
  return error ? null : cliente;
}

try {
  const dona = await criarLogin("Dona (teste config)", "dona");
  const recepcao = await criarLogin("Recepção (teste config)", "recepcao");
  const comoDona = await entrar(dona.email, dona.senha);
  const comoRecepcao = await entrar(recepcao.email, recepcao.senha);
  if (!comoDona || !comoRecepcao) throw new Error("Os logins de teste não conseguiram entrar.");

  // Lista dos logins.
  let r = await comoRecepcao.rpc("logins_da_equipe");
  conferir("recepção não vê a lista dos logins", !!r.error, r.data);
  r = await comoDona.rpc("logins_da_equipe");
  const lista = (r.data ?? []) as { user_id: string; email: string; nome: string }[];
  conferir(
    "dona vê os logins com o e-mail",
    !r.error && lista.some((l) => l.user_id === recepcao.id && l.email === recepcao.email && l.nome === recepcao.nome),
    r.error ?? lista.length,
  );

  // Quem pode encerrar sessões e registrar a troca.
  r = await comoRecepcao.rpc("encerrar_sessoes", { p_user: dona.id });
  conferir("recepção não encerra sessões de ninguém", !!r.error, r.data);
  r = await comoRecepcao.rpc("registrar_troca_de_senha", { p_alvo: dona.id, p_acao: "trocou_senha" });
  conferir("recepção não registra troca de senha", !!r.error);

  r = await comoDona.rpc("registrar_troca_de_senha", { p_alvo: recepcao.id, p_acao: "trocou_senha" });
  conferir("dona registra a troca de senha da recepção", !r.error, r.error);
  const log = await admin
    .from("logs")
    .select("quem, acao, tabela, registro_id, descricao, alteracoes")
    .eq("acao", "trocou_senha")
    .eq("registro_id", recepcao.id);
  const linha = log.data?.[0];
  conferir(
    "o log mostra quem trocou e de qual login, sem senha",
    !!linha && linha.quem === dona.nome && linha.descricao === recepcao.nome && linha.alteracoes === null &&
      !JSON.stringify(linha).includes(recepcao.senha),
    log.error ?? linha,
  );

  r = await comoDona.rpc("registrar_troca_de_senha", { p_alvo: crypto.randomUUID(), p_acao: "trocou_senha" });
  conferir("registrar_troca_de_senha com alvo fora da equipe é recusado", !!r.error);

  // Troca de senha da recepção: o aparelho em que ela estava logada sai.
  const antes = await comoRecepcao.from("mensalidades").select("id").limit(1);
  conferir("antes da troca, a recepção lê as mensalidades (para o teste valer)", (antes.data?.length ?? 0) > 0, antes.error);

  const senhaAntiga = recepcao.senha;
  recepcao.senha = novaSenha();
  const troca = await admin.auth.admin.updateUserById(recepcao.id, { password: recepcao.senha });
  conferir("a senha da recepção é trocada", !troca.error, troca.error?.message);
  // O Supabase já apaga as sessões ao trocar a senha pela chave secreta;
  // o encerrar_sessoes do sistema é a garantia caso isso mude. Aqui ele só
  // precisa rodar sem erro (normalmente não acha mais nada para apagar).
  const fim = await admin.rpc("encerrar_sessoes", { p_user: recepcao.id });
  conferir("encerrar_sessoes roda depois da troca", !fim.error, fim.error);
  console.log(`        (sessões que ainda restavam e foram apagadas: ${fim.data})`);

  const depois = await comoRecepcao.from("mensalidades").select("id").limit(1);
  conferir("token antigo não lê mensalidades depois da troca", !!depois.error || depois.data.length === 0, depois.data?.length);
  const membro = await comoRecepcao.rpc("membro_da_sessao");
  conferir(
    "token antigo não é mais reconhecido como da equipe",
    !!membro.error || (Array.isArray(membro.data) ? membro.data.length === 0 : membro.data === null),
    membro.error ?? membro.data,
  );
  const renovar = await comoRecepcao.auth.refreshSession();
  conferir("a sessão antiga não se renova", !!renovar.error || !renovar.data.session);

  conferir("entrar com a senha antiga falha", (await entrar(recepcao.email, senhaAntiga)) === null);
  const comNova = await entrar(recepcao.email, recepcao.senha);
  conferir("entrar com a senha nova funciona", comNova !== null);
  if (comNova) {
    const m = await comNova.rpc("membro_da_sessao");
    conferir("e a sessão nova é reconhecida como da equipe", !m.error && JSON.stringify(m.data).includes(recepcao.nome), m.error ?? m.data);

    // encerrar_sessoes sozinho (sem troca de senha) tira um aparelho logado.
    const fimSozinho = await admin.rpc("encerrar_sessoes", { p_user: recepcao.id });
    conferir("encerrar_sessoes apaga a sessão viva da recepção", !fimSozinho.error && Number(fimSozinho.data) >= 1, fimSozinho.error ?? fimSozinho.data);
    const semSessao = await comNova.from("mensalidades").select("id").limit(1);
    conferir("e esse aparelho deixa de ler as mensalidades na hora", !!semSessao.error || semSessao.data.length === 0, semSessao.data?.length);
  }

  // A dona troca a PRÓPRIA senha, na mesma ordem da tela (configuracoes/acoes.ts):
  // troca, grava no log, encerra as sessões. O Supabase já derruba a sessão
  // dela na troca, então o log não pode depender da sessão dela.
  const senhaAntigaDaDona = dona.senha;
  dona.senha = novaSenha();
  const trocaDona = await admin.auth.admin.updateUserById(dona.id, { password: dona.senha });
  conferir("a dona troca a própria senha", !trocaDona.error, trocaDona.error?.message);
  const gravou = await gravarTrocaDeSenha(admin, { donaId: dona.id, donaNome: dona.nome, alvoId: dona.id, alvoNome: dona.nome });
  conferir("o log da troca da própria senha é gravado", gravou, gravou);
  await admin.rpc("encerrar_sessoes", { p_user: dona.id });
  const logDona = await admin.from("logs").select("quem, descricao, alteracoes").eq("acao", "trocou_senha").eq("registro_id", dona.id);
  conferir(
    "o log mostra que a dona trocou a própria senha, sem senha",
    logDona.data?.length === 1 && logDona.data[0].quem === dona.nome && logDona.data[0].descricao === dona.nome &&
      !JSON.stringify(logDona.data).includes(dona.senha),
    logDona.error ?? logDona.data,
  );
  const donaAntiga = await comoDona.from("mensalidades").select("id").limit(1);
  conferir("o aparelho da dona com a senha antiga sai", !!donaAntiga.error || donaAntiga.data.length === 0, donaAntiga.data?.length);
  conferir("a dona não entra com a senha antiga", (await entrar(dona.email, senhaAntigaDaDona)) === null);
  conferir("a dona entra com a senha nova", (await entrar(dona.email, dona.senha)) !== null);
} finally {
  // Limpeza: tira da equipe e apaga os logins (as sessões vão junto).
  for (const login of criados) {
    const r = await admin.from("equipe").delete().eq("user_id", login.id);
    if (r.error) console.log("Não foi possível tirar da equipe:", login.email, r.error.message);
    const d = await admin.auth.admin.deleteUser(login.id);
    if (d.error) console.log("Não foi possível apagar o login de teste:", login.email, d.error.message);
  }
}

console.log(falhas === 0 ? "\n0 falhas" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
