import assert from "node:assert/strict";
import { test } from "node:test";
import { ajustesDasNotificacoes, offsetVencida, type NotificacaoAsaas } from "./notificacoes.ts";

// A lista que o Asaas devolveu para um cliente novo no sandbox (05/12/2026).
const lista: NotificacaoAsaas[] = [
  ["n1", "PAYMENT_RECEIVED", 0],
  ["n2", "PAYMENT_OVERDUE", 0],
  ["n3", "PAYMENT_DUEDATE_WARNING", 10],
  ["n4", "PAYMENT_DUEDATE_WARNING", 0],
  ["n5", "PAYMENT_CREATED", 0],
  ["n6", "PAYMENT_UPDATED", 0],
  ["n7", "SEND_LINHA_DIGITAVEL", 0],
  ["n8", "PAYMENT_OVERDUE", 7],
].map(([id, event, scheduleOffset]) => ({ id: id as string, event: event as string, scheduleOffset: scheduleOffset as number, enabled: true }));

const outrosCanais = {
  emailEnabledForProvider: false,
  smsEnabledForProvider: false,
  emailEnabledForCustomer: false,
  smsEnabledForCustomer: false,
  phoneCallEnabledForCustomer: false,
};

test("offsetVencida é o aviso do dia em que a cobrança fica vencida", () => {
  assert.equal(offsetVencida, 0);
});

test("ajustesDasNotificacoes ligadas: só as 3 combinadas, só WhatsApp", () => {
  const ajustes = ajustesDasNotificacoes(lista, true);
  assert.equal(ajustes.length, 8);
  const ligadas = ajustes.filter((a) => a.enabled).map((a) => a.id).sort();
  assert.deepEqual(ligadas, ["n1", "n2", "n5"]);
  for (const a of ajustes) {
    assert.deepEqual(a, { id: a.id, enabled: a.enabled, ...outrosCanais, whatsappEnabledForCustomer: a.enabled });
  }
});

test("ajustesDasNotificacoes desligadas: todas enabled false e WhatsApp false", () => {
  for (const a of ajustesDasNotificacoes(lista, false)) {
    assert.deepEqual(a, { id: a.id, enabled: false, ...outrosCanais, whatsappEnabledForCustomer: false });
  }
});

test("ajustesDasNotificacoes: evento desconhecido fica desligado", () => {
  const [a] = ajustesDasNotificacoes([{ id: "x", event: "PAYMENT_REFUNDED", scheduleOffset: 0, enabled: true }], true);
  assert.equal(a.enabled, false);
  assert.equal(a.whatsappEnabledForCustomer, false);
});
