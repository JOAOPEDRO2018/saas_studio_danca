import { revalidatePath } from "next/cache";
import { configAsaas } from "@/lib/asaas";
import { lerAviso, tokenConfere } from "@/lib/aviso-asaas";
import { cancelarCobrancaAberta } from "@/lib/gerar-cobrancas";
import { supabaseAdmin } from "@/lib/supabase";

// Aviso de pagamento (webhook) do Asaas: quando uma cobrança é paga, o Asaas
// chama este endereço e a mensalidade recebe a baixa sozinha.
// - Só vale o aviso com a senha certa no cabeçalho asaas-access-token (a
//   mesma de ASAAS_WEBHOOK_TOKEN e do cadastro do webhook no painel do Asaas).
//   Sem ela, 401: ninguém "paga" uma mensalidade por aqui.
// - Todo aviso aceito responde 200, mesmo os ignorados: para o Asaas qualquer
//   outro código é falha, e depois de 15 seguidas ele pausa a fila de avisos.
// - Erro do banco responde 500, para o Asaas mandar de novo mais tarde.
// O corpo do aviso traz dados de quem pagou: nunca vai para o log.
// O proxy.ts não passa por aqui (não há login): ver o matcher dele.
export async function POST(request: Request): Promise<Response> {
  if (!tokenConfere(request.headers.get("asaas-access-token"), process.env.ASAAS_WEBHOOK_TOKEN ?? "")) {
    return new Response(null, { status: 401 });
  }

  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return Response.json({ recebido: true });
  }

  const aviso = lerAviso(corpo, configAsaas().sandbox);
  if (!aviso) return Response.json({ recebido: true });

  const admin = supabaseAdmin();
  const { data: resultado, error } = await admin.rpc("registrar_pagamento_asaas", {
    p_asaas_id: aviso.asaasId,
    p_valor: aviso.valor,
    p_pago_em: aviso.pagoEm,
  });
  if (error) {
    console.error("Aviso do Asaas não gravado:", error.code);
    return new Response(null, { status: 500 });
  }

  // Pagou uma cobrança antiga (cancelada) e a mensalidade ganhou a baixa: se
  // ela tinha uma cobrança nova aberta, essa é cancelada, para não ser paga
  // de novo.
  if (resultado === "baixa") {
    const { data: cobranca } = await admin.from("cobrancas").select("mensalidade_id").eq("asaas_id", aviso.asaasId).single();
    if (cobranca) await cancelarCobrancaAberta(admin, cobranca.mensalidade_id).catch(() => {});
  }

  revalidatePath("/", "layout");
  return Response.json({ recebido: true, resultado });
}
