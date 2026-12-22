import assert from "node:assert/strict";
import { test } from "node:test";
import { casarLinksDasFotos, diferencasDeContagem, lerPedidoBackup, proximoPedido, tabelasDoBackup } from "./backup.ts";

const umUuid = "4fc7a463-9ba7-4c56-823f-8e9dd90bb6c5";

test("pedido vazio começa pela primeira tabela", () => {
  assert.deepEqual(lerPedidoBackup(undefined), { tabela: "turmas", aPartirDe: null });
  assert.deepEqual(lerPedidoBackup({}), { tabela: "turmas", aPartirDe: null });
});

test("recusa tabela desconhecida, cursor em tabela inteira e cursor fora do formato", () => {
  assert.equal(lerPedidoBackup({ tabela: "auth.users" }), null);
  assert.equal(lerPedidoBackup({ tabela: "constructor" }), null);
  assert.equal(lerPedidoBackup({ tabela: "clientes_asaas", aPartirDe: "52998224725" }), null);
  assert.equal(lerPedidoBackup({ tabela: "equipe", aPartirDe: umUuid }), null);
  assert.equal(lerPedidoBackup({ tabela: "logs", aPartirDe: "abc" }), null);
  assert.equal(lerPedidoBackup({ tabela: "logs", aPartirDe: 1500 }), null);
  assert.equal(lerPedidoBackup({ tabela: "alunas", aPartirDe: "1" }), null);
  assert.equal(lerPedidoBackup("texto"), null);
  assert.equal(lerPedidoBackup([]), null);
});

test("aceita cursor numérico em logs e uuid em alunas e nas fotos", () => {
  assert.deepEqual(lerPedidoBackup({ tabela: "logs", aPartirDe: "1500" }), { tabela: "logs", aPartirDe: "1500" });
  assert.deepEqual(lerPedidoBackup({ tabela: "alunas", aPartirDe: umUuid }), { tabela: "alunas", aPartirDe: umUuid });
  assert.deepEqual(lerPedidoBackup({ tabela: "comprovantes", aPartirDe: umUuid }), { tabela: "comprovantes", aPartirDe: umUuid });
  assert.deepEqual(lerPedidoBackup({ tabela: "matriculas", aPartirDe: null }), { tabela: "matriculas", aPartirDe: null });
});

test("parte cheia continua na mesma tabela; incompleta passa para a próxima; fim depois das fotos", () => {
  assert.deepEqual(proximoPedido("logs", "1500", true), { tabela: "logs", aPartirDe: "1500" });
  assert.deepEqual(proximoPedido("logs", "1500", false), { tabela: "comprovantes", aPartirDe: null });
  assert.deepEqual(proximoPedido("mensalidades", null, false), { tabela: "equipe", aPartirDe: null });
  assert.deepEqual(proximoPedido("comprovantes", umUuid, true), { tabela: "comprovantes", aPartirDe: umUuid });
  assert.equal(proximoPedido("comprovantes", null, false), null);
});

test("tabela inteira (sem cursor) nunca continua na mesma tabela", () => {
  assert.deepEqual(proximoPedido("clientes_asaas", null, true), { tabela: "cobrancas", aPartirDe: null });
});

test("ordem das tabelas segue as chaves estrangeiras", () => {
  assert.deepEqual(tabelasDoBackup.map((t) => t.nome), [
    "turmas", "alunas", "matriculas", "mensalidades", "equipe", "pagamentos", "clientes_asaas", "cobrancas", "logs", "comprovantes",
  ]);
});

test("tabela inteira é lida numa ordem fixa (a chave primária), para a leitura de 1000 em 1000 não repetir nem pular linha", () => {
  const ordens = Object.fromEntries(tabelasDoBackup.filter((t) => !t.chave).map((t) => [t.nome, t.ordem]));
  assert.deepEqual(ordens, { matriculas: ["aluna_id", "turma_id"], equipe: ["user_id"], clientes_asaas: ["cpf"] });
});

test("links das fotos casam pelo caminho, não pela posição na lista", () => {
  const casados = casarLinksDasFotos(["2026/12/a.jpg", "2026/12/b.jpg"], [
    { path: "2026/12/b.jpg", signedUrl: "https://x/b", error: null },
    { path: "2026/12/a.jpg", signedUrl: "https://x/a", error: null },
  ]);
  assert.deepEqual(casados, [
    { caminho: "2026/12/a.jpg", url: "https://x/a" },
    { caminho: "2026/12/b.jpg", url: "https://x/b" },
  ]);
});

test("foto sem link (ou com erro) faz o casamento falhar (null)", () => {
  assert.equal(casarLinksDasFotos(["a.jpg", "b.jpg"], [{ path: "a.jpg", signedUrl: "https://x/a", error: null }]), null);
  assert.equal(casarLinksDasFotos(["a.jpg"], [{ path: "a.jpg", signedUrl: "", error: "Object not found" }]), null);
  assert.equal(casarLinksDasFotos(["a.jpg"], [{ path: null, signedUrl: "https://x/a", error: null }]), null);
});

test("contagens da carga conferidas com o pronto.json: devolve as tabelas que não batem", () => {
  const esperadas = { turmas: 5, alunas: 8, logs: 1197 };
  assert.deepEqual(diferencasDeContagem({ turmas: 5, alunas: 8, logs: 1197 }, esperadas, ["turmas", "alunas", "logs"]), []);
  // parte faltando (cópia baixada pela metade) e parte velha sobrando
  assert.deepEqual(diferencasDeContagem({ turmas: 5, alunas: 8, logs: 197 }, esperadas, ["turmas", "alunas", "logs"]), ["logs"]);
  assert.deepEqual(diferencasDeContagem({ turmas: 6, alunas: 8, logs: 1197 }, esperadas, ["turmas", "alunas", "logs"]), ["turmas"]);
  // tabela sem contagem no pronto.json também não bate
  assert.deepEqual(diferencasDeContagem({ turmas: 5, cobrancas: 0 }, { turmas: 5 }, ["turmas", "cobrancas"]), ["cobrancas"]);
});
