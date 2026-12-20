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
export const tabelasDoBackup: readonly { nome: string; chave: string | null; tipoChave: TipoChave | null }[] = [
  { nome: "turmas", chave: "id", tipoChave: "uuid" },
  { nome: "alunas", chave: "id", tipoChave: "uuid" },
  { nome: "matriculas", chave: null, tipoChave: null },
  { nome: "mensalidades", chave: "id", tipoChave: "uuid" },
  { nome: "equipe", chave: null, tipoChave: null },
  { nome: "pagamentos", chave: "id", tipoChave: "uuid" },
  { nome: "clientes_asaas", chave: null, tipoChave: null },
  { nome: "cobrancas", chave: "id", tipoChave: "uuid" },
  { nome: "logs", chave: "id", tipoChave: "numero" },
  { nome: "comprovantes", chave: "id", tipoChave: "uuid" },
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
