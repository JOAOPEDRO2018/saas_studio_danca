import { dataIso, ehMenor } from "./cadastro.ts";
import { comMulta } from "./mensalidades.ts";

// Regras da cobrança no Asaas. Não dependem do banco nem do Asaas.

// O que o cadastro da aluna tem sobre quem paga.
export type DadosPagador = {
  nome: string;
  cpf: string | null;
  whatsapp: string;
  email: string | null;
  dataNascimento: Date | null;
  responsavel: string | null;
  responsavelCpf: string | null;
  responsavelTelefone: string | null;
};

// O "cliente" no Asaas. O telefone vai sem o 55 (DDD + número), como o Asaas pede.
export type Pagador = { nome: string; cpf: string; telefone: string; email: string | null };

const semCodigoDoPais = (numero: string) => (numero.startsWith("55") ? numero.slice(2) : numero);

// Menor de 18 anos: paga o responsável. Maior: a própria aluna. Sem data de
// nascimento não dá para saber. `falta` diz o que precisa ser completado.
export function quemPaga(a: DadosPagador, hoje: Date): { pagador: Pagador } | { falta: string } {
  if (!a.dataNascimento) return { falta: "Falta a data de nascimento" };
  if (ehMenor(a.dataNascimento, hoje)) {
    if (!a.responsavel) return { falta: "Falta o nome do responsável" };
    if (!a.responsavelTelefone) return { falta: "Falta o celular do responsável" };
    if (!a.responsavelCpf) return { falta: "Falta o CPF de quem paga" };
    return {
      pagador: {
        nome: a.responsavel,
        cpf: a.responsavelCpf,
        telefone: semCodigoDoPais(a.responsavelTelefone),
        email: null,
      },
    };
  }
  if (!a.cpf) return { falta: "Falta o CPF de quem paga" };
  return { pagador: { nome: a.nome, cpf: a.cpf, telefone: semCodigoDoPais(a.whatsapp), email: a.email } };
}

// A cobrança só nasce depois do vencimento: já leva a multa de 2%.
export function valorDaCobranca(valor: number): number {
  return comMulta(valor);
}

// Prazo para pagar a cobrança: 3 dias a partir de hoje.
export const diasParaPagar = 3;

export function vencimentoDaCobranca(hoje: Date): string {
  return dataIso(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + diasParaPagar));
}

// O lote ("Gerar cobranças atrasadas" e a rotina diária) só pega o que venceu
// nos últimos 30 dias. Dívida mais antiga é decidida caso a caso, pelo botão
// de cada mensalidade.
export const limiteDoLoteEmDias = 30;

export function entraNoLote(m: { vencimento: Date; pagaEm: Date | null }, hoje: Date): boolean {
  if (m.pagaEm) return false;
  const inicioDeHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const limite = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - limiteDoLoteEmDias);
  return m.vencimento < inicioDeHoje && m.vencimento >= limite;
}
