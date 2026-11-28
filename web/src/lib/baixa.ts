// Regras da baixa manual (pagamento recebido no studio). Funções puras,
// testadas em baixa.test.ts (npm test). O banco confere tudo de novo
// (supabase/05-mensalidades.sql): aqui é para mostrar a mensagem certa.

export const formasManuais = ["dinheiro", "pix", "cartao"] as const;
export type FormaManual = (typeof formasManuais)[number];

// Mesmo limite do balde "comprovantes" no Storage.
export const tamanhoMaximoFoto = 2 * 1024 * 1024;

export function orientacaoDaForma(forma: FormaManual): string {
  switch (forma) {
    case "pix":
      return "Anexe o print do comprovante do Pix.";
    case "cartao":
      return "Anexe a foto do recibo da maquininha.";
    case "dinheiro":
      return "Anexe a foto do recibo assinado pelo responsável. Sem recibo, fotografe o dinheiro recebido.";
  }
}

export type EntradaBaixa = { forma: string; valor: string; pagoEm: string; temFoto: boolean; tamanhoFoto: number };

// "122,40" ou "122.40" -> 122.4; qualquer outra coisa -> NaN.
function lerValor(texto: string) {
  const limpo = texto.trim().replace(",", ".");
  return /^-?\d+(\.\d{1,2})?$/.test(limpo) ? Number(limpo) : NaN;
}

// "2026-11-20" -> o dia, ou null se não for uma data que existe.
function lerDia(texto: string) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!partes) return null;
  const [ano, mes, dia] = partes.slice(1).map(Number);
  const data = new Date(ano, mes - 1, dia);
  return data.getMonth() === mes - 1 && data.getDate() === dia ? data : null;
}

// hoje: o dia em Brasília (src/lib/hoje.ts), para valer a mesma regra do banco.
export function validarBaixa(e: EntradaBaixa, hoje: Date): { erros: Record<string, string>; valor: number } {
  const erros: Record<string, string> = {};
  if (!(formasManuais as readonly string[]).includes(e.forma)) erros.forma = "Escolha a forma de pagamento.";

  const valor = lerValor(e.valor);
  if (!(valor > 0)) erros.valor = "Informe o valor recebido.";

  const dia = lerDia(e.pagoEm);
  const inicioDeHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  if (!dia) erros.pagoEm = "Informe a data do pagamento.";
  else if (dia > inicioDeHoje) erros.pagoEm = "A data do pagamento não pode ser no futuro.";

  if (!e.temFoto || e.tamanhoFoto === 0) erros.foto = "Anexe a foto do comprovante.";
  else if (e.tamanhoFoto > tamanhoMaximoFoto) erros.foto = "A foto ficou grande demais. Tire outra ou envie um print.";

  return { erros, valor };
}
