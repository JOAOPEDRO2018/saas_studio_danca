"use server";

import { revalidatePath } from "next/cache";
import type { EstadoFormulario } from "@/lib/formulario";
import { membroAtual, supabaseDaEquipe } from "@/lib/supabase";

// Só a dona confere ou desfaz. O banco também recusa (supabase/05-mensalidades.sql),
// mas aqui a recusa vem com uma mensagem clara.
async function bancoDaDona() {
  const db = await supabaseDaEquipe(); // confere o login primeiro
  if ((await membroAtual()).perfil !== "dona") throw new Error("Só a dona confere as baixas.");
  return db;
}

// Quem conferiu e quando, o banco preenche sozinho com a pessoa logada.
export async function conferirPagamento(id: string): Promise<void> {
  const db = await bancoDaDona();
  const { error } = await db.from("pagamentos").update({ conferido_em: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Não foi possível conferir: ${error.message}`);
  revalidatePath("/", "layout");
}

export async function desfazerPagamento(id: string, _estado: EstadoFormulario, formData: FormData): Promise<EstadoFormulario> {
  const db = await bancoDaDona();
  const motivo = String(formData.get("motivo") ?? "").trim();
  if (!motivo) return { erros: { motivo: "Explique por que a baixa está sendo desfeita." } };
  const { error } = await db
    .from("pagamentos")
    .update({ desfeito_em: new Date().toISOString(), motivo_desfeito: motivo })
    .eq("id", id);
  if (error) return { erros: { geral: `Não foi possível desfazer: ${error.message}` }, valores: { motivo: [motivo] } };
  revalidatePath("/", "layout");
  return { erros: {} };
}
