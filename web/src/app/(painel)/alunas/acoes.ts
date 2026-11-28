"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { validarCadastroAluna } from "@/lib/cadastro";
import type { EstadoFormulario } from "@/lib/formulario";
import { valoresDo } from "@/lib/formulario";
import { hoje } from "@/lib/hoje";
import { diferencaDeTurmas } from "@/lib/matriculas";
import { supabaseAdmin, supabaseDaEquipe } from "@/lib/supabase";

// Cria a aluna (id null) ou atualiza a aluna com esse id, junto com as turmas
// em que ela está matriculada.
export async function salvarAluna(id: string | null, _estado: EstadoFormulario, formData: FormData): Promise<EstadoFormulario> {
  // Confere o login primeiro: uma Server Action pode ser chamada sem passar pela tela.
  const db = await supabaseDaEquipe();
  // A ficha (dados pessoais, endereço, responsável, saúde): regras em
  // lib/cadastro.ts. Cadastro novo exige os dados de quem paga; a edição de
  // uma aluna antiga salva mesmo sem eles.
  const campos = Object.fromEntries([...new Set(formData.keys())].map((chave) => [chave, String(formData.get(chave) ?? "")]));
  const { erros, aluna: ficha } = validarCadastroAluna(campos, await hoje(), id === null);
  const diaVencimento = Number(formData.get("diaVencimento"));
  const valor = Number(String(formData.get("valorMensalidade") ?? "").replace(",", "."));
  const turmaIds = formData.getAll("turmas").map(String);
  // Aluna nova entra sempre ativa; na edição vale a caixa "Aluna ativa".
  const ativa = id ? formData.get("ativa") === "sim" : true;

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

  const aluna = { ...ficha, dia_vencimento: diaVencimento, valor_mensalidade: valor, ativa };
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
