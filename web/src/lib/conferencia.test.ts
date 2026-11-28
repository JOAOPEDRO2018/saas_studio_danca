import assert from "node:assert/strict";
import { test } from "node:test";
import { totaisPorPessoaEForma, type PagamentoAConferir } from "./conferencia.ts";

function baixa(registradoPor: string, forma: PagamentoAConferir["forma"], valorRecebido: number): PagamentoAConferir {
  return {
    id: `${registradoPor}-${forma}-${valorRecebido}`,
    mensalidadeId: "m1",
    alunaNome: "Aluna",
    referencia: "2026-11",
    forma,
    valorRecebido,
    pagoEm: new Date(2026, 10, 20),
    registradoPor,
    registradoEm: new Date(2026, 10, 20, 15, 0),
    comprovante: "2026/11/x.jpg",
  };
}

test("totais por pessoa e por forma, para a dona saber quanto cada uma deve ter entregue", () => {
  const lista = [baixa("Bia", "cartao", 85), baixa("Ana", "dinheiro", 120), baixa("Ana", "pix", 100), baixa("Ana", "dinheiro", 122.4)];
  assert.deepEqual(totaisPorPessoaEForma(lista), [
    { pessoa: "Ana", forma: "dinheiro", quantidade: 2, total: 242.4 },
    { pessoa: "Ana", forma: "pix", quantidade: 1, total: 100 },
    { pessoa: "Bia", forma: "cartao", quantidade: 1, total: 85 },
  ]);
});

test("sem baixas a conferir, sem totais", () => {
  assert.deepEqual(totaisPorPessoaEForma([]), []);
});

test("soma sem erro de centavos", () => {
  const lista = [baixa("Ana", "dinheiro", 0.1), baixa("Ana", "dinheiro", 0.2)];
  assert.equal(totaisPorPessoaEForma(lista)[0].total, 0.3);
});
