import "server-only";
import { connection } from "next/server";
import { limitesDoPeriodo, padraoBusca, type FiltroLogs } from "@/lib/logs-filtro";
import { linhaCsv } from "@/lib/csv";
import { celulasDoLog, type RegistroLog } from "@/lib/logs-formatar";
import { supabaseDaEquipe } from "@/lib/supabase";

const porPagina = 50;

type LinhaLog = Omit<RegistroLog, "criadoEm"> & { criado_em: string };

type Db = Awaited<ReturnType<typeof supabaseDaEquipe>>;

// SELECT <colunas> FROM logs com o filtro da tela virando WHERE no banco
// (nunca filtragem depois da leitura):
//   criado_em >= desde AND criado_em < antes AND quem = ... AND tabela = ...
//   AND descricao ILIKE '%texto%'
export function consultaFiltrada(db: Db, colunas: string, f: FiltroLogs) {
  const { desde, antes } = limitesDoPeriodo(f);
  let q = db.from("logs").select(colunas);
  if (desde) q = q.gte("criado_em", desde);
  if (antes) q = q.lt("criado_em", antes);
  if (f.quem) q = q.eq("quem", f.quem);
  if (f.area === "acessos") q = q.or("tabela.is.null,tabela.eq.equipe");
  else if (f.area) q = q.eq("tabela", f.area);
  if (f.busca) q = q.ilike("descricao", padraoBusca(f.busca));
  return q;
}

// Nomes da equipe, por id (para "Pedida por" das cobranças e para a lista
// "Quem fez" do filtro). A dona vê a equipe toda.
async function nomesDaEquipe(db: Db): Promise<Record<string, string>> {
  const equipe = await db.from("equipe").select("user_id, nome");
  if (equipe.error) throw new Error(`Erro ao ler o banco: ${equipe.error.message}`);
  return Object.fromEntries(equipe.data.map((p) => [p.user_id, p.nome]));
}

// Uma página do log filtrado, do mais recente para o mais antigo. Só a dona
// recebe linhas: para a recepção, o RLS devolve a lista vazia (supabase/04-logs.sql).
export async function listarLogs(
  pagina: number,
  filtro: FiltroLogs,
): Promise<{ itens: RegistroLog[]; temMais: boolean; nomes: Record<string, string> }> {
  await connection();
  const db = await supabaseDaEquipe();
  const inicio = (pagina - 1) * porPagina;
  // Pede um registro a mais só para saber se existe a página seguinte.
  const { data, error } = await consultaFiltrada(db, "id, criado_em, quem, acao, tabela, descricao, alteracoes", filtro)
    .order("id", { ascending: false })
    .range(inicio, inicio + porPagina);
  if (error) throw new Error(`Erro ao ler o banco: ${error.message}`);
  const linhas = data as unknown as LinhaLog[];
  return {
    itens: linhas.slice(0, porPagina).map(({ criado_em, ...resto }) => ({ ...resto, criadoEm: new Date(criado_em) })),
    temMais: linhas.length > porPagina,
    nomes: await nomesDaEquipe(db),
  };
}

// Download em CSV (Etapa 10b): o arquivo inteiro pode passar do limite de
// tamanho de uma resposta da Amplify, então o navegador pede em partes de até
// 1000 registros (o máximo que o Supabase devolve numa consulta), do mais
// recente para o mais antigo, e junta. Cada parte continua de onde a outra
// parou: WHERE id < antesDe, sem OFFSET, sem repetir nem pular registro.
export const registrosPorParte = 1000;
export type ParteLogs = { csv: string; quantidade: number; proximo: number | null };

export async function lerParteLogs(filtro: FiltroLogs, antesDe: number | null): Promise<ParteLogs> {
  await connection();
  const db = await supabaseDaEquipe();
  let consulta = consultaFiltrada(db, "id, criado_em, quem, acao, tabela, descricao, alteracoes", filtro);
  if (antesDe !== null) consulta = consulta.lt("id", antesDe);
  const { data, error } = await consulta.order("id", { ascending: false }).limit(registrosPorParte);
  if (error) throw new Error(`Erro ao ler o banco: ${error.message}`);
  const linhas = data as unknown as LinhaLog[];
  const nomes = await nomesDaEquipe(db);
  const csv = linhas
    .map(({ criado_em, ...resto }) => linhaCsv(celulasDoLog({ ...resto, criadoEm: new Date(criado_em) }, nomes)))
    .join("");
  return {
    csv,
    quantidade: linhas.length,
    proximo: linhas.length === registrosPorParte ? linhas[linhas.length - 1].id : null,
  };
}
