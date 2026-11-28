"use server";

import { revalidatePath } from "next/cache";
import { configAsaas } from "@/lib/asaas";
import { gerarCobrancas, type ResultadoGeracao } from "@/lib/gerar-cobrancas";
import { hoje } from "@/lib/hoje";
import { supabaseAdmin, supabaseDaEquipe } from "@/lib/supabase";

const formatoId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Confere o login (uma Server Action pode ser chamada sem passar pela tela) e
// gera com a chave secreta: a mesma função roda depois sem pessoa logada, na
// rotina diária da Etapa 10. "Quem pediu" fica gravado na cobrança.
async function gerar(mensalidadeIds?: string[]): Promise<ResultadoGeracao> {
  const db = await supabaseDaEquipe();
  const { data } = await db.auth.getClaims();
  const resultado = await gerarCobrancas(supabaseAdmin(), configAsaas(), {
    mensalidadeIds,
    pedidaPor: (data?.claims.sub as string | undefined) ?? null,
    hoje: await hoje(),
  });
  revalidatePath("/", "layout");
  return resultado;
}

const mensagemDeErro = (erro: unknown) => (erro instanceof Error ? erro.message : "erro inesperado");

// Botão "Gerar cobrança" de uma mensalidade atrasada (sem o limite de 30 dias).
export async function gerarCobranca(mensalidadeId: string): Promise<{ erro?: string }> {
  if (!formatoId.test(mensalidadeId)) return { erro: "Mensalidade não encontrada." };
  try {
    const r = await gerar([mensalidadeId]);
    if (r.geradas === 1) return {};
    if (r.falhas.length > 0) return { erro: `Não foi possível gerar a cobrança: ${r.falhas[0].erro}` };
    if (r.semDados.length > 0) return { erro: `${r.semDados[0].falta}: a cobrança não pode ser gerada.` };
    return { erro: "Esta mensalidade já tem cobrança ou não está atrasada." };
  } catch (erro) {
    console.error("Falha ao gerar a cobrança:", mensagemDeErro(erro));
    return { erro: `Não foi possível gerar a cobrança: ${mensagemDeErro(erro)}` };
  }
}

// Botão "Gerar cobranças atrasadas": as que venceram nos últimos 30 dias.
export async function gerarCobrancasAtrasadas(): Promise<{ mensagem: string }> {
  try {
    const r = await gerar();
    if (r.geradas === 0 && r.semDados.length === 0 && r.falhas.length === 0) {
      return { mensagem: "Nenhuma mensalidade atrasada dos últimos 30 dias sem cobrança." };
    }
    let mensagem = `${r.geradas} cobrança(s) gerada(s).`;
    if (r.semDados.length > 0) mensagem += ` ${r.semDados.length} sem os dados de quem paga.`;
    if (r.falhas.length > 0) mensagem += ` ${r.falhas.length} com erro no Asaas, tente de novo.`;
    return { mensagem };
  } catch (erro) {
    console.error("Falha ao gerar as cobranças atrasadas:", mensagemDeErro(erro));
    return { mensagem: `Não foi possível gerar as cobranças: ${mensagemDeErro(erro)}` };
  }
}
