import { createHash, timingSafeEqual } from "node:crypto";

// Regras do aviso de pagamento (webhook) do Asaas. Não dependem do banco.

// A senha do aviso confere? A comparação leva sempre o mesmo tempo (sobre o
// sha256 das duas, que têm o mesmo tamanho): quem tenta adivinhar não aprende
// nada medindo quanto a resposta demora. Sem senha configurada, nada confere.
export function tokenConfere(recebido: string | null, esperado: string): boolean {
  if (!esperado || recebido === null) return false;
  const resumo = (texto: string) => createHash("sha256").update(texto).digest();
  return timingSafeEqual(resumo(recebido), resumo(esperado));
}

export type AvisoPagamento = { asaasId: string; valor: number; pagoEm: string };

// Lê do corpo do aviso o que interessa para dar baixa. Só "pagamento recebido"
// conta. Recebido em dinheiro (marcado à mão no painel do Asaas) não dá baixa:
// o que é recebido no studio tem a baixa manual com foto. No sandbox ele é
// aceito, porque é o único jeito de simular um pagamento lá. Qualquer formato
// inesperado vira null, sem lançar erro.
export function lerAviso(corpo: unknown, sandbox: boolean): AvisoPagamento | null {
  if (typeof corpo !== "object" || corpo === null) return null;
  const { event, payment } = corpo as { event?: unknown; payment?: unknown };
  if (event !== "PAYMENT_RECEIVED" || typeof payment !== "object" || payment === null) return null;
  const p = payment as Record<string, unknown>;
  if (typeof p.id !== "string" || !p.id) return null;
  if (typeof p.value !== "number" || !(p.value > 0)) return null;
  if (p.billingType === "RECEIVED_IN_CASH" && !sandbox) return null;
  const pagoEm = p.paymentDate ?? p.clientPaymentDate;
  if (typeof pagoEm !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(pagoEm)) return null;
  return { asaasId: p.id, valor: p.value, pagoEm };
}

// O aviso só precisa saber se está no sandbox (para aceitar o "recebido em
// dinheiro" de teste). Lê só o endereço: com a chave da API errada ou
// faltando, os avisos continuam sendo gravados, em vez de responder 500 até o
// Asaas pausar a fila.
export function avisoNoSandbox(env: Record<string, string | undefined> = process.env): boolean {
  return (env.ASAAS_URL ?? "").includes("sandbox");
}
