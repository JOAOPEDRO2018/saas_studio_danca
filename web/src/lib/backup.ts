// Regras do endereço do backup semanal (POST /api/backup, Etapa 10b). Não
// dependem do banco; testadas em backup.test.ts.
//
// A Lambda pede os dados em partes, uma tabela de cada vez, e o sistema diz
// qual é o próximo pedido (`proximo`), como na rotina diária. Paginação por
// chave (WHERE chave > aPartirDe ORDER BY chave), nunca OFFSET.

type TipoChave = "uuid" | "numero";

// Na ordem das chaves estrangeiras: é a mesma ordem da restauração
// (scripts/restaurar-backup.ts). `chave: null` = a tabela vai inteira numa
// parte só: matriculas (chave composta), equipe (pequena) e clientes_asaas
// (a chave é o CPF, que não pode viajar como cursor). "comprovantes" não é
// tabela: são as fotos das baixas, lidas de pagamentos.comprovante.
// `ordem`: as colunas da chave primária, para a leitura de 1000 em 1000 de uma
// tabela inteira sair sempre na mesma ordem (sem ORDER BY, o banco pode
// repetir ou pular linha entre uma consulta e outra).
type TabelaDoBackup = { nome: string; chave: string | null; tipoChave: TipoChave | null; ordem: readonly string[] };
export const tabelasDoBackup: readonly TabelaDoBackup[] = [
  { nome: "turmas", chave: "id", tipoChave: "uuid", ordem: ["id"] },
  { nome: "alunas", chave: "id", tipoChave: "uuid", ordem: ["id"] },
  { nome: "matriculas", chave: null, tipoChave: null, ordem: ["aluna_id", "turma_id"] },
  { nome: "mensalidades", chave: "id", tipoChave: "uuid", ordem: ["id"] },
  { nome: "equipe", chave: null, tipoChave: null, ordem: ["user_id"] },
  { nome: "pagamentos", chave: "id", tipoChave: "uuid", ordem: ["id"] },
  { nome: "clientes_asaas", chave: null, tipoChave: null, ordem: ["cpf"] },
  { nome: "cobrancas", chave: "id", tipoChave: "uuid", ordem: ["id"] },
  { nome: "logs", chave: "id", tipoChave: "numero", ordem: ["id"] },
  { nome: "comprovantes", chave: "id", tipoChave: "uuid", ordem: ["id"] },
];

// Registros por parte: o máximo que o Supabase devolve numa consulta. Uma
// parte de logs (~400 bytes cada) fica perto de 400 KB, bem abaixo do limite
// de resposta da Amplify.
export const tamanhoParteBackup = 1000;

export type PedidoBackup = { tabela: string; aPartirDe: string | null };

const formatos: Record<TipoChave, RegExp> = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  numero: /^\d{1,15}$/,
};

// O pedido da Lambda: vazio (começa do início) ou { tabela, aPartirDe }, o
// `proximo` da resposta anterior. Qualquer outra coisa é recusada (null), sem
// chegar ao banco.
export function lerPedidoBackup(corpo: unknown): PedidoBackup | null {
  if (corpo === undefined || corpo === null) return { tabela: tabelasDoBackup[0].nome, aPartirDe: null };
  if (typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const { tabela, aPartirDe } = corpo as { tabela?: unknown; aPartirDe?: unknown };
  if (tabela === undefined && aPartirDe === undefined) return { tabela: tabelasDoBackup[0].nome, aPartirDe: null };
  const info = tabelasDoBackup.find((t) => t.nome === tabela);
  if (!info) return null;
  if (aPartirDe === undefined || aPartirDe === null) return { tabela: info.nome, aPartirDe: null };
  if (typeof aPartirDe !== "string" || !info.tipoChave || !formatos[info.tipoChave].test(aPartirDe)) return null;
  return { tabela: info.nome, aPartirDe };
}

// O pedido seguinte: parte cheia de uma tabela com chave → a mesma tabela a
// partir da última chave; senão, a próxima tabela do início; depois da última,
// null (acabou).
export function proximoPedido(tabela: string, ultimaChave: string | null, veioCheia: boolean): PedidoBackup | null {
  const posicao = tabelasDoBackup.findIndex((t) => t.nome === tabela);
  if (veioCheia && ultimaChave !== null && tabelasDoBackup[posicao]?.chave) return { tabela, aPartirDe: ultimaChave };
  const seguinte = tabelasDoBackup[posicao + 1];
  return seguinte ? { tabela: seguinte.nome, aPartirDe: null } : null;
}

// Liga cada foto ao seu link assinado pelo caminho que o Storage devolve, e
// não pela posição na lista (se a ordem viesse trocada, a foto A seria
// guardada com o nome da B, para sempre). Foto sem link → null (o backup falha
// e o alarme avisa, em vez de um buraco silencioso na cópia).
export type LinkAssinado = { path: string | null; signedUrl: string | null; error: string | null };
export function casarLinksDasFotos(caminhos: string[], links: LinkAssinado[]): { caminho: string; url: string }[] | null {
  const porCaminho = new Map<string, string>();
  for (const l of links) if (l.path && l.signedUrl && !l.error) porCaminho.set(l.path, l.signedUrl);
  const casados = caminhos.map((caminho) => ({ caminho, url: porCaminho.get(caminho) }));
  return casados.every((c) => c.url) ? casados.map((c) => ({ caminho: c.caminho, url: c.url! })) : null;
}

// Restauração: compara as linhas carregadas de cada tabela com as contagens do
// pronto.json. Pega cópia baixada pela metade (parte faltando) e parte velha
// que sobrou de outra rodada no mesmo dia. Devolve as tabelas que não batem.
export function diferencasDeContagem(lidas: Record<string, number>, esperadas: Record<string, number>, tabelas: readonly string[]): string[] {
  return tabelas.filter((t) => esperadas[t] === undefined || lidas[t] !== esperadas[t]);
}
