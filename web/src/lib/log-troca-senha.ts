// Grava no log que a dona trocou a senha de um login (nunca a senha).
// Usa a chave secreta, e não a sessão da dona: ao trocar a senha, o próprio
// Supabase encerra as sessões daquele login. Quando a dona troca a própria
// senha, a sessão dela já não vale no momento de gravar.
// Usado por (painel)/configuracoes/acoes.ts e por scripts/verificar-configuracoes.ts.
import type { SupabaseClient } from "@supabase/supabase-js";

export type TrocaDeSenha = { donaId: string; donaNome: string; alvoId: string; alvoNome: string };

// true se gravou. Se falhar, só avisa no terminal do servidor: a senha já foi
// trocada e isso não se desfaz por causa do log.
export async function gravarTrocaDeSenha(admin: SupabaseClient, t: TrocaDeSenha): Promise<boolean> {
  const { error } = await admin.from("logs").insert({
    user_id: t.donaId,
    quem: t.donaNome,
    acao: "trocou_senha",
    tabela: "equipe",
    registro_id: t.alvoId,
    descricao: t.alvoNome,
  });
  if (error) console.error("Não foi possível gravar a troca de senha no log:", error.message);
  return !error;
}
