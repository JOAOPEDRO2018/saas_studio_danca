import type { Mensalidade } from "@/lib/dados";

// Regras das mensalidades. Não dependem do banco, só dos dados já lidos.

export type StatusMensalidade = "paga" | "pendente" | "atrasada";

function inicioDoDia(data: Date) {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate());
}

export function statusDa(mensalidade: Mensalidade, hoje: Date): StatusMensalidade {
  if (mensalidade.pagaEm) return "paga";
  return mensalidade.vencimento < inicioDoDia(hoje) ? "atrasada" : "pendente";
}

// Regra do cliente: 1 dia depois do vencimento sem pagamento, o sistema envia
// o boleto pelo WhatsApp. Retorna a data desse envio, ou null se ainda não houve.
export function envioCobranca(mensalidade: Mensalidade, hoje: Date): Date | null {
  if (mensalidade.pagaEm) return null;
  const envio = new Date(mensalidade.vencimento);
  envio.setDate(envio.getDate() + 1);
  return envio <= inicioDoDia(hoje) ? envio : null;
}

// Mês de uma data no formato das referências: "AAAA-MM".
export function referenciaDe(data: Date) {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
}

export type SituacaoAluna = "em-dia" | "atrasada";

// Situação que aparece ao lado do nome da aluna: atrasada se alguma
// mensalidade dela (de qualquer mês) está atrasada; senão, em dia. Mensalidade
// que ainda não venceu não conta, e aluna sem mensalidades está em dia.
export function situacaoDaAluna(mensalidades: Mensalidade[], hoje: Date): SituacaoAluna {
  return mensalidades.some((m) => statusDa(m, hoje) === "atrasada") ? "atrasada" : "em-dia";
}

// Multa única por atraso, combinada com o studio: 2% sobre o valor, sem juros.
const percentualMulta = 2;
export const taxaMulta = percentualMulta / 100;

// Valor a cobrar hoje: com a multa se a mensalidade está atrasada,
// arredondado para centavos.
export function valorComMulta(mensalidade: Mensalidade, hoje: Date): number {
  if (statusDa(mensalidade, hoje) !== "atrasada") return mensalidade.valor;
  return comMulta(mensalidade.valor);
}

// Valor + 2%, calculado em centavos inteiros: com números quebrados,
// 128,75 x 1,02 daria 131,32 em vez de 131,33.
export function comMulta(valor: number): number {
  return Math.round((Math.round(valor * 100) * (100 + percentualMulta)) / 100) / 100;
}

// Como a mensalidade foi paga. "asaas" é o pagamento automático (Etapa 9);
// as outras são baixas manuais, feitas no studio.
export type FormaPagamento = "dinheiro" | "pix" | "cartao" | "asaas";

export const rotuloDaForma: Record<FormaPagamento, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao: "Cartão",
  asaas: "Asaas",
};
