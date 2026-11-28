// Conferência das baixas manuais pela dona. Funções puras, testadas em
// conferencia.test.ts (npm test).
import type { FormaManual } from "./baixa.ts";
import { comMulta } from "./mensalidades.ts";

export type PagamentoAConferir = {
  id: string;
  mensalidadeId: string;
  alunaNome: string;
  referencia: string; // "AAAA-MM"
  forma: FormaManual;
  valorRecebido: number;
  pagoEm: Date;
  registradoPor: string; // nome de quem deu a baixa
  registradoEm: Date;
  comprovante: string; // caminho da foto no balde "comprovantes"
  valorMensalidade: number; // valor da mensalidade (sem multa)
  vencimento: Date;
};

export type TotalConferencia = { pessoa: string; forma: FormaManual; quantidade: number; total: number };

// Quanto cada pessoa registrou em cada forma: é o que ela deve ter entregue
// (dinheiro) ou o que deve aparecer no extrato (Pix e cartão). Ordenado por
// pessoa e depois por forma. A soma é feita em centavos para não acumular
// erro de arredondamento (0,1 + 0,2).
export function totaisPorPessoaEForma(lista: PagamentoAConferir[]): TotalConferencia[] {
  const grupos = new Map<string, { pessoa: string; forma: FormaManual; quantidade: number; centavos: number }>();
  for (const p of lista) {
    const chave = `${p.registradoPor}\u0000${p.forma}`;
    const grupo = grupos.get(chave) ?? { pessoa: p.registradoPor, forma: p.forma, quantidade: 0, centavos: 0 };
    grupo.quantidade += 1;
    grupo.centavos += Math.round(p.valorRecebido * 100);
    grupos.set(chave, grupo);
  }
  return [...grupos.values()]
    .sort((a, b) => a.pessoa.localeCompare(b.pessoa, "pt-BR") || a.forma.localeCompare(b.forma))
    .map(({ pessoa, forma, quantidade, centavos }) => ({ pessoa, forma, quantidade, total: centavos / 100 }));
}

export type AnaliseBaixa = {
  devido: number; // valor da mensalidade, com a multa se foi paga depois do vencimento
  diferenca: number; // recebido - devido (negativo: registrou menos do que devia)
  multaNaoCobrada: boolean; // paga com atraso pelo valor sem a multa (pode ser perdão)
  diasAteRegistro: number; // dias entre a data declarada do pagamento e o dia em que a baixa foi feita
};

// O que a dona precisa ver para desconfiar de uma baixa: valor menor que o
// devido e pagamento declarado muitos dias antes de ser registrado (o que
// também esconderia a multa). Datas à meia-noite, no horário de Brasília.
export function analisarBaixa(b: {
  valorRecebido: number;
  pagoEm: Date;
  diaDoRegistro: Date;
  valorMensalidade: number;
  vencimento: Date;
}): AnaliseBaixa {
  const atrasada = b.pagoEm > b.vencimento;
  const devido = atrasada ? comMulta(b.valorMensalidade) : b.valorMensalidade;
  const diferenca = (Math.round(b.valorRecebido * 100) - Math.round(devido * 100)) / 100;
  const diasAteRegistro = Math.round((b.diaDoRegistro.getTime() - b.pagoEm.getTime()) / 86_400_000);
  return { devido, diferenca, multaNaoCobrada: atrasada && b.valorRecebido === b.valorMensalidade, diasAteRegistro };
}
