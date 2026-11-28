import assert from "node:assert/strict";
import { test } from "node:test";
import { analisarBaixa, totaisPorPessoaEForma, type PagamentoAConferir } from "./conferencia.ts";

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
    valorMensalidade: 120,
    vencimento: new Date(2026, 10, 10),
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

// Paga em 05/11 ou 20/11 (vencimento 10/11), valor R$ 120,00, registrada em 20/11.
const conferir = (valorRecebido: number, pagoEm: Date, diaDoRegistro = new Date(2026, 10, 20)) =>
  analisarBaixa({ valorRecebido, pagoEm, diaDoRegistro, valorMensalidade: 120, vencimento: new Date(2026, 10, 10) });

test("paga no prazo com o valor certo: nada a apontar", () => {
  assert.deepEqual(conferir(120, new Date(2026, 10, 5), new Date(2026, 10, 5)), {
    devido: 120, diferenca: 0, multaNaoCobrada: false, diasAteRegistro: 0,
  });
});

test("paga com atraso e com a multa: devido inclui os 2%", () => {
  assert.deepEqual(conferir(122.4, new Date(2026, 10, 20)), { devido: 122.4, diferenca: 0, multaNaoCobrada: false, diasAteRegistro: 0 });
});

test("paga com atraso sem a multa: aponta multa não cobrada", () => {
  const analise = conferir(120, new Date(2026, 10, 20));
  assert.equal(analise.multaNaoCobrada, true);
  assert.equal(analise.diferenca, -2.4);
});

test("registrado bem menos do que o devido: diferença negativa", () => {
  assert.equal(conferir(12.24, new Date(2026, 10, 20)).diferenca, -110.16);
});

test("data do pagamento muito antes do registro: conta os dias", () => {
  assert.equal(conferir(120, new Date(2026, 10, 5)).diasAteRegistro, 15);
});
