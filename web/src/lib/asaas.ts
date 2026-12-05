import pacote from "../../package.json" with { type: "json" };
import type { Pagador } from "./cobranca.ts";
import { normalizarWhatsapp } from "./formatar.ts";
import type { AjusteNotificacao, NotificacaoAsaas } from "./notificacoes.ts";

// Conversa com a API v3 do Asaas (https://docs.asaas.com). Sem "server-only"
// para os scripts de verificação poderem usar; mesmo assim, só o servidor
// importa este arquivo (a chave fica no servidor). A chave nunca vai para
// log, mensagem de erro ou tela.

// `celularTeste`: modo de teste (ASAAS_WHATSAPP_TESTE), só esse celular recebe
// cobrança e WhatsApp. `liberado`: ASAAS_LIBERAR_TODOS=sim, só na produção de
// verdade (Etapa 12).
export type ConfigAsaas = { url: string; chave: string; sandbox: boolean; celularTeste: string | null; liberado: boolean };

// Lê ASAAS_URL e ASAAS_API_KEY. A chave começa com "$aact_", e o Next troca
// "$alguma_coisa" no .env pelo valor de outra variável (vazio): por isso, no
// arquivo, ela é escrita "\$aact_..." e a barra sai aqui. No console da AWS
// não há essa troca e a chave vem sem barra; as duas formas funcionam.
export function configAsaas(env: Record<string, string | undefined> = process.env): ConfigAsaas {
  const exigir = (nome: string) => {
    const valor = env[nome]?.trim();
    if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local (veja web/.env.example).`);
    return valor;
  };
  const url = exigir("ASAAS_URL").replace(/\/+$/, "");
  const chave = exigir("ASAAS_API_KEY").replace(/^\\\$/, "$");
  if (!chave.startsWith("$aact_")) {
    throw new Error("A chave do Asaas chegou cortada. No arquivo .env, escreva \\$aact_... (com a barra antes do $).");
  }
  const sandbox = url.includes("sandbox");
  // Mesma regra do cadastro (normalizarWhatsapp), sem o 55: assim o celular de
  // teste casa com o da ficha. Valor que não é celular é recusado, em vez de
  // deixar todo mundo "fora do teste" sem explicação.
  let celularTeste: string | null = null;
  if (env.ASAAS_WHATSAPP_TESTE?.trim()) {
    const numero = normalizarWhatsapp(env.ASAAS_WHATSAPP_TESTE);
    if (!numero) throw new Error("ASAAS_WHATSAPP_TESTE não é um celular válido: use DDD + número, por exemplo 11984521100.");
    celularTeste = numero.slice(2);
  }
  const liberado = env.ASAAS_LIBERAR_TODOS?.trim() === "sim";
  // Falha fechada: numa conta real, esquecer as variáveis não pode virar
  // "cobrar todo mundo" (as alunas de demonstração têm números do sistema).
  if (!sandbox && celularTeste === null && !liberado) {
    throw new Error(
      "Conta real do Asaas sem modo de teste: preencha ASAAS_WHATSAPP_TESTE (ou, só na produção de verdade, ASAAS_LIBERAR_TODOS=sim).",
    );
  }
  return { url, chave, sandbox, celularTeste, liberado };
}

// Erro devolvido pelo Asaas, com a explicação dele ("CPF inválido"...).
export class ErroAsaas extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.name = "ErroAsaas";
    this.status = status;
  }
}

async function pedido<T>(cfg: ConfigAsaas, metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(cfg.url + caminho, {
      method: metodo,
      headers: {
        access_token: cfg.chave,
        "Content-Type": "application/json",
        "User-Agent": `IsaDance/${pacote.version}`,
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ErroAsaas(0, "o Asaas não respondeu. Tente de novo em instantes.");
  }
  const dados = (await resposta.json().catch(() => null)) as { errors?: { description?: string }[] } | null;
  if (!resposta.ok) {
    throw new ErroAsaas(resposta.status, dados?.errors?.[0]?.description || `Asaas respondeu ${resposta.status}`);
  }
  return dados as T;
}

type Lista<T> = { data: (T & { deleted?: boolean })[] };
type PagamentoAsaas = { id: string; invoiceUrl: string; value: number; dueDate: string; status: string };

export type CobrancaAsaas = { id: string; link: string; valor: number; vencimento: string; status: string };

const paraCobranca = (p: PagamentoAsaas): CobrancaAsaas => ({
  id: p.id,
  link: p.invoiceUrl,
  valor: p.value,
  vencimento: p.dueDate,
  status: p.status,
});

// O Asaas aceita dois clientes com o mesmo CPF: procura antes de criar.
// `notificacoes` false: o cliente nasce com as notificações do Asaas
// desligadas. Ligadas, quem escolhe quais (só WhatsApp) é ajustarNotificacoes,
// chamada antes da primeira cobrança.
export async function buscarOuCriarCliente(cfg: ConfigAsaas, p: Pagador, notificacoes: boolean): Promise<string> {
  const achados = await pedido<Lista<{ id: string }>>(cfg, "GET", `/customers?cpfCnpj=${p.cpf}`);
  const existente = achados.data.find((c) => !c.deleted);
  if (existente) return existente.id;
  const criado = await pedido<{ id: string }>(cfg, "POST", "/customers", {
    name: p.nome,
    cpfCnpj: p.cpf,
    mobilePhone: p.telefone,
    ...(p.email ? { email: p.email } : {}),
    notificationDisabled: !notificacoes,
  });
  return criado.id;
}

// Atualiza o celular de quem paga (para o WhatsApp não ir para o número
// antigo) e liga ou desliga as notificações do cliente.
export async function atualizarCliente(
  cfg: ConfigAsaas,
  clienteId: string,
  d: { telefone: string; notificacoes: boolean },
): Promise<void> {
  await pedido(cfg, "POST", `/customers/${encodeURIComponent(clienteId)}`, {
    mobilePhone: d.telefone,
    notificationDisabled: !d.notificacoes,
  });
}

// As notificações do cliente (o Asaas cria as padrão junto com o cliente;
// pela API só dá para alterá-las).
export async function listarNotificacoes(cfg: ConfigAsaas, clienteId: string): Promise<NotificacaoAsaas[]> {
  const lista = await pedido<Lista<NotificacaoAsaas>>(cfg, "GET", `/customers/${encodeURIComponent(clienteId)}/notifications`);
  return lista.data
    .filter((n) => !n.deleted)
    .map((n) => ({ id: n.id, event: n.event, scheduleOffset: n.scheduleOffset, enabled: n.enabled }));
}

// Aplica de uma vez os ajustes (ver notificacoes.ts).
export async function ajustarNotificacoes(cfg: ConfigAsaas, clienteId: string, ajustes: AjusteNotificacao[]): Promise<void> {
  await pedido(cfg, "PUT", "/notifications/batch", { customer: clienteId, notifications: ajustes });
}

// As cobranças (não removidas) com essa referência externa (o id da mensalidade).
export async function buscarCobrancaPorReferencia(cfg: ConfigAsaas, mensalidadeId: string): Promise<CobrancaAsaas[]> {
  const achadas = await pedido<Lista<PagamentoAsaas>>(
    cfg,
    "GET",
    `/payments?externalReference=${encodeURIComponent(mensalidadeId)}`,
  );
  return achadas.data.filter((p) => !p.deleted).map(paraCobranca);
}

// Boleto com Pix. Sem multa, juros nem desconto no Asaas: a multa de 2% já
// está no valor.
export async function criarCobrancaAsaas(
  cfg: ConfigAsaas,
  d: { cliente: string; valor: number; vencimento: string; mensalidadeId: string; descricao: string },
): Promise<CobrancaAsaas> {
  const criada = await pedido<PagamentoAsaas>(cfg, "POST", "/payments", {
    customer: d.cliente,
    billingType: "BOLETO",
    value: d.valor,
    dueDate: d.vencimento,
    description: d.descricao,
    externalReference: d.mensalidadeId,
  });
  return paraCobranca(criada);
}

// Remove a cobrança no Asaas. Já removida (404) conta como feito.
export async function cancelarCobrancaAsaas(cfg: ConfigAsaas, asaasId: string): Promise<void> {
  try {
    await pedido(cfg, "DELETE", `/payments/${encodeURIComponent(asaasId)}`);
  } catch (erro) {
    if (erro instanceof ErroAsaas && erro.status === 404) return;
    throw erro;
  }
}
