// Confere, no sandbox do Asaas e no banco de verdade, a geração e o
// cancelamento das cobranças e a função registrar_pagamento_asaas
// (supabase/07-asaas.sql).
// Rode dentro da pasta web:  node --env-file=.env.local scripts/verificar-asaas.ts
// Só roda com o endereço do sandbox. Usa um CPF fictício e cria uma aluna e
// mensalidades temporárias, apagadas no fim (os registros no log ficam, como
// nos outros verificar-*.ts). Não imprime CPF nem a chave.
import { createClient } from "@supabase/supabase-js";
import { buscarCobrancaPorReferencia, buscarOuCriarCliente, cancelarCobrancaAsaas, configAsaas, criarCobrancaAsaas } from "../src/lib/asaas.ts";
import { dataIso, normalizarCpf } from "../src/lib/cadastro.ts";
import { vencimentoDaCobranca } from "../src/lib/cobranca.ts";
import { diaEmBrasilia } from "../src/lib/fuso.ts";
import { cancelarCobrancaAberta, gerarCobrancas, resolverConflito } from "../src/lib/gerar-cobrancas.ts";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

const cfg = configAsaas();
if (!cfg.sandbox) throw new Error("Este script só roda no sandbox do Asaas (ASAAS_URL com 'sandbox').");
const admin = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });

let falhas = 0;
function conferir(descricao: string, certo: boolean, encontrado?: unknown) {
  console.log(`${certo ? "ok     " : "FALHOU "} ${descricao}`);
  if (!certo) {
    falhas++;
    if (encontrado !== undefined) console.log("        encontrado:", JSON.stringify(encontrado));
  }
}

function exigir<T>(resposta: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (resposta.error) throw new Error(resposta.error.message);
  return resposta.data as NonNullable<T>;
}

const hoje = diaEmBrasilia(new Date());
const hojeIso = dataIso(hoje);
const diasAtras = (n: number) => dataIso(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - n));
const cpfTeste = "20000001180"; // fictício, com os dígitos verificadores certos
if (normalizarCpf(cpfTeste) !== cpfTeste) throw new Error("CPF de teste inválido.");
const jpegMinimo = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

const mensalidades: string[] = [];
const fotos: string[] = [];
let alunaId: string | null = null;
const outrasAlunas: string[] = [];
// Etapa 10a: CPFs e celulares fictícios das alunas do modo de teste.
const cpfsTeste = ["20000002151", "20000003123", "20000004103", "20000005177"];

async function novaAluna(nome: string, cpf: string, celular: string, ativa = true) {
  const a = exigir(
    await admin
      .from("alunas")
      .insert({ nome, whatsapp: `55${celular}`, data_nascimento: "1990-01-01", cpf, dia_vencimento: 10, valor_mensalidade: 128.75, ativa })
      .select("id")
      .single(),
  );
  outrasAlunas.push(a.id as string);
  return a.id as string;
}

// Lê do Asaas, direto, o que o sistema não guarda (celular do cliente e os
// canais de cada notificação).
async function doAsaas<T>(caminho: string): Promise<T> {
  const r = await fetch(cfg.url + caminho, { headers: { access_token: cfg.chave, "User-Agent": "IsaDance/verificacao" } });
  return (await r.json()) as T;
}

async function novaMensalidade(referencia: string, aluna: string | null = alunaId) {
  const m = exigir(
    await admin
      .from("mensalidades")
      .insert({ aluna_id: aluna, referencia, vencimento: diasAtras(5), valor: 128.75 })
      .select("id")
      .single(),
  );
  mensalidades.push(m.id);
  return m.id as string;
}

async function cobrancasDe(mensalidadeId: string) {
  return exigir(await admin.from("cobrancas").select("id, asaas_id, situacao, valor, vencimento, link").eq("mensalidade_id", mensalidadeId));
}

async function pagar(asaasId: string, pagoEm: string) {
  return exigir(await admin.rpc("registrar_pagamento_asaas", { p_asaas_id: asaasId, p_valor: 131.33, p_pago_em: pagoEm })) as string;
}

// Para antes de criar qualquer coisa se o 07-asaas.sql ainda não foi rodado.
exigir(await admin.from("cobrancas").select("id").limit(1));
const membro = exigir(await admin.from("equipe").select("user_id").limit(1).single());

try {
  const aluna = exigir(
    await admin
      .from("alunas")
      .insert({
        nome: "Aluna teste Asaas (verificação)",
        whatsapp: "5511990000150",
        data_nascimento: "1990-01-01",
        cpf: cpfTeste,
        dia_vencimento: 10,
        valor_mensalidade: 128.75,
      })
      .select("id")
      .single(),
  );
  alunaId = aluna.id as string;

  // ------------------------------------------------------------ cliente
  const pagador = { nome: "Aluna teste Asaas", cpf: cpfTeste, telefone: "11990000150", email: null };
  const cliente1 = await buscarOuCriarCliente(cfg, pagador, false);
  const cliente2 = await buscarOuCriarCliente(cfg, pagador, false);
  conferir("o mesmo CPF devolve o mesmo cliente do Asaas", cliente1 === cliente2 && cliente1.startsWith("cus_"));

  // ------------------------------------------------------------ gerar
  const m1 = await novaMensalidade("2026-01");
  const r1 = await gerarCobrancas(admin, cfg, { mensalidadeIds: [m1], pedidaPor: membro.user_id, hoje });
  const c1 = await cobrancasDe(m1);
  conferir("gerar pela mensalidade cria 1 cobrança", r1.geradas === 1 && c1.length === 1, { r1, linhas: c1.length });
  conferir("valor com a multa de 2% (128,75 → 131,33)", Number(c1[0]?.valor) === 131.33, c1[0]?.valor);
  conferir("vencimento da cobrança = hoje + 3 dias", c1[0]?.vencimento === vencimentoDaCobranca(hoje), c1[0]?.vencimento);
  conferir("cobrança com o link da fatura", /^https:\/\//.test(c1[0]?.link ?? ""));

  const r1b = await gerarCobrancas(admin, cfg, { mensalidadeIds: [m1], pedidaPor: null, hoje });
  const abertas1 = (await cobrancasDe(m1)).filter((c) => c.situacao === "aberta");
  conferir("gerar duas vezes a mesma mensalidade deixa uma cobrança aberta", r1b.geradas === 0 && abertas1.length === 1, r1b);

  const naReferencia = await buscarCobrancaPorReferencia(cfg, m1);
  conferir("a cobrança é achada no Asaas pela referência", naReferencia.length === 1 && naReferencia[0].id === c1[0]?.asaas_id);

  // Duplo clique: duas gerações ao mesmo tempo.
  const m3 = await novaMensalidade("2026-03");
  const juntas = await Promise.all([
    gerarCobrancas(admin, cfg, { mensalidadeIds: [m3], pedidaPor: null, hoje }),
    gerarCobrancas(admin, cfg, { mensalidadeIds: [m3], pedidaPor: null, hoje }),
  ]);
  const abertas3 = (await cobrancasDe(m3)).filter((c) => c.situacao === "aberta");
  const noAsaas3 = await buscarCobrancaPorReferencia(cfg, m3);
  conferir(
    "duas gerações ao mesmo tempo: 1 cobrança aberta e 1 só no Asaas",
    juntas[0].geradas + juntas[1].geradas === 1 && abertas3.length === 1 && noAsaas3.length === 1,
    { geradas: juntas.map((j) => j.geradas), abertas: abertas3.length, noAsaas: noAsaas3.length },
  );

  // Corrida: A cria a cobrança X no Asaas; antes de A gravar, B acha X pela
  // referência, adota e grava. A esbarra no conflito e NÃO pode apagar X.
  const m7 = await novaMensalidade("2026-07");
  const x = await criarCobrancaAsaas(cfg, {
    cliente: cliente1,
    valor: 131.33,
    vencimento: vencimentoDaCobranca(hoje),
    mensalidadeId: m7,
    descricao: "Mensalidade teste (verificação)",
  });
  exigir(
    await admin
      .from("cobrancas")
      .insert({ mensalidade_id: m7, asaas_id: x.id, valor: x.valor, vencimento: x.vencimento, link: x.link }),
  );
  await resolverConflito(admin, cfg, x.id, true);
  const x7 = await buscarCobrancaPorReferencia(cfg, m7);
  conferir("conflito: a cobrança que outra chamada já gravou não é apagada no Asaas", x7.length === 1 && x7[0].id === x.id, x7.length);

  // ------------------------------------------------------------ cancelar
  await cancelarCobrancaAberta(admin, m1, cfg);
  const c1c = await cobrancasDe(m1);
  conferir("cancelar a cobrança aberta: situação cancelada", c1c.length === 1 && c1c[0].situacao === "cancelada", c1c.map((c) => c.situacao));
  conferir("depois de cancelar, o Asaas não acha mais pela referência", (await buscarCobrancaPorReferencia(cfg, m1)).length === 0);

  // ------------------------------------------------------------ aviso de pagamento
  conferir("aviso de cobrança desconhecida: 'desconhecida'", (await pagar("pay_nao_existe_verificacao", hojeIso)) === "desconhecida");

  const m2 = await novaMensalidade("2026-02");
  await gerarCobrancas(admin, cfg, { mensalidadeIds: [m2], pedidaPor: null, hoje });
  const c2 = (await cobrancasDe(m2))[0];
  const depoisDeAmanha = dataIso(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 2));
  conferir("aviso de pagamento: 'baixa'", (await pagar(c2.asaas_id, depoisDeAmanha)) === "baixa");
  const p2 = exigir(await admin.from("pagamentos").select("forma, pago_em, valor_recebido").eq("mensalidade_id", m2).is("desfeito_em", null));
  const m2Paga = exigir(await admin.from("mensalidades").select("paga_em").eq("id", m2).single());
  conferir("a mensalidade fica paga, com baixa 'asaas'", p2.length === 1 && p2[0].forma === "asaas" && m2Paga.paga_em !== null, p2);
  conferir("data do pagamento no futuro (fuso) vira hoje", p2[0]?.pago_em === hojeIso, p2[0]?.pago_em);
  conferir("cobrança paga fica 'paga'", (await cobrancasDe(m2))[0].situacao === "paga");
  conferir("aviso repetido: 'repetido', sem segunda baixa", (await pagar(c2.asaas_id, hojeIso)) === "repetido");
  const p2b = exigir(await admin.from("pagamentos").select("id").eq("mensalidade_id", m2));
  conferir("continua uma baixa só", p2b.length === 1, p2b.length);

  // Cobrança cancelada (m1) paga, e a mensalidade sem baixa: o dinheiro entrou.
  conferir("pagamento de cobrança cancelada sem baixa: 'baixa'", (await pagar(c1[0].asaas_id, hojeIso)) === "baixa");

  // Pagamento em dobro: a mensalidade já tem baixa manual.
  const m4 = await novaMensalidade("2026-04");
  await gerarCobrancas(admin, cfg, { mensalidadeIds: [m4], pedidaPor: null, hoje });
  const c4 = (await cobrancasDe(m4))[0];
  const pagamentoId = crypto.randomUUID();
  const foto = `teste-verificacao/${pagamentoId}.jpg`;
  exigir(await admin.storage.from("comprovantes").upload(foto, jpegMinimo, { contentType: "image/jpeg" }));
  fotos.push(foto);
  exigir(
    await admin.from("pagamentos").insert({
      id: pagamentoId,
      mensalidade_id: m4,
      forma: "dinheiro",
      valor_recebido: 131.33,
      pago_em: hojeIso,
      comprovante: foto,
      registrado_por: membro.user_id,
    }),
  );
  conferir("aviso de mensalidade já paga: 'em_dobro'", (await pagar(c4.asaas_id, hojeIso)) === "em_dobro");
  const logDobro = exigir(await admin.from("logs").select("quem, descricao").eq("acao", "pagamento_em_dobro").eq("registro_id", c4.id));
  conferir(
    "pagamento em dobro registrado no Log da dona",
    logDobro.length === 1 && logDobro[0].quem === "Sistema" && (logDobro[0].descricao ?? "").includes("R$ 131,33"),
    logDobro,
  );
  const p4 = exigir(await admin.from("pagamentos").select("id").eq("mensalidade_id", m4).is("desfeito_em", null));
  conferir("em dobro não grava segunda baixa", p4.length === 1, p4.length);

  // ------------------------------------------------------------ rota do aviso
  // Precisa do sistema rodando (npm run dev na porta 3010, ou URL_DO_APP).
  const rota = `${process.env.URL_DO_APP ?? "http://localhost:3010"}/api/asaas/aviso`;
  const senha = variavel("ASAAS_WEBHOOK_TOKEN");
  const avisar = (corpo: unknown, token?: string) =>
    fetch(rota, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json", ...(token === undefined ? {} : { "asaas-access-token": token }) },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    });
  const pagamentoRecebido = (asaasId: string) => ({
    id: "evt_verificacao",
    event: "PAYMENT_RECEIVED",
    payment: { id: asaasId, value: 131.33, billingType: "BOLETO", paymentDate: hojeIso },
  });

  const m5 = await novaMensalidade("2026-05");
  await gerarCobrancas(admin, cfg, { mensalidadeIds: [m5], pedidaPor: null, hoje });
  const c5 = (await cobrancasDe(m5))[0];

  const semToken = await avisar(pagamentoRecebido(c5.asaas_id));
  conferir("aviso sem token responde 401, não redireciona", semToken.status === 401, semToken.status);
  const tokenErrado = await avisar(pagamentoRecebido(c5.asaas_id), senha + "x");
  conferir("aviso com token errado responde 401", tokenErrado.status === 401, tokenErrado.status);
  const pagas5 = exigir(await admin.from("pagamentos").select("id").eq("mensalidade_id", m5));
  conferir("aviso recusado não grava nada", pagas5.length === 0, pagas5.length);

  const invalido = await avisar("isto não é json", senha);
  conferir("aviso com corpo inválido responde 200 (ignorado)", invalido.status === 200, invalido.status);
  const outroEvento = await avisar({ event: "PAYMENT_CREATED", payment: { id: c5.asaas_id } }, senha);
  conferir("outro evento responde 200 (ignorado)", outroEvento.status === 200, outroEvento.status);
  const desconhecida = await avisar(pagamentoRecebido("pay_nao_existe_verificacao"), senha);
  conferir("cobrança desconhecida responde 200", desconhecida.status === 200, desconhecida.status);

  const certo = await avisar(pagamentoRecebido(c5.asaas_id), senha);
  const p5 = exigir(await admin.from("pagamentos").select("forma").eq("mensalidade_id", m5).is("desfeito_em", null));
  conferir("aviso certo responde 200 e dá baixa 'asaas'", certo.status === 200 && p5.length === 1 && p5[0].forma === "asaas", {
    status: certo.status,
    baixas: p5.length,
  });
  const repetido = await avisar(pagamentoRecebido(c5.asaas_id), senha);
  const p5b = exigir(await admin.from("pagamentos").select("id").eq("mensalidade_id", m5));
  conferir("aviso repetido responde 200, ainda uma baixa só", repetido.status === 200 && p5b.length === 1, {
    status: repetido.status,
    baixas: p5b.length,
  });

  // A cobrança antiga (cancelada) é paga depois que a mensalidade ganhou uma
  // nova: a baixa vale e a nova, ainda aberta, é cancelada.
  const m6 = await novaMensalidade("2026-06");
  await gerarCobrancas(admin, cfg, { mensalidadeIds: [m6], pedidaPor: null, hoje });
  const antiga = (await cobrancasDe(m6))[0];
  await cancelarCobrancaAberta(admin, m6, cfg);
  await gerarCobrancas(admin, cfg, { mensalidadeIds: [m6], pedidaPor: null, hoje });
  const pagaAntiga = await avisar(pagamentoRecebido(antiga.asaas_id), senha);
  const c6 = await cobrancasDe(m6);
  const nova6 = c6.find((c) => c.asaas_id !== antiga.asaas_id);
  conferir(
    "pagamento da cobrança cancelada: baixa e a cobrança nova aberta é cancelada",
    pagaAntiga.status === 200 && nova6?.situacao === "cancelada" && c6.length === 2,
    { status: pagaAntiga.status, situacoes: c6.map((c) => c.situacao) },
  );

  // ------------------------------------------------------------ Etapa 10a
  // Modo de teste: só o celular de teste recebe cobrança (e WhatsApp).
  const alunaFora = await novaAluna("Aluna teste fora do modo de teste", cpfsTeste[0], "11900000152");
  const mFora = await novaMensalidade("2026-08", alunaFora);
  const comTeste = (celular: string) => ({ ...cfg, celularTeste: celular });
  const rFora = await gerarCobrancas(admin, comTeste("11900000151"), { mensalidadeIds: [mFora], pedidaPor: null, hoje });
  conferir(
    "modo de teste: pagador fora do teste não gera cobrança e conta em foraDoTeste",
    rFora.foraDoTeste === 1 && rFora.geradas === 0 && (await cobrancasDe(mFora)).length === 0,
    rFora,
  );
  const clienteFora = exigir(await admin.from("clientes_asaas").select("cpf").eq("cpf", cpfsTeste[0]));
  conferir("modo de teste: pagador fora do teste nem vira cliente no Asaas", clienteFora.length === 0, clienteFora.length);

  const alunaTeste = await novaAluna("Aluna teste do modo de teste", cpfsTeste[1], "11900000151");
  const mTeste = await novaMensalidade("2026-08", alunaTeste);
  const rTeste = await gerarCobrancas(admin, comTeste("11900000151"), { mensalidadeIds: [mTeste], pedidaPor: null, hoje });
  const salvo = exigir(await admin.from("clientes_asaas").select("asaas_id, telefone, notificacoes").eq("cpf", cpfsTeste[1]).single());
  type Notif = { event: string; scheduleOffset: number; enabled: boolean; whatsappEnabledForCustomer?: boolean; emailEnabledForCustomer: boolean; smsEnabledForCustomer: boolean; phoneCallEnabledForCustomer: boolean; emailEnabledForProvider: boolean; smsEnabledForProvider: boolean };
  const notifs = (await doAsaas<{ data: Notif[] }>(`/customers/${salvo.asaas_id}/notifications`)).data;
  const ligadas = notifs.filter((n) => n.enabled).map((n) => `${n.event}/${n.scheduleOffset}`).sort();
  const soWhatsapp = notifs.every(
    (n) =>
      !n.emailEnabledForCustomer && !n.smsEnabledForCustomer && !n.phoneCallEnabledForCustomer && !n.emailEnabledForProvider && !n.smsEnabledForProvider &&
      Boolean(n.whatsappEnabledForCustomer) === n.enabled,
  );
  conferir(
    "modo de teste: o celular de teste gera, e o cliente fica com as 3 notificações só por WhatsApp",
    rTeste.geradas === 1 &&
      salvo.notificacoes === true &&
      salvo.telefone === "11900000151" &&
      soWhatsapp &&
      JSON.stringify(ligadas) === JSON.stringify(["PAYMENT_CREATED/0", "PAYMENT_OVERDUE/0", "PAYMENT_RECEIVED/0"]),
    { rTeste, salvo: { telefone: salvo.telefone, notificacoes: salvo.notificacoes }, ligadas, soWhatsapp },
  );

  // Celular trocado na ficha: o cliente do Asaas recebe o novo antes da próxima cobrança.
  exigir(await admin.from("alunas").update({ whatsapp: "5511900000153" }).eq("id", alunaTeste));
  const mTeste2 = await novaMensalidade("2026-09", alunaTeste);
  const rTroca = await gerarCobrancas(admin, comTeste("11900000153"), { mensalidadeIds: [mTeste2], pedidaPor: null, hoje });
  const clienteAsaas = await doAsaas<{ mobilePhone: string | null }>(`/customers/${salvo.asaas_id}`);
  const salvo2 = exigir(await admin.from("clientes_asaas").select("telefone").eq("cpf", cpfsTeste[1]).single());
  conferir(
    "celular trocado: o cliente do Asaas recebe o celular novo",
    rTroca.geradas === 1 && clienteAsaas.mobilePhone === "11900000153" && salvo2.telefone === "11900000153",
    { geradas: rTroca.geradas, noAsaas: clienteAsaas.mobilePhone === "11900000153", noBanco: salvo2.telefone === "11900000153" },
  );

  // Saiu do modo de teste (sandbox sem celular de teste): as notificações
  // dela são desligadas no Asaas antes da próxima cobrança.
  const mTeste3 = await novaMensalidade("2026-10", alunaTeste);
  const rSemTeste = await gerarCobrancas(admin, cfg, { mensalidadeIds: [mTeste3], pedidaPor: null, hoje });
  const salvo3 = exigir(await admin.from("clientes_asaas").select("notificacoes").eq("cpf", cpfsTeste[1]).single());
  const notifs3 = (await doAsaas<{ data: Notif[] }>(`/customers/${salvo.asaas_id}/notifications`)).data;
  conferir(
    "fora do modo de teste: as notificações do cliente são desligadas no Asaas",
    rSemTeste.geradas === 1 && salvo3.notificacoes === false && notifs3.every((n) => !n.enabled && !n.whatsappEnabledForCustomer),
    { geradas: rSemTeste.geradas, notificacoes: salvo3.notificacoes, ligadas: notifs3.filter((n) => n.enabled).length },
  );

  // Lote: aluna inativa não entra; o botão da mensalidade dela gera. (O lote
  // roda em modo de teste: as alunas de demonstração ficam fora do teste.)
  const alunaInativa = await novaAluna("Aluna teste inativa", cpfsTeste[2], "11900000154", false);
  const mInativa = await novaMensalidade("2026-08", alunaInativa);
  const rLoteInativa = await gerarCobrancas(admin, comTeste("11900000154"), { pedidaPor: null, hoje });
  const semCobranca = (await cobrancasDe(mInativa)).length === 0;
  const rBotaoInativa = await gerarCobrancas(admin, comTeste("11900000154"), { mensalidadeIds: [mInativa], pedidaPor: null, hoje });
  conferir(
    "lote: aluna inativa não entra; o botão da mensalidade dela gera",
    rLoteInativa.geradas === 0 && semCobranca && rBotaoInativa.geradas === 1,
    { lote: rLoteInativa.geradas, botao: rBotaoInativa.geradas },
  );

  // Cursor: com orçamento 0, uma candidata por chamada, até proximo = null.
  const alunaCursor = await novaAluna("Aluna teste do cursor", cpfsTeste[3], "11900000155");
  const mCursor = [await novaMensalidade("2026-08", alunaCursor), await novaMensalidade("2026-09", alunaCursor)];
  let proximo: string | null = null;
  let chamadas = 0;
  let geradasCursor = 0;
  let umaPorChamada = true;
  do {
    const r = await gerarCobrancas(admin, comTeste("11900000155"), { pedidaPor: null, hoje, aPartirDe: proximo, orcamentoMs: 0 });
    const tentadas = r.geradas + r.semDados.length + r.falhas.length + r.foraDoTeste;
    if (r.proximo !== null && tentadas !== 1) umaPorChamada = false;
    geradasCursor += r.geradas;
    proximo = r.proximo;
    chamadas++;
  } while (proximo !== null && chamadas < 200);
  const abertasCursor = await Promise.all(mCursor.map(async (id) => (await cobrancasDe(id)).filter((c) => c.situacao === "aberta").length));
  conferir(
    "cursor: orcamentoMs 0 tenta uma por chamada e a última devolve proximo null",
    proximo === null && chamadas > 1 && umaPorChamada && geradasCursor === 2 && abertasCursor.every((n) => n === 1),
    { chamadas, geradasCursor, umaPorChamada, abertasCursor },
  );

  const rRepetida = await gerarCobrancas(admin, comTeste("11900000155"), { pedidaPor: null, hoje });
  conferir("rotina repetida no mesmo dia gera 0", rRepetida.geradas === 0 && rRepetida.proximo === null, {
    geradas: rRepetida.geradas,
    proximo: rRepetida.proximo,
  });

  // ------------------------------------------------------------ rota da rotina
  // Precisa de ROTINA_TOKEN no .env.local e do sistema rodando. O pedido
  // "certo" começa depois do último id possível: responde sem gerar nada (não
  // mexe nas alunas de demonstração).
  const rotaRotina = `${process.env.URL_DO_APP ?? "http://localhost:3010"}/api/rotina`;
  const senhaRotina = variavel("ROTINA_TOKEN");
  const chamarRotina = (corpo: string, token?: string) =>
    fetch(rotaRotina, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json", ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
      body: corpo,
    });
  conferir("rotina sem senha responde 401, não redireciona", (await chamarRotina("{}")).status === 401);
  conferir("rotina com senha errada responde 401", (await chamarRotina("{}", senhaRotina + "x")).status === 401);
  conferir("rotina com aPartirDe estranho responde 400", (await chamarRotina('{"aPartirDe":"abc"}', senhaRotina)).status === 400);
  conferir("rotina com JSON inválido responde 400", (await chamarRotina("isto não é json", senhaRotina)).status === 400);
  const fim = await chamarRotina('{"aPartirDe":"ffffffff-ffff-ffff-ffff-ffffffffffff"}', senhaRotina);
  const corpoFim = (await fim.json().catch(() => null)) as Record<string, unknown> | null;
  conferir(
    "rotina com a senha certa responde 200, só com números e proximo",
    fim.status === 200 &&
      JSON.stringify(corpoFim) === JSON.stringify({ geradas: 0, semDados: 0, falhas: 0, foraDoTeste: 0, proximo: null }),
    { status: fim.status, corpoFim },
  );
} finally {
  // Limpeza: remove no Asaas as cobranças de teste que ainda existam e apaga
  // o que foi criado no banco.
  if (mensalidades.length > 0) {
    const criadas = exigir(await admin.from("cobrancas").select("asaas_id").in("mensalidade_id", mensalidades));
    for (const c of criadas) await cancelarCobrancaAsaas(cfg, c.asaas_id).catch(() => {});
    exigir(await admin.from("pagamentos").delete().in("mensalidade_id", mensalidades));
    exigir(await admin.from("cobrancas").delete().in("mensalidade_id", mensalidades));
    exigir(await admin.from("mensalidades").delete().in("id", mensalidades));
  }
  if (alunaId) exigir(await admin.from("alunas").delete().eq("id", alunaId));
  if (outrasAlunas.length > 0) exigir(await admin.from("alunas").delete().in("id", outrasAlunas));
  exigir(await admin.from("clientes_asaas").delete().in("cpf", [cpfTeste, ...cpfsTeste]));
  if (fotos.length > 0) exigir(await admin.storage.from("comprovantes").remove(fotos));
}

console.log(`\n${falhas} falha(s)`);
if (falhas > 0) process.exitCode = 1;
