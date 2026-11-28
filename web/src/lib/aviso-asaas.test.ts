import assert from "node:assert/strict";
import { test } from "node:test";
import { avisoNoSandbox, lerAviso, tokenConfere } from "./aviso-asaas.ts";

const senha = "senha-do-aviso-com-mais-de-32-caracteres-123";

test("tokenConfere: só a senha exata", () => {
  assert.equal(tokenConfere(senha, senha), true);
  assert.equal(tokenConfere(senha + "x", senha), false);
  assert.equal(tokenConfere("", senha), false);
  assert.equal(tokenConfere(null, senha), false);
});

test("tokenConfere: sem senha configurada, nada confere", () => {
  assert.equal(tokenConfere("", ""), false);
  assert.equal(tokenConfere(null, ""), false);
});

function aviso(evento: string, pagamento: Record<string, unknown>) {
  return {
    id: "evt_1",
    event: evento,
    payment: {
      id: "pay_123",
      value: 131.33,
      billingType: "BOLETO",
      paymentDate: "2026-11-28",
      clientPaymentDate: "2026-11-28",
      ...pagamento,
    },
  };
}

test("lerAviso: pagamento recebido de boleto ou Pix", () => {
  assert.deepEqual(lerAviso(aviso("PAYMENT_RECEIVED", {}), false), {
    asaasId: "pay_123",
    valor: 131.33,
    pagoEm: "2026-11-28",
  });
  assert.deepEqual(lerAviso(aviso("PAYMENT_RECEIVED", { billingType: "PIX", paymentDate: null }), false), {
    asaasId: "pay_123",
    valor: 131.33,
    pagoEm: "2026-11-28",
  });
});

test("lerAviso: outros eventos são ignorados", () => {
  assert.equal(lerAviso(aviso("PAYMENT_CREATED", {}), false), null);
  assert.equal(lerAviso(aviso("PAYMENT_CONFIRMED", {}), false), null);
});

test("lerAviso: recebido em dinheiro só vale no sandbox", () => {
  const dinheiro = aviso("PAYMENT_RECEIVED", { billingType: "RECEIVED_IN_CASH" });
  assert.equal(lerAviso(dinheiro, false), null);
  assert.deepEqual(lerAviso(dinheiro, true), { asaasId: "pay_123", valor: 131.33, pagoEm: "2026-11-28" });
});

test("lerAviso: formato inesperado vira null sem lançar erro", () => {
  assert.equal(lerAviso("x", false), null);
  assert.equal(lerAviso(null, false), null);
  assert.equal(lerAviso({ event: "PAYMENT_RECEIVED" }, false), null);
  assert.equal(lerAviso(aviso("PAYMENT_RECEIVED", { value: 0 }), false), null);
  assert.equal(lerAviso(aviso("PAYMENT_RECEIVED", { value: "131.33" }), false), null);
  assert.equal(lerAviso(aviso("PAYMENT_RECEIVED", { id: 5 }), false), null);
  assert.equal(lerAviso(aviso("PAYMENT_RECEIVED", { paymentDate: "28/11/2026", clientPaymentDate: null }), false), null);
});

test("avisoNoSandbox depende só do endereço, não da chave da API", () => {
  assert.equal(avisoNoSandbox({ ASAAS_URL: "https://api-sandbox.asaas.com/v3" }), true);
  assert.equal(avisoNoSandbox({ ASAAS_URL: "https://api.asaas.com/v3", ASAAS_API_KEY: "chave-quebrada" }), false);
  assert.equal(avisoNoSandbox({}), false);
});
