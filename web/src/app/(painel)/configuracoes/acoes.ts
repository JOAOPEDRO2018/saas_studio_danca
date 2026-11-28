"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { mensagemDoErroDeSenha, validarTrocaDeSenha, type ErrosTrocaSenha } from "@/lib/senha";
import { membroAtual, supabaseAdmin, supabaseDaEquipe, supabaseDescartavel } from "@/lib/supabase";

// Nunca carrega senha: o formulário volta vazio a cada envio.
export type EstadoTrocaSenha = { erros: ErrosTrocaSenha & { geral?: string }; trocada?: boolean };

type Cliente = Awaited<ReturnType<typeof supabaseDaEquipe>>;

// Grava no log. Se falhar, só avisa no terminal do servidor: um problema no
// log não desfaz uma troca de senha que já aconteceu.
async function registrar(db: Cliente, alvoId: string, acao: "trocou_senha" | "confirmacao_errada") {
  const { error } = await db.rpc("registrar_troca_de_senha", { p_alvo: alvoId, p_acao: acao });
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
  if (logins.error || !(logins.data as { user_id: string }[]).some((l) => l.user_id === alvoId)) {
    return { erros: { geral: "Login não encontrado." } };
  }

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
      await registrar(db, alvoId, "confirmacao_errada");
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

  // Log antes de encerrar as sessões: se a senha trocada é a da dona, depois
  // disso o banco já não a reconhece.
  await registrar(db, alvoId, "trocou_senha");
  const fim = await admin.rpc("encerrar_sessoes", { p_user: alvoId });
  if (fim.error) console.error("Não foi possível encerrar as sessões:", fim.error.message);

  if (alvoId === donaId) {
    await db.auth.signOut({ scope: "local" }); // limpa os cookies deste navegador
    redirect("/login?senha=trocada");
  }
  revalidatePath("/configuracoes");
  return { erros: {}, trocada: true };
}
