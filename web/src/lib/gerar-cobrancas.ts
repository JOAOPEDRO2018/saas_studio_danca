import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ajustarNotificacoes,
  atualizarCliente,
  buscarCobrancaPorReferencia,
  buscarOuCriarCliente,
  cancelarCobrancaAsaas,
  configAsaas,
  criarCobrancaAsaas,
  ErroAsaas,
  listarNotificacoes,
  type CobrancaAsaas,
  type ConfigAsaas,
} from "./asaas.ts";
import { dataIso } from "./cadastro.ts";
import {
  entraNoLote,
  limiteDoLoteEmDias,
  notificacoesLigadas,
  podeCobrar,
  quemPaga,
  valorDaCobranca,
  vencimentoDaCobranca,
  type Pagador,
} from "./cobranca.ts";
import { formatarReferencia } from "./formatar.ts";
import { ajustesDasNotificacoes } from "./notificacoes.ts";

// Geração das cobranças no Asaas: a mesma função para o botão da tela
// Mensalidades e para a rotina diária da Etapa 10. Recebe o cliente do banco
// com a chave secreta e NÃO confere login: quem chama confere antes.
// Nada aqui escreve CPF, data de nascimento ou a chave em log.

// `foraDoTeste`: puladas pelo modo de teste (nada foi ao Asaas). `proximo`:
// o lote parou pelo orçamento de tempo; chame de novo com aPartirDe = proximo.
// null = acabou.
export type ResultadoGeracao = {
  geradas: number;
  semDados: { aluna: string; falta: string }[];
  falhas: { aluna: string; erro: string }[];
  foraDoTeste: number;
  proximo: string | null;
};

// Cada chamada do lote trabalha até ~15 s e devolve onde parou: o servidor da
// Amplify tem limite de tempo por pedido. Quem chama (a rotina das 9h, o botão)
// repete com o `proximo`.
export const orcamentoDoLoteMs = 15_000;

type LinhaCandidata = {
  id: string;
  referencia: string;
  vencimento: string;
  valor: number;
  paga_em: string | null;
  alunas: {
    nome: string;
    cpf: string | null;
    whatsapp: string;
    email: string | null;
    data_nascimento: string | null;
    responsavel: string | null;
    responsavel_cpf: string | null;
    responsavel_telefone: string | null;
  };
  cobrancas: { situacao: string }[];
};

const lerData = (texto: string) => {
  const [ano, mes, dia] = texto.split("-").map(Number);
  return new Date(ano, mes - 1, dia);
};

const situacoesVivas = ["aberta", "cancelamento_pendente"];
const statusEmAberto = ["PENDING", "OVERDUE"];

// Sem `mensalidadeIds`: o lote (atrasadas dos últimos 30 dias, só de alunas
// ativas: mensalidade de quem saiu a dona decide como cobrar). Com ids: as
// atrasadas desses ids, sem esses limites (botão de cada mensalidade). Nos
// dois casos, só as que não têm cobrança viva.
// As candidatas vão em ordem de id, a partir de `aPartirDe` (como um
// "WHERE id > :ultimo ORDER BY id"): cada uma é tentada uma vez por rodada,
// mesmo se falhar, e a rodada nunca fica presa na mesma mensalidade.
export async function gerarCobrancas(
  admin: SupabaseClient,
  cfg: ConfigAsaas,
  o: { mensalidadeIds?: string[]; pedidaPor: string | null; hoje: Date; aPartirDe?: string | null; orcamentoMs?: number },
): Promise<ResultadoGeracao> {
  const inicio = Date.now();
  const orcamento = o.orcamentoMs ?? orcamentoDoLoteMs;
  const resultado: ResultadoGeracao = { geradas: 0, semDados: [], falhas: [], foraDoTeste: 0, proximo: null };
  if (!o.aPartirDe) await cancelarPendentes(admin, cfg);

  const hojeIso = dataIso(o.hoje);
  let consulta = admin
    .from("mensalidades")
    .select(
      "id, referencia, vencimento, valor, paga_em, alunas!inner(nome, cpf, whatsapp, email, data_nascimento, responsavel, responsavel_cpf, responsavel_telefone), cobrancas(situacao)",
    )
    .is("paga_em", null)
    .lt("vencimento", hojeIso);
  if (o.mensalidadeIds) {
    if (o.mensalidadeIds.length === 0) return resultado;
    consulta = consulta.in("id", o.mensalidadeIds);
  } else {
    const limite = new Date(o.hoje.getFullYear(), o.hoje.getMonth(), o.hoje.getDate() - limiteDoLoteEmDias);
    consulta = consulta.gte("vencimento", dataIso(limite)).eq("alunas.ativa", true);
  }
  if (o.aPartirDe) consulta = consulta.gt("id", o.aPartirDe);
  const { data, error } = await consulta.order("id");
  if (error) throw new Error(`Erro ao ler as mensalidades: ${error.message}`);

  const candidatas = (data as unknown as LinhaCandidata[]).filter(
    (m) =>
      !m.cobrancas.some((c) => situacoesVivas.includes(c.situacao)) &&
      (o.mensalidadeIds || entraNoLote({ vencimento: lerData(m.vencimento), pagaEm: null }, o.hoje)),
  );

  for (const [i, m] of candidatas.entries()) {
    // Pelo menos uma por chamada, para a rodada sempre andar.
    if (i > 0 && Date.now() - inicio > orcamento) {
      resultado.proximo = candidatas[i - 1].id;
      break;
    }
    const a = m.alunas;
    const quem = quemPaga(
      {
        nome: a.nome,
        cpf: a.cpf,
        whatsapp: a.whatsapp,
        email: a.email,
        dataNascimento: a.data_nascimento ? lerData(a.data_nascimento) : null,
        responsavel: a.responsavel,
        responsavelCpf: a.responsavel_cpf,
        responsavelTelefone: a.responsavel_telefone,
      },
      o.hoje,
    );
    if ("falta" in quem) {
      resultado.semDados.push({ aluna: a.nome, falta: quem.falta });
      continue;
    }
    if (!podeCobrar(cfg, quem.pagador.telefone)) {
      resultado.foraDoTeste++;
      continue;
    }
    try {
      if (await gerarUma(admin, cfg, m, quem.pagador, o)) resultado.geradas++;
    } catch (erro) {
      resultado.falhas.push({
        aluna: a.nome,
        erro: erro instanceof ErroAsaas ? erro.message : "erro ao gravar a cobrança no banco",
      });
      if (!(erro instanceof ErroAsaas)) console.error("Falha ao gerar cobrança da mensalidade", m.id);
    }
  }
  return resultado;
}

// Devolve true se esta chamada deixou uma cobrança nova gravada.
async function gerarUma(
  admin: SupabaseClient,
  cfg: ConfigAsaas,
  m: LinhaCandidata,
  pagador: Pagador,
  o: { pedidaPor: string | null; hoje: Date },
): Promise<boolean> {
  const cliente = await clienteDe(admin, cfg, pagador);

  // Recuperação: se uma tentativa anterior criou a cobrança no Asaas mas caiu
  // antes de gravar aqui, ela é achada pela referência e reaproveitada.
  const noAsaas = await buscarCobrancaPorReferencia(cfg, m.id);
  const conhecidas = noAsaas.length
    ? await admin.from("cobrancas").select("asaas_id").in("asaas_id", noAsaas.map((c) => c.id))
    : { data: [], error: null };
  if (conhecidas.error) throw new Error(conhecidas.error.message);
  const jaGravadas = new Set((conhecidas.data ?? []).map((c: { asaas_id: string }) => c.asaas_id));
  const orfa = noAsaas.find((c) => !jaGravadas.has(c.id) && statusEmAberto.includes(c.status));

  const cobranca: CobrancaAsaas =
    orfa ??
    (await criarCobrancaAsaas(cfg, {
      cliente,
      valor: valorDaCobranca(Number(m.valor)),
      vencimento: vencimentoDaCobranca(o.hoje),
      mensalidadeId: m.id,
      descricao: `Mensalidade ${formatarReferencia(m.referencia)} — ${m.alunas.nome}`,
    }));

  const gravada = await admin.from("cobrancas").insert({
    mensalidade_id: m.id,
    asaas_id: cobranca.id,
    valor: cobranca.valor,
    vencimento: cobranca.vencimento,
    link: cobranca.link,
    pedida_por: o.pedidaPor,
  });
  if (gravada.error?.code === "23505") {
    await resolverConflito(admin, cfg, cobranca.id, !orfa);
    return false;
  }
  if (gravada.error) throw new Error(gravada.error.message);
  return true;
}

// A gravação esbarrou em outra (outra pessoa, ou a rotina, gerou a desta
// mensalidade ao mesmo tempo): a dela vale. A cobrança que esta chamada criou
// no Asaas é removida, a não ser que a outra chamada a tenha achado pela
// referência e gravado como dela: aí apagar deixaria a tela com o link de uma
// fatura que não existe mais.
export async function resolverConflito(admin: SupabaseClient, cfg: ConfigAsaas, asaasId: string, criadaAgora: boolean): Promise<void> {
  if (!criadaAgora) return;
  const gravada = await admin.from("cobrancas").select("id").eq("asaas_id", asaasId).maybeSingle();
  if (gravada.error) throw new Error(gravada.error.message);
  if (!gravada.data) await cancelarCobrancaAsaas(cfg, asaasId);
}

// Um cliente do Asaas por CPF de quem paga (irmãs com o mesmo responsável).
// Antes de cada cobrança, confere se o que foi configurado no Asaas (celular e
// notificações) ainda bate com o cadastro e o modo de teste. Se não bate, ou
// se é cliente novo: atualiza o celular, liga ou desliga as notificações (só
// WhatsApp, ver notificacoes.ts) e só então grava. Qualquer falha aqui lança
// erro e a cobrança não é criada (fica para a próxima vez): melhor não cobrar
// do que cobrar avisando o número errado.
async function clienteDe(admin: SupabaseClient, cfg: ConfigAsaas, p: Pagador): Promise<string> {
  const desejado = notificacoesLigadas(cfg, p.telefone);
  const salvo = await admin.from("clientes_asaas").select("asaas_id, telefone, notificacoes").eq("cpf", p.cpf).maybeSingle();
  if (salvo.error) throw new Error(salvo.error.message);
  if (salvo.data && salvo.data.telefone === p.telefone && salvo.data.notificacoes === desejado) {
    return salvo.data.asaas_id as string;
  }
  const asaasId = (salvo.data?.asaas_id as string | undefined) ?? (await buscarOuCriarCliente(cfg, p, desejado));
  await atualizarCliente(cfg, asaasId, { telefone: p.telefone, notificacoes: desejado });
  await ajustarNotificacoes(cfg, asaasId, ajustesDasNotificacoes(await listarNotificacoes(cfg, asaasId), desejado));
  const gravado = await admin
    .from("clientes_asaas")
    .upsert({ cpf: p.cpf, asaas_id: asaasId, telefone: p.telefone, notificacoes: desejado }, { onConflict: "cpf" });
  if (gravado.error) throw new Error(gravado.error.message);
  return asaasId;
}

// Baixa manual registrada: a cobrança viva da mensalidade é cancelada no
// Asaas. Primeiro fica "cancelamento pendente" no banco; se o Asaas não
// responder, continua assim e cancelarPendentes tenta de novo depois.
export async function cancelarCobrancaAberta(admin: SupabaseClient, mensalidadeId: string, cfg?: ConfigAsaas): Promise<void> {
  const vivas = await admin
    .from("cobrancas")
    .select("id, asaas_id")
    .eq("mensalidade_id", mensalidadeId)
    .in("situacao", situacoesVivas);
  if (vivas.error) throw new Error(vivas.error.message);
  for (const c of vivas.data) {
    const marcada = await admin.from("cobrancas").update({ situacao: "cancelamento_pendente" }).eq("id", c.id).in("situacao", situacoesVivas);
    if (marcada.error) throw new Error(marcada.error.message);
    try {
      await cancelarCobrancaAsaas(cfg ?? configAsaas(), c.asaas_id);
      await admin.from("cobrancas").update({ situacao: "cancelada" }).eq("id", c.id).eq("situacao", "cancelamento_pendente");
    } catch {
      console.error("Cobrança não cancelada no Asaas; fica pendente para nova tentativa:", c.id);
    }
  }
}

// Tenta de novo os cancelamentos que o Asaas não confirmou. Devolve quantos deram certo.
export async function cancelarPendentes(admin: SupabaseClient, cfg: ConfigAsaas): Promise<number> {
  const pendentes = await admin.from("cobrancas").select("id, asaas_id").eq("situacao", "cancelamento_pendente");
  if (pendentes.error) throw new Error(pendentes.error.message);
  let canceladas = 0;
  for (const c of pendentes.data) {
    try {
      await cancelarCobrancaAsaas(cfg, c.asaas_id);
      const feita = await admin.from("cobrancas").update({ situacao: "cancelada" }).eq("id", c.id).eq("situacao", "cancelamento_pendente");
      if (!feita.error) canceladas++;
    } catch {
      console.error("Cobrança ainda não cancelada no Asaas:", c.id);
    }
  }
  return canceladas;
}
