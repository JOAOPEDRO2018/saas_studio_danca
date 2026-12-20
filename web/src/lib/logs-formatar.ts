// Transforma os registros da tabela logs (supabase/04-logs.sql) nos textos da
// aba "Logs". Funções puras, testadas em logs-formatar.test.ts (npm test).
import { formatarCep, formatarCpf, formatarMoeda, formatarWhatsapp, nomesDias } from "./formatar.ts";
import { fusoDoStudio } from "./fuso.ts";
import { rotuloDaForma, type FormaPagamento } from "./mensalidades.ts";

export type AcaoLog =
  | "criou" | "alterou" | "removeu" | "entrou" | "saiu" | "senha_errada" | "sem_acesso"
  | "trocou_senha" | "confirmacao_errada" // troca de senha pela dona (supabase/06-configuracoes.sql)
  | "pagamento_em_dobro"; // o Asaas recebeu de uma mensalidade que já estava paga (supabase/07-asaas.sql)

export type Alteracoes = Record<string, { antes: unknown; depois: unknown }>;

export type RegistroLog = {
  id: number;
  criadoEm: Date;
  quem: string;
  acao: AcaoLog;
  tabela: string | null;
  descricao: string | null;
  alteracoes: Alteracoes | null;
};

// Sempre no horário de Brasília, mesmo com o servidor em outro fuso (na AWS é UTC).
const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: fusoDoStudio, day: "2-digit", month: "2-digit", year: "numeric" });
const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: fusoDoStudio, hour: "2-digit", minute: "2-digit" });
const lista = new Intl.ListFormat("pt-BR", { type: "conjunction" });

// 2026-11-08T17:05:00Z -> "08/11/2026 14:05"
export function formatarDataHora(data: Date) {
  return `${dia.format(data)} ${hora.format(data)}`;
}

const nomesTabelas: Record<string, string> = {
  turmas: "a turma",
  alunas: "a aluna",
  mensalidades: "a mensalidade",
  pagamentos: "o pagamento",
  cobrancas: "a cobrança",
};

export function descreverAcao(registro: RegistroLog) {
  const { acao, tabela } = registro;
  if (tabela === "matriculas") return acao === "removeu" ? "Cancelou a matrícula" : "Fez a matrícula";
  switch (acao) {
    case "criou":
      return `Criou ${nomesTabelas[tabela ?? ""] ?? tabela}`;
    case "alterou":
      return `Alterou ${nomesTabelas[tabela ?? ""] ?? tabela}`;
    case "removeu":
      return `Removeu ${nomesTabelas[tabela ?? ""] ?? tabela}`;
    case "entrou":
      return "Entrou no sistema";
    case "saiu":
      return "Saiu do sistema";
    case "senha_errada":
      return "Tentou entrar com senha errada";
    case "sem_acesso":
      return "Tentou entrar sem acesso liberado";
    case "trocou_senha":
      return "Trocou a senha";
    case "confirmacao_errada":
      return "Errou a própria senha ao trocar uma senha";
    case "pagamento_em_dobro":
      return "Pagamento em dobro pelo Asaas: devolver pelo painel do Asaas";
  }
}

// "2026-10-05" -> "05/10/2026" (sem passar por Date, para não mudar de dia com o fuso)
function formatarDia(texto: string) {
  const [ano, mes, diaDoMes] = texto.split("-");
  return `${diaDoMes}/${mes}/${ano}`;
}

// Nome de cada campo na tela e como mostrar o valor dele.
const campos: Record<string, { rotulo: string; formato?: (valor: unknown) => string }> = {
  nome: { rotulo: "Nome" },
  data_nascimento: { rotulo: "Nascimento", formato: (v) => formatarDia(String(v)) },
  cpf: { rotulo: "CPF", formato: (v) => formatarCpf(String(v)) },
  email: { rotulo: "E-mail" },
  endereco: { rotulo: "Endereço" },
  bairro: { rotulo: "Bairro" },
  cidade: { rotulo: "Cidade" },
  uf: { rotulo: "UF" },
  cep: { rotulo: "CEP", formato: (v) => formatarCep(String(v)) },
  responsavel: { rotulo: "Responsável" },
  responsavel_cpf: { rotulo: "CPF do responsável", formato: (v) => formatarCpf(String(v)) },
  responsavel_telefone: { rotulo: "Celular do responsável", formato: (v) => formatarWhatsapp(String(v)) },
  restricao_medica: { rotulo: "Restrição médica" },
  professora: { rotulo: "Professora" },
  whatsapp: { rotulo: "WhatsApp", formato: (v) => formatarWhatsapp(String(v)) },
  dia_vencimento: { rotulo: "Dia do vencimento", formato: (v) => `dia ${v}` },
  valor_mensalidade: { rotulo: "Valor", formato: (v) => formatarMoeda(Number(v)) },
  valor: { rotulo: "Valor", formato: (v) => formatarMoeda(Number(v)) },
  ativa: { rotulo: "Situação", formato: (v) => (v ? "ativa" : "inativa") },
  cobrar_desde: { rotulo: "Cobrar desde", formato: (v) => formatarDia(String(v)) },
  dias: { rotulo: "Dias", formato: (v) => lista.format((v as number[]).map((d) => nomesDias[d])) },
  horario: { rotulo: "Horário", formato: (v) => String(v).slice(0, 5) },
  capacidade: { rotulo: "Capacidade" },
  referencia: { rotulo: "Mês" },
  vencimento: { rotulo: "Vencimento", formato: (v) => formatarDia(String(v)) },
  paga_em: { rotulo: "Pagamento", formato: (v) => formatarDia(String(v)) },
  forma: { rotulo: "Forma", formato: (v) => rotuloDaForma[v as FormaPagamento] ?? String(v) },
  valor_recebido: { rotulo: "Valor recebido", formato: (v) => formatarMoeda(Number(v)) },
  pago_em: { rotulo: "Pagamento", formato: (v) => formatarDia(String(v)) },
  comprovante: { rotulo: "Comprovante", formato: () => "foto anexada" },
  conferido_em: { rotulo: "Conferido em", formato: (v) => formatarDataHora(new Date(String(v))) },
  desfeito_em: { rotulo: "Desfeito em", formato: (v) => formatarDataHora(new Date(String(v))) },
  motivo_desfeito: { rotulo: "Motivo" },
  situacao: { rotulo: "Situação da cobrança", formato: (v) => String(v).replace("_", " ") },
  pedida_por: { rotulo: "Pedida por" },
};

// Ids de quem registrou, conferiu ou desfez (o log já mostra quem fez a ação)
// e os dados técnicos da cobrança do Asaas.
const camposOcultos = new Set(["registrado_por", "conferido_por", "desfeito_por", "registrado_em", "asaas_id", "link"]);

// `nomes`: id → nome da pessoa da equipe. A cobrança é gravada pelo "Sistema"
// (chave secreta), e "Pedida por" mostra quem clicou no botão.
function formatarValor(campo: string, valor: unknown, nomes: Record<string, string>) {
  if (campo === "pedida_por") return valor ? (nomes[String(valor)] ?? "pessoa da equipe") : "rotina automática";
  if (valor === null || valor === undefined) return campo === "paga_em" ? "não pago" : "—";
  const formato = campos[campo]?.formato;
  return formato ? formato(valor) : String(valor);
}

// O banco guarda os campos em outra ordem; na tela seguem a ordem de `campos`,
// e um campo que não está na lista vai para o fim.
const ordem = Object.keys(campos);
const posicao = (campo: string) => (ordem.includes(campo) ? ordem.indexOf(campo) : ordem.length);

// Campos que o log grava sem o valor desde a Etapa 10b: cada lado não nulo
// chega como "oculto" (mesma lista do supabase/09-logs-e-backup.sql).
const camposSensiveis = new Set([
  "cpf", "responsavel_cpf", "data_nascimento", "whatsapp", "responsavel_telefone",
  "email", "endereco", "bairro", "cep", "restricao_medica",
]);
const oculto = "oculto";

// "CPF: alterado", "WhatsApp: preenchido", "E-mail: apagado". Na inclusão e na
// remoção, "preenchido" quer dizer que o campo tinha valor.
function descreverOculto(acao: AcaoLog, antes: unknown, depois: unknown) {
  if (acao !== "alterou") return "preenchido";
  if (antes === oculto && depois === oculto) return "alterado";
  return depois === oculto ? "preenchido" : "apagado";
}

// Uma linha por campo. Na alteração, "Valor: R$ 340,00 → R$ 360,00"; na
// inclusão só o valor novo, e na remoção só o antigo.
export function descreverAlteracoes(acao: AcaoLog, alteracoes: Alteracoes | null, nomes: Record<string, string> = {}): string[] {
  const entradas = Object.entries(alteracoes ?? {})
    .filter(([campo]) => !camposOcultos.has(campo))
    .sort(([a], [b]) => posicao(a) - posicao(b));
  return entradas.map(([campo, { antes, depois }]) => {
    const rotulo = campos[campo]?.rotulo ?? campo;
    if (camposSensiveis.has(campo) && (antes === oculto || depois === oculto)) {
      return `${rotulo}: ${descreverOculto(acao, antes, depois)}`;
    }
    if (acao === "criou") return `${rotulo}: ${formatarValor(campo, depois, nomes)}`;
    if (acao === "removeu") return `${rotulo}: ${formatarValor(campo, antes, nomes)}`;
    return `${rotulo}: ${formatarValor(campo, antes, nomes)} → ${formatarValor(campo, depois, nomes)}`;
  });
}

// Colunas do download em CSV (Etapa 10b): as mesmas da tela.
export const colunasCsvLogs = ["Quando", "Quem", "O que fez", "Onde", "Detalhes"];

// Uma linha do CSV: os mesmos textos da tela, com os detalhes numa célula só.
export function celulasDoLog(registro: RegistroLog, nomes: Record<string, string>): string[] {
  return [
    formatarDataHora(registro.criadoEm),
    registro.quem,
    descreverAcao(registro),
    registro.descricao ?? "",
    descreverAlteracoes(registro.acao, registro.alteracoes, nomes).join(" | "),
  ];
}
