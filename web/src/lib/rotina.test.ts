import assert from "node:assert/strict";
import { test } from "node:test";
import { lerPedidoRotina } from "./rotina.ts";

const id = "3f2b8c1e-9a4d-4e7b-8c21-0d5e6f7a8b9c";

test("lerPedidoRotina: corpo vazio ou {} começa do início", () => {
  assert.deepEqual(lerPedidoRotina(undefined), { aPartirDe: null });
  assert.deepEqual(lerPedidoRotina(null), { aPartirDe: null });
  assert.deepEqual(lerPedidoRotina({}), { aPartirDe: null });
  assert.deepEqual(lerPedidoRotina({ aPartirDe: null }), { aPartirDe: null });
});

test("lerPedidoRotina: aPartirDe com id de mensalidade continua dali", () => {
  assert.deepEqual(lerPedidoRotina({ aPartirDe: id }), { aPartirDe: id });
});

test("lerPedidoRotina: formato estranho é recusado", () => {
  for (const corpo of ["abc", 123, [], [id], { aPartirDe: 5 }, { aPartirDe: "abc" }, { aPartirDe: `${id}' or 1=1` }]) {
    assert.equal(lerPedidoRotina(corpo), null, JSON.stringify(corpo));
  }
});
