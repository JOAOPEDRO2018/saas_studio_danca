import assert from "node:assert/strict";
import { test } from "node:test";
import { formasManuais, orientacaoDaForma, tamanhoMaximoFoto, validarBaixa, type EntradaBaixa } from "./baixa.ts";

const hoje = new Date(2026, 10, 20, 22, 0); // 20/11/2026 às 22h em Brasília
const certa: EntradaBaixa = { forma: "pix", valor: "122,40", pagoEm: "2026-11-20", temFoto: true, tamanhoFoto: 250_000 };

test("formas de baixa manual: dinheiro, Pix e cartão", () => {
  assert.deepEqual([...formasManuais], ["dinheiro", "pix", "cartao"]);
});

test("baixa completa, com valor digitado com vírgula", () => {
  assert.deepEqual(validarBaixa(certa, hoje), { erros: {}, valor: 122.4 });
});

test("valor com ponto também vale", () => {
  assert.equal(validarBaixa({ ...certa, valor: "120.5" }, hoje).valor, 120.5);
});

test("data de hoje é aceita mesmo tarde da noite", () => {
  assert.deepEqual(validarBaixa({ ...certa, pagoEm: "2026-11-20" }, hoje).erros, {});
});

test("data no futuro é recusada", () => {
  assert.deepEqual(validarBaixa({ ...certa, pagoEm: "2026-11-21" }, hoje).erros, {
    pagoEm: "A data do pagamento não pode ser no futuro.",
  });
});

test("data vazia ou inválida é recusada", () => {
  for (const pagoEm of ["", "2026-02-30", "ontem"]) {
    assert.deepEqual(validarBaixa({ ...certa, pagoEm }, hoje).erros, { pagoEm: "Informe a data do pagamento." }, pagoEm);
  }
});

test("forma fora das manuais é recusada", () => {
  for (const forma of ["asaas", ""]) {
    assert.deepEqual(validarBaixa({ ...certa, forma }, hoje).erros, { forma: "Escolha a forma de pagamento." }, forma);
  }
});

test("valor zero, negativo ou vazio é recusado", () => {
  for (const valor of ["0", "-5", "", "abc"]) {
    assert.deepEqual(validarBaixa({ ...certa, valor }, hoje).erros, { valor: "Informe o valor recebido." }, valor);
  }
});

test("sem foto não há baixa", () => {
  assert.deepEqual(validarBaixa({ ...certa, temFoto: false, tamanhoFoto: 0 }, hoje).erros, {
    foto: "Anexe a foto do comprovante.",
  });
});

test("foto acima de 2 MB é recusada", () => {
  assert.equal(tamanhoMaximoFoto, 2 * 1024 * 1024);
  assert.deepEqual(validarBaixa({ ...certa, tamanhoFoto: tamanhoMaximoFoto + 1 }, hoje).erros, {
    foto: "A foto ficou grande demais. Tire outra ou envie um print.",
  });
});

test("orientação da foto para cada forma", () => {
  assert.equal(orientacaoDaForma("pix"), "Anexe o print do comprovante do Pix.");
  assert.equal(orientacaoDaForma("cartao"), "Anexe a foto do recibo da maquininha.");
  assert.equal(
    orientacaoDaForma("dinheiro"),
    "Anexe a foto do recibo assinado pelo responsável. Sem recibo, fotografe o dinheiro recebido.",
  );
});
