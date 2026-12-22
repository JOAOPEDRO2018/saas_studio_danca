import assert from "node:assert/strict";
import { test } from "node:test";
import { handler, regiaoDoBalde, rodarBackup, rodarRotina } from "./index.mjs";

// "fetch" falso: devolve as respostas em ordem e guarda os pedidos.
function buscarFalso(respostas) {
  const pedidos = [];
  const buscar = async (url, init) => {
    pedidos.push({ url, init });
    const r = respostas[pedidos.length - 1];
    return { ok: r.status === 200, status: r.status, json: async () => r.corpo };
  };
  return { buscar, pedidos };
}

// A primeira chamada (sem aPartirDe) também gera as mensalidades do mês (Etapa 10b).
const parte = (geradas, proximo, mensalidadesCriadas = 0) => ({
  status: 200,
  corpo: { mensalidadesCriadas, geradas, semDados: 1, falhas: 0, foraDoTeste: 2, proximo },
});
const base = { url: "https://exemplo/api/rotina", token: "senha" };

test("repassa proximo até vir null e soma os totais", async () => {
  const { buscar, pedidos } = buscarFalso([parte(1, "a", 3), parte(2, "b"), parte(0, null)]);
  const r = await rodarRotina({ ...base, buscar });
  assert.deepEqual(r, { chamadas: 3, mensalidadesCriadas: 3, geradas: 3, semDados: 3, falhas: 0, foraDoTeste: 6 });
  assert.deepEqual(pedidos.map((p) => JSON.parse(p.init.body)), [{}, { aPartirDe: "a" }, { aPartirDe: "b" }]);
  assert.equal(pedidos[0].init.headers.Authorization, "Bearer senha");
  assert.equal(pedidos[0].init.method, "POST");
});

test("resposta diferente de 200 é falha da rotina", async () => {
  const { buscar } = buscarFalso([parte(1, "a"), { status: 500, corpo: null }]);
  await assert.rejects(rodarRotina({ ...base, buscar }), { message: "Rotina respondeu 500" });
});

test("limite de chamadas sem terminar é falha", async () => {
  const { buscar, pedidos } = buscarFalso(Array.from({ length: 12 }, (_, i) => parte(0, `p${i}`)));
  await assert.rejects(rodarRotina({ ...base, buscar }), { message: "Rotina não terminou em 12 chamadas" });
  assert.equal(pedidos.length, 12);
});

test("sem endereço ou sem senha não chama nada", async () => {
  const { buscar, pedidos } = buscarFalso([parte(0, null)]);
  await assert.rejects(rodarRotina({ url: "", token: "senha", buscar }), /ROTINA_URL/);
  await assert.rejects(rodarRotina({ url: base.url, token: undefined, buscar }), /ROTINA_TOKEN/);
  assert.equal(pedidos.length, 0);
});

test("resposta sem mensalidadesCriadas (sistema ainda não atualizado) soma 0", async () => {
  const { buscar } = buscarFalso([{ status: 200, corpo: { geradas: 1, semDados: 0, falhas: 0, foraDoTeste: 0, proximo: null } }]);
  const r = await rodarRotina({ ...base, buscar });
  assert.equal(r.mensalidadesCriadas, 0);
  assert.equal(r.geradas, 1);
});

// ---------------------------------------------------------------- backup (Etapa 10b)

// S3 falso: guarda cada arquivo num Map, na ordem em que foi gravado.
function s3Falso(existentes = []) {
  const arquivos = new Map(existentes.map((chave) => [chave, "antiga"]));
  const ordem = [];
  return {
    arquivos,
    ordem,
    gravar: async (chave, corpo, tipo) => { arquivos.set(chave, { corpo, tipo }); ordem.push(chave); },
    existe: async (chave) => arquivos.has(chave),
  };
}

// Servidor falso do backup: POST devolve as partes em ordem; GET de foto devolve bytes.
function servidorBackup(partes, { fotoFalha = false } = {}) {
  const pedidos = [];
  const buscar = async (url, init) => {
    if (!init) {
      pedidos.push({ foto: url });
      return { ok: !fotoFalha, status: fotoFalha ? 403 : 200, headers: new Map([["content-type", "image/jpeg"]]), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    }
    pedidos.push({ url, init });
    const r = partes.shift();
    return { ok: r.status === 200, status: r.status, json: async () => r.corpo };
  };
  return { buscar, pedidos };
}

const ok = (corpo) => ({ status: 200, corpo });
const baseBackup = { url: "https://exemplo/api/backup", token: "senha-backup", data: "2026-12-20" };
const partesNormais = () => [
  ok({ tabela: "turmas", linhas: [{ id: "t1" }], proximo: { tabela: "logs", aPartirDe: null } }),
  ok({ tabela: "logs", linhas: [{ id: 1 }, { id: 2 }], proximo: { tabela: "logs", aPartirDe: "2" } }),
  ok({ tabela: "logs", linhas: [{ id: 3 }], proximo: { tabela: "comprovantes", aPartirDe: null } }),
  ok({ tabela: "comprovantes", arquivos: [{ caminho: "a/1.jpg", url: "https://f/1" }, { caminho: "a/2.jpg", url: "https://f/2" }], proximo: null }),
];

test("backup grava uma parte por arquivo, só as fotos novas e o pronto.json por último", async () => {
  const s3 = s3Falso(["comprovantes/a/1.jpg"]);
  const { buscar, pedidos } = servidorBackup(partesNormais());
  const r = await rodarBackup({ ...baseBackup, s3, buscar });
  assert.deepEqual(s3.ordem, [
    "semanal/2026-12-20/turmas/0001.json",
    "semanal/2026-12-20/logs/0001.json",
    "semanal/2026-12-20/logs/0002.json",
    "comprovantes/a/2.jpg",
    "semanal/2026-12-20/pronto.json",
  ]);
  assert.deepEqual(JSON.parse(s3.arquivos.get("semanal/2026-12-20/logs/0001.json").corpo), [{ id: 1 }, { id: 2 }]);
  assert.equal(s3.arquivos.get("semanal/2026-12-20/logs/0001.json").tipo, "application/json");
  assert.deepEqual(r, { partes: 4, turmas: 1, logs: 3, comprovantes: 2, fotosNovas: 1 });
  const pronto = JSON.parse(s3.arquivos.get("semanal/2026-12-20/pronto.json").corpo);
  assert.deepEqual(pronto.contagens, { turmas: 1, logs: 3, comprovantes: 2 });
  assert.ok(!Number.isNaN(Date.parse(pronto.inicio)));
  assert.deepEqual(pedidos.filter((p) => p.foto).map((p) => p.foto), ["https://f/2"]);
});

test("backup repassa o proximo como corpo e manda a senha do backup", async () => {
  const { buscar, pedidos } = servidorBackup(partesNormais());
  await rodarBackup({ ...baseBackup, s3: s3Falso(), buscar });
  const posts = pedidos.filter((p) => p.init);
  assert.deepEqual(posts.map((p) => JSON.parse(p.init.body)), [{}, { tabela: "logs", aPartirDe: null }, { tabela: "logs", aPartirDe: "2" }, { tabela: "comprovantes", aPartirDe: null }]);
  assert.equal(posts[0].init.headers.Authorization, "Bearer senha-backup");
  assert.equal(posts[0].init.method, "POST");
});

test("resposta diferente de 200 é falha, e o pronto.json não é gravado", async () => {
  const s3 = s3Falso();
  const partes = partesNormais();
  partes[2] = { status: 500, corpo: null };
  const { buscar } = servidorBackup(partes);
  await assert.rejects(rodarBackup({ ...baseBackup, s3, buscar }), { message: "Backup respondeu 500" });
  assert.ok(![...s3.arquivos.keys()].some((k) => k.endsWith("pronto.json")));
});

test("foto que não baixa é falha do backup", async () => {
  const s3 = s3Falso();
  const { buscar } = servidorBackup(partesNormais(), { fotoFalha: true });
  await assert.rejects(rodarBackup({ ...baseBackup, s3, buscar }), { message: "Foto do comprovante não baixou (403)" });
  assert.ok(![...s3.arquivos.keys()].some((k) => k.endsWith("pronto.json")));
});

test("limite de chamadas sem terminar é falha", async () => {
  const partes = Array.from({ length: 3 }, () => ok({ tabela: "logs", linhas: [], proximo: { tabela: "logs", aPartirDe: "9" } }));
  const { buscar } = servidorBackup(partes);
  await assert.rejects(rodarBackup({ ...baseBackup, s3: s3Falso(), buscar, maxChamadas: 3 }), { message: "Backup não terminou em 3 chamadas" });
});

test("backup sem endereço, senha ou data não chama nada", async () => {
  const { buscar, pedidos } = servidorBackup(partesNormais());
  await assert.rejects(rodarBackup({ ...baseBackup, url: "", s3: s3Falso(), buscar }), /BACKUP_URL/);
  await assert.rejects(rodarBackup({ ...baseBackup, token: undefined, s3: s3Falso(), buscar }), /BACKUP_TOKEN/);
  await assert.rejects(rodarBackup({ ...baseBackup, data: "20/12/2026", s3: s3Falso(), buscar }), /data/);
  assert.equal(pedidos.length, 0);
});

test("handler: tarefa desconhecida e backup sem balde falham antes de chamar o sistema", async () => {
  await assert.rejects(handler({ tarefa: "x" }), { message: "Tarefa desconhecida: x" });
  const antes = { ...process.env };
  process.env.BACKUP_URL = "https://exemplo/api/backup";
  process.env.BACKUP_TOKEN = "senha";
  delete process.env.BACKUP_BALDE;
  try {
    await assert.rejects(handler({ tarefa: "backup" }), /BACKUP_BALDE/);
  } finally {
    process.env = antes;
  }
});

test("balde do backup fica em São Paulo, salvo se BACKUP_REGIAO disser outra região", () => {
  assert.equal(regiaoDoBalde({}), "sa-east-1");
  assert.equal(regiaoDoBalde({ BACKUP_REGIAO: "" }), "sa-east-1");
  assert.equal(regiaoDoBalde({ BACKUP_REGIAO: " us-east-2 " }), "us-east-2");
});
