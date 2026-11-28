"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { gravarTrocaDeSenha } from "@/lib/log-troca-senha";
import { mensagemDoErroDeSenha, validarTrocaDeSenha, type ErrosTrocaSenha } from "@/lib/senha";
import { membroAtual, supabaseAdmin, supabaseDaEquipe, supabaseDescartavel } from "@/lib/supabase";

// Nunca carrega senha: o formulário volta vazio a cada envio.
export type EstadoTrocaSenha = { erros: ErrosTrocaSenha & { geral?: string }; trocada?: boolean };

type Cliente = Awaited<ReturnType<typeof supabaseDaEquipe>>;

// A dona errou a própria senha ao confirmar: grava no log com a sessão dela,
// que ainda vale (nada foi trocado). Se falhar, só avisa no terminal.
async function registrarConfirmacaoErrada(db: Cliente, alvoId: string) {
  const { error } = await db.rpc("registrar_troca_de_senha", { p_alvo: alvoId, p_acao: "confirmacao_errada" });
  if (error) console.error("Não foi possível gravar a troca de senha no log:", error.message);
}

// A dona troca a senha de um login da equipe (o dela ou o da recepção),
// confirmando com a própria senha. Regras do banco: supabase/06-configuracoes.sql.
export async function trocarSenha(alvoId: string, _estado: EstadoTrocaSenha, formData: FormData): Promise<EstadoTrocaSenha> {
  const db = await supabaseDaEquipe(); // confere o login primeiro
  if ((await membroAtual()).perfil !== "dona") throw new Error("Só a dona troca senhas.");

  const entrada = {
    novaSenha: String(formData.get("novaSenha") ?? ""),
    repetir: String(formData.get("repetir") ?? ""),
    senhaAtual: String(formData.get("senhaAtual") ?? ""),
  };
  const erros = validarTrocaDeSenha(entrada);
  if (Object.keys(erros).length > 0) return { erros };

  // Só logins da equipe (um id forjado no formulário não passa daqui).
  const logins = await db.rpc("logins_da_equipe");
  const alvo = logins.error ? undefined : (logins.data as { user_id: string; nome: string }[]).find((l) => l.user_id === alvoId);
  if (!alvo) return { erros: { geral: "Login não encontrado." } };

  // Confere a senha da dona com um login descartável, que não mexe na sessão
  // aberta no navegador.
  const { data: cracha } = await db.auth.getClaims();
  const emailDaDona = cracha?.claims.email;
  const donaId = cracha?.claims.sub;
  if (!emailDaDona || !donaId) return { erros: { geral: "Não foi possível conferir a sua senha agora. Tente de novo em instantes." } };
  const descartavel = supabaseDescartavel();
  const conferencia = await descartavel.auth.signInWithPassword({ email: emailDaDona, password: entrada.senhaAtual });
  if (conferencia.error) {
    if (conferencia.error.code === "invalid_credentials") {
      await registrarConfirmacaoErrada(db, alvoId);
      return { erros: { senhaAtual: "Sua senha atual não confere." } };
    }
    console.error("Falha ao conferir a senha da dona:", conferencia.error.code ?? conferencia.error.message);
    return { erros: { geral: "Não foi possível conferir a sua senha agora. Tente de novo em instantes." } };
  }
  // "local": encerra só esta sessão descartável. "global" derrubaria a dona.
  await descartavel.auth.signOut({ scope: "local" });

  const admin = supabaseAdmin();
  const troca = await admin.auth.admin.updateUserById(alvoId, { password: entrada.novaSenha });
  if (troca.error) {
    console.error("Falha ao trocar a senha:", troca.error.code ?? troca.error.message);
    return { erros: { geral: mensagemDoErroDeSenha(troca.error.code) } };
  }

  // Gravado com a chave secreta: a troca acima já encerrou as sessões do login
  // trocado, e, se ele é o da própria dona, a sessão dela já não vale aqui.
  await gravarTrocaDeSenha(admin, { donaId, donaNome: (await membroAtual()).nome, alvoId, alvoNome: alvo.nome });
  const fim = await admin.rpc("encerrar_sessoes", { p_user: alvoId });
  if (fim.error) console.error("Não foi possível encerrar as sessões:", fim.error.message);

  if (alvoId === donaId) {
    await db.auth.signOut({ scope: "local" }); // limpa os cookies deste navegador
    redirect("/login?senha=trocada");
  }
  revalidatePath("/configuracoes");
  return { erros: {}, trocada: true };
}
