import assert from "node:assert/strict";
import { test } from "node:test";
import { rodarRotina } from "./index.mjs";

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
