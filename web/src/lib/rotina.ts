// Regras do endereço da rotina diária (POST /api/rotina). Não dependem do banco.

const formatoId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// O pedido da rotina: vazio (começa do início) ou { aPartirDe: "<id>" }, o
// `proximo` que a chamada anterior devolveu. Qualquer outra coisa é recusada
// (null), sem chegar ao banco.
export function lerPedidoRotina(corpo: unknown): { aPartirDe: string | null } | null {
  if (corpo === undefined || corpo === null) return { aPartirDe: null };
  if (typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const { aPartirDe } = corpo as { aPartirDe?: unknown };
  if (aPartirDe === undefined || aPartirDe === null) return { aPartirDe: null };
  if (typeof aPartirDe !== "string" || !formatoId.test(aPartirDe)) return null;
  return { aPartirDe };
}
