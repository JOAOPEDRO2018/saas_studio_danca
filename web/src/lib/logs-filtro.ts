// Filtros da aba Logs (Etapa 10b). Funções puras, testadas em logs-filtro.test.ts.
// O filtro vem da URL (?de=...&ate=...), para a paginação e o download usarem
// exatamente o mesmo filtro, e vira WHERE na consulta (lib/logs.ts).

export type AreaLog = "alunas" | "turmas" | "matriculas" | "mensalidades" | "pagamentos" | "cobrancas" | "acessos";

// Na ordem da lista "Área" da tela. "acessos" = entradas, saídas, senha errada
// e troca de senha (registros sem tabela ou com tabela "equipe").
export const areasLog: Record<AreaLog, string> = {
  alunas: "Alunas",
  turmas: "Turmas",
  matriculas: "Matrículas",
  mensalidades: "Mensalidades",
  pagamentos: "Pagamentos",
  cobrancas: "Cobranças",
  acessos: "Acessos",
};

// Datas no formato AAAA-MM-DD (o do <input type="date">), no calendário de Brasília.
export type FiltroLogs = { de: string | null; ate: string | null; quem: string | null; area: AreaLog | null; busca: string | null };

const maxTexto = 100;

function primeiro(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

// "2026-12-01" vira [2026, 12, 1]; data que não existe (30/02, mês 13) vira null.
function partesDaData(texto: string | undefined): [number, number, number] | null {
  if (!texto || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const [ano, mes, dia] = texto.split("-").map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null;
  return [ano, mes, dia];
}

function texto(valor: string | undefined): string | null {
  const limpo = valor?.trim().slice(0, maxTexto);
  return limpo ? limpo : null;
}

// Lê o filtro dos parâmetros da URL. O que não for válido é ignorado (vira
// "sem filtro"), em vez de dar erro.
export function lerFiltroLogs(params: Record<string, string | string[] | undefined>): FiltroLogs {
  const de = primeiro(params.de);
  const ate = primeiro(params.ate);
  const area = primeiro(params.area);
  return {
    de: partesDaData(de) ? de! : null,
    ate: partesDaData(ate) ? ate! : null,
    quem: texto(primeiro(params.quem)),
    area: area && Object.hasOwn(areasLog, area) ? (area as AreaLog) : null,
    busca: texto(primeiro(params.busca)),
  };
}

// O período em instantes para o banco: de 00:00 do "De" até antes de 00:00 do
// dia seguinte ao "Até", no horário de Brasília (-03:00; o Brasil não tem
// horário de verão desde 2019).
export function limitesDoPeriodo(f: FiltroLogs): { desde: string | null; antes: string | null } {
  const fim = partesDaData(f.ate ?? undefined);
  let antes: string | null = null;
  if (fim) {
    const seguinte = new Date(Date.UTC(fim[0], fim[1] - 1, fim[2] + 1)).toISOString().slice(0, 10);
    antes = `${seguinte}T00:00:00-03:00`;
  }
  return { desde: f.de ? `${f.de}T00:00:00-03:00` : null, antes };
}

// Padrão do ILIKE para "contém o texto". %, _ e \ digitados são procurados
// como texto, e não como curinga.
export function padraoBusca(busca: string): string {
  return `%${busca.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// O filtro de volta para a URL, sem os campos vazios ("" sem filtro).
export function filtroParaUrl(f: FiltroLogs): string {
  const params = new URLSearchParams();
  for (const campo of ["de", "ate", "quem", "area", "busca"] as const) {
    const valor = f[campo];
    if (valor) params.set(campo, valor);
  }
  return params.toString();
}

// Nome do arquivo baixado: isadance-logs-2026-12-01-a-2026-12-20.csv
export function nomeArquivoLogs(f: FiltroLogs): string {
  if (!f.de && !f.ate) return "isadance-logs-tudo.csv";
  return `isadance-logs-${f.de ?? "inicio"}-a-${f.ate ?? "hoje"}.csv`;
}
