"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizarWhatsapp } from "@/lib/formatar";
import type { EstadoFormulario } from "@/lib/formulario";
import { valoresDo } from "@/lib/formulario";
import { diferencaDeTurmas } from "@/lib/matriculas";
import { supabaseAdmin, supabaseDaEquipe } from "@/lib/supabase";

// Cria a aluna (id null) ou atualiza a aluna com esse id, junto com as turmas
// em que ela está matriculada.
export async function salvarAluna(id: string | null, _estado: EstadoFormulario, formData: FormData): Promise<EstadoFormulario> {
  // Confere o login primeiro: uma Server Action pode ser chamada sem passar pela tela.
  const db = await supabaseDaEquipe();
  const nome = String(formData.get("nome") ?? "").trim();
  const responsavel = String(formData.get("responsavel") ?? "").trim() || null;
  const whatsapp = normalizarWhatsapp(String(formData.get("whatsapp") ?? ""));
  const diaVencimento = Number(formData.get("diaVencimento"));
  const valor = Number(String(formData.get("valorMensalidade") ?? "").replace(",", "."));
  const turmaIds = formData.getAll("turmas").map(String);
  // Aluna nova entra sempre ativa; na edição vale a caixa "Aluna ativa".
  const ativa = id ? formData.get("ativa") === "sim" : true;

  const erros: Record<string, string> = {};
  if (!nome) erros.nome = "Informe o nome da aluna.";
  if (!whatsapp) erros.whatsapp = "Informe um celular com DDD, por exemplo (11) 98452-1100.";
  if (!Number.isInteger(diaVencimento) || diaVencimento < 1 || diaVencimento > 28) {
    erros.diaVencimento = "Escolha um dia entre 1 e 28.";
  }
  if (!(valor > 0)) erros.valorMensalidade = "Informe o valor da mensalidade.";
  if (Object.keys(erros).length > 0) return { erros, valores: valoresDo(formData) };

  const falha = (mensagem: string): EstadoFormulario => ({
    erros: { geral: `Não foi possível salvar: ${mensagem}` },
    valores: valoresDo(formData),
  });

  // Aluna nova ou reativada ganha já a mensalidade do mês (se o vencimento
  // ainda não passou), sem esperar a geração da madrugada.
  let estavaAtiva = false;
  if (id) {
    const atual = await db.from("alunas").select("ativa").eq("id", id).single();
    if (atual.error) return falha(atual.error.message);
    estavaAtiva = atual.data.ativa;
  }

  const aluna = { nome, responsavel, whatsapp, dia_vencimento: diaVencimento, valor_mensalidade: valor, ativa };
  const salva = id
    ? await db.from("alunas").update(aluna).eq("id", id).select("id").single()
    : await db.from("alunas").insert(aluna).select("id").single();
  if (salva.error) return falha(salva.error.message);
  const alunaId = salva.data.id;

  // Acerta as matrículas: retira só as turmas desmarcadas e inclui só as novas.
  const atuais = await db.from("matriculas").select("turma_id").eq("aluna_id", alunaId);
  if (atuais.error) return falha(atuais.error.message);
  const { incluir, retirar } = diferencaDeTurmas(atuais.data.map((m) => m.turma_id), turmaIds);
  if (retirar.length > 0) {
    const removidas = await db.from("matriculas").delete().eq("aluna_id", alunaId).in("turma_id", retirar);
    if (removidas.error) return falha(removidas.error.message);
  }
  if (incluir.length > 0) {
    const novas = await db.from("matriculas").insert(incluir.map((turma_id) => ({ aluna_id: alunaId, turma_id })));
    if (novas.error) return falha(novas.error.message);
  }

  if (ativa && !estavaAtiva) {
    // A geração é uma rotina do sistema: só a chave secreta pode rodá-la
    // (supabase/05-mensalidades.sql). Se falhar, a rotina da madrugada cobre.
    const gerada = await supabaseAdmin().rpc("gerar_mensalidades", { p_aluna: alunaId });
    if (gerada.error) console.error("Falha ao gerar a mensalidade da aluna:", gerada.error.message);
  }

  revalidatePath("/", "layout");
  redirect("/alunas");
}
