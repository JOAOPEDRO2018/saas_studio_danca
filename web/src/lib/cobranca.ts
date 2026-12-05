import { dataIso, ehMenor } from "./cadastro.ts";
import { diaEmBrasilia } from "./fuso.ts";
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

// Celular só com os dígitos e sem o 55 do Brasil (DDD + número), para comparar
// o celular de teste com o do cadastro, qualquer que seja o jeito de digitar.
export function normalizarCelular(texto: string): string {
  const digitos = texto.replace(/\D/g, "");
  return digitos.startsWith("55") && digitos.length >= 12 ? digitos.slice(2) : digitos;
}

// Modo de teste (ASAAS_WHATSAPP_TESTE preenchida): só quem paga com o celular
// de teste recebe cobrança. Sem ele, todos.
export function podeCobrar(cfg: { celularTeste: string | null }, telefone: string): boolean {
  return cfg.celularTeste === null || normalizarCelular(telefone) === cfg.celularTeste;
}

// As notificações do Asaas (WhatsApp) ficam ligadas para quem paga só no modo
// de teste, para o celular de teste, ou numa conta real liberada para todos
// (Etapa 12). No sandbox sem teste, desligadas, como na Etapa 9.
export function notificacoesLigadas(
  cfg: { celularTeste: string | null; sandbox: boolean; liberado: boolean },
  telefone: string,
): boolean {
  if (cfg.celularTeste !== null) return normalizarCelular(telefone) === cfg.celularTeste;
  return !cfg.sandbox && cfg.liberado;
}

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

export type SituacaoCobranca = "aberta" | "paga" | "cancelamento_pendente" | "cancelada";
export type CobrancaDaTela = { situacao: SituacaoCobranca; link: string; vencimento: Date; criadaEm: Date };

// A cobrança que a tela Mensalidades mostra: a mais recente que não foi
// cancelada. `criadaEm` vira o dia em Brasília (à meia-noite, como as datas
// do banco): o servidor da AWS roda em UTC e, depois das 21h, mostraria o
// dia seguinte.
export function cobrancaDaTela(
  linhas: { situacao: string; link: string; vencimento: string; criada_em: string }[],
): CobrancaDaTela | null {
  const c = linhas.filter((l) => l.situacao !== "cancelada").sort((a, b) => b.criada_em.localeCompare(a.criada_em))[0];
  if (!c) return null;
  const [ano, mes, dia] = c.vencimento.split("-").map(Number);
  return {
    situacao: c.situacao as SituacaoCobranca,
    link: c.link,
    vencimento: new Date(ano, mes - 1, dia),
    criadaEm: diaEmBrasilia(new Date(c.criada_em)),
  };
}

// Totais de um lote ("Gerar cobranças atrasadas"), somados entre as partes.
export type TotaisDoLote = { geradas: number; semDados: number; falhas: number; foraDoTeste: number };

export function mensagemDoLote(t: TotaisDoLote): string {
  if (t.geradas === 0 && t.semDados === 0 && t.falhas === 0 && t.foraDoTeste === 0) {
    return "Nenhuma mensalidade atrasada dos últimos 30 dias sem cobrança.";
  }
  let mensagem = `${t.geradas} cobrança(s) gerada(s).`;
  if (t.semDados > 0) mensagem += ` ${t.semDados} sem os dados de quem paga.`;
  if (t.falhas > 0) mensagem += ` ${t.falhas} com erro no Asaas, tente de novo.`;
  if (t.foraDoTeste > 0) mensagem += ` ${t.foraDoTeste} fora do modo de teste.`;
  return mensagem;
}
