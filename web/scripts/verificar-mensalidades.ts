// Confere, no banco de verdade, as regras do supabase/05-mensalidades.sql:
// geração das mensalidades, travas da tabela pagamentos e o balde das fotos.
// Rode dentro da pasta web:  node --env-file=.env.local scripts/verificar-mensalidades.ts
// Usa a chave secreta (como uma rotina automática, sem pessoa logada). As
// regras por perfil (recepção x dona) são conferidas em
// supabase/testes/05-travas.sql, no SQL Editor. Os dados de teste são criados
// e apagados aqui; os registros que eles geram no log ficam, como no
// verificar-logs.ts.
import { createClient } from "@supabase/supabase-js";
import { diaEmBrasilia } from "../src/lib/fuso.ts";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

const opcoes = { auth: { persistSession: false } };
const admin = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_SECRET_KEY"), opcoes);
const anonimo = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_PUBLISHABLE_KEY"), opcoes);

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

// Data no formato do banco: "2026-11-28".
function textoDoDia(data: Date) {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}
const hojeBrasilia = diaEmBrasilia(new Date());
const hoje = textoDoDia(hojeBrasilia);
const amanha = textoDoDia(new Date(hojeBrasilia.getFullYear(), hojeBrasilia.getMonth(), hojeBrasilia.getDate() + 1));

// JPEG de 1x1 pixel, só para existir um arquivo no balde.
const jpegMinimo = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

const alunasCriadas: string[] = [];
const fotos: string[] = [];

async function novaAluna(nome: string, dia: number, cobrarDesde: string, ativa = true) {
  const aluna = exigir(
    await admin
      .from("alunas")
      .insert({ nome, whatsapp: "5511900000000", dia_vencimento: dia, valor_mensalidade: 120, ativa, cobrar_desde: cobrarDesde })
      .select("id")
      .single(),
  );
  alunasCriadas.push(aluna.id);
  return aluna.id as string;
}

async function gerar(alunaId: string, pHoje: string) {
  return exigir(await admin.rpc("gerar_mensalidades", { p_aluna: alunaId, p_hoje: pHoje })) as number;
}

async function subirFoto(pagamentoId: string, conteudo: Buffer = jpegMinimo) {
  const caminho = `teste-verificacao/${pagamentoId}.jpg`;
  exigir(await admin.storage.from("comprovantes").upload(caminho, conteudo, { contentType: "image/jpeg" }));
  fotos.push(caminho);
  return caminho;
}

async function pagaEm(mensalidadeId: string) {
  return exigir(await admin.from("mensalidades").select("paga_em").eq("id", mensalidadeId).single()).paga_em as string | null;
}

// Para antes de criar qualquer coisa se o 05-mensalidades.sql ainda não foi rodado.
exigir(await admin.from("pagamentos").select("id").limit(1));
const membro = exigir(await admin.from("equipe").select("user_id").limit(1).single());

try {
  // Geração: sempre com p_aluna, para não mexer nas outras alunas do banco.
  const entrouDepois = await novaAluna("Teste mensalidade A", 10, "2026-11-20");
  conferir("entrou em 20/11 com vencimento dia 10: novembro não é gerado", (await gerar(entrouDepois, "2026-11-20")) === 0);

  const venceNoDia = await novaAluna("Teste mensalidade B", 20, "2026-11-20");
  conferir("entrou em 20/11 com vencimento dia 20: novembro é gerado", (await gerar(venceNoDia, "2026-11-20")) === 1);

  const entrouAntes = await novaAluna("Teste mensalidade C", 10, "2026-11-05");
  conferir("entrou em 05/11 com vencimento dia 10: novembro é gerado", (await gerar(entrouAntes, "2026-11-20")) === 1);
  const mensalidade = exigir(
    await admin.from("mensalidades").select("id, referencia, vencimento, valor").eq("aluna_id", entrouAntes).single(),
  );
  conferir(
    "a mensalidade gerada é 2026-11, vence em 10/11 e tem o valor do cadastro",
    mensalidade.referencia === "2026-11" && mensalidade.vencimento === "2026-11-10" && Number(mensalidade.valor) === 120,
    mensalidade,
  );
  conferir("rodar de novo não duplica", (await gerar(entrouAntes, "2026-11-20")) === 0);

  const inativa = await novaAluna("Teste mensalidade inativa", 10, "2026-11-01", false);
  conferir("aluna inativa não ganha mensalidade", (await gerar(inativa, "2026-11-20")) === 0);

  // Reativação: volta a cobrar a partir de hoje.
  const reativada = await novaAluna("Teste mensalidade reativada", 10, "2026-01-01");
  exigir(await admin.from("alunas").update({ ativa: false }).eq("id", reativada));
  exigir(await admin.from("alunas").update({ ativa: true }).eq("id", reativada));
  const cobrarDesde = exigir(await admin.from("alunas").select("cobrar_desde").eq("id", reativada).single()).cobrar_desde;
  conferir(`reativar a aluna muda o "cobrar desde" para hoje (${hoje})`, cobrarDesde === hoje, cobrarDesde);

  // Ninguém apaga a aluna e leva junto as mensalidades em aberto.
  const apagar = await admin.from("alunas").delete().eq("id", venceNoDia);
  conferir("apagar aluna que tem mensalidade é recusado (23503)", apagar.error?.code === "23503", apagar.error);

  // Pagamentos. Cada baixa tem a sua foto, com o id da baixa no nome.
  const base = { mensalidade_id: mensalidade.id, forma: "dinheiro", valor_recebido: 122.4, registrado_por: membro.user_id };
  const baixa = (id: string, campos: Record<string, unknown>) => admin.from("pagamentos").insert({ id, ...base, ...campos });

  let id = crypto.randomUUID();
  let r = await baixa(id, { pago_em: hoje, comprovante: `teste-verificacao/${id}.jpg` });
  conferir("baixa manual com foto que não está no balde é recusada", !!r.error, r.error);

  id = crypto.randomUUID();
  r = await baixa(id, { pago_em: hoje, comprovante: await subirFoto(id, Buffer.alloc(0)) });
  conferir("baixa com arquivo vazio no lugar da foto é recusada", !!r.error, r.error);

  const outra = crypto.randomUUID();
  const fotoDeOutra = await subirFoto(outra);
  r = await baixa(crypto.randomUUID(), { pago_em: hoje, comprovante: fotoDeOutra });
  conferir("baixa com a foto de outra baixa é recusada", !!r.error, r.error);

  id = crypto.randomUUID();
  const foto = await subirFoto(id);
  r = await baixa(id, { pago_em: amanha, comprovante: foto });
  conferir("data do pagamento no futuro (amanhã em Brasília) é recusada", !!r.error, r.error);

  const primeiro = await baixa(id, { pago_em: hoje, comprovante: foto }).select("id").single();
  conferir("baixa com foto e data de hoje é aceita", !primeiro.error, primeiro.error);
  conferir("a mensalidade passa a constar paga com a data do pagamento", (await pagaEm(mensalidade.id)) === hoje);

  const segunda = crypto.randomUUID();
  r = await baixa(segunda, { pago_em: hoje, comprovante: await subirFoto(segunda) });
  conferir("segunda baixa na mesma mensalidade é recusada (23505)", r.error?.code === "23505", r.error);

  const pagamentoId = primeiro.data!.id;
  r = await admin.from("pagamentos").update({ valor_recebido: 50 }).eq("id", pagamentoId);
  conferir("ninguém altera o valor recebido de uma baixa", !!r.error, r.error);

  r = await admin.from("pagamentos").update({ desfeito_em: new Date().toISOString() }).eq("id", pagamentoId);
  conferir("desfazer sem motivo é recusado", !!r.error, r.error);

  r = await admin
    .from("pagamentos")
    .update({ desfeito_em: new Date().toISOString(), motivo_desfeito: "Teste: baixa na aluna errada" })
    .eq("id", pagamentoId);
  conferir("desfazer com motivo é aceito", !r.error, r.error);
  conferir("desfeita a baixa, a mensalidade volta a não estar paga", (await pagaEm(mensalidade.id)) === null);

  r = await admin.from("pagamentos").update({ conferido_em: new Date().toISOString() }).eq("id", pagamentoId);
  conferir("baixa desfeita não pode ser conferida", !!r.error, r.error);

  const nova = crypto.randomUUID();
  r = await baixa(nova, { forma: "pix", pago_em: hoje, comprovante: await subirFoto(nova) });
  conferir("depois de desfeita, uma nova baixa é aceita", !r.error, r.error);
  conferir("e a mensalidade volta a constar paga", (await pagaEm(mensalidade.id)) === hoje);

  // Sem login: nada aparece.
  const semLoginPagamentos = await anonimo.from("pagamentos").select("id");
  conferir("sem login não lê pagamentos", !!semLoginPagamentos.error || semLoginPagamentos.data.length === 0, semLoginPagamentos.data?.length);
  const semLoginMensalidades = await anonimo.from("mensalidades").select("id");
  conferir("sem login não lê mensalidades", !!semLoginMensalidades.error || semLoginMensalidades.data.length === 0, semLoginMensalidades.data?.length);
  const semLoginFoto = await anonimo.storage.from("comprovantes").download(foto);
  conferir("sem login não baixa a foto do comprovante", !!semLoginFoto.error);

  // Log.
  const logs = exigir(
    await admin.from("logs").select("acao, descricao").eq("tabela", "pagamentos").eq("descricao", "Teste mensalidade C, 2026-11"),
  );
  conferir("a baixa aparece no log como 'Teste mensalidade C, 2026-11'", logs.some((l) => l.acao === "criou"), logs);
} finally {
  // Limpeza: pagamentos, depois mensalidades, depois alunas (o banco não deixa
  // apagar quem ainda tem algo ligado).
  if (alunasCriadas.length > 0) {
    const mensalidades = exigir(await admin.from("mensalidades").select("id").in("aluna_id", alunasCriadas));
    const ids = mensalidades.map((m) => m.id);
    if (ids.length > 0) exigir(await admin.from("pagamentos").delete().in("mensalidade_id", ids));
    if (ids.length > 0) exigir(await admin.from("mensalidades").delete().in("id", ids));
    exigir(await admin.from("alunas").delete().in("id", alunasCriadas));
  }
  if (fotos.length > 0) exigir(await admin.storage.from("comprovantes").remove(fotos));
}

console.log(falhas === 0 ? "\n0 falhas" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
