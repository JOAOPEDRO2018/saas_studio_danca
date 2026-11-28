import assert from "node:assert/strict";
import { test } from "node:test";
import { configAsaas } from "./asaas.ts";

const sandbox = "https://api-sandbox.asaas.com/v3";
const mensagemCortada = "A chave do Asaas chegou cortada. No arquivo .env, escreva \\$aact_... (com a barra antes do $).";

test("configAsaas recusa chave cortada e tira a barra", () => {
  const cfg = configAsaas({ ASAAS_API_KEY: "\\$aact_x", ASAAS_URL: sandbox });
  assert.equal(cfg.chave, "$aact_x");
  assert.equal(cfg.sandbox, true);
  assert.equal(cfg.url, sandbox);
  assert.throws(() => configAsaas({ ASAAS_API_KEY: "_x", ASAAS_URL: sandbox }), { message: mensagemCortada });
});

test("configAsaas aceita a chave sem barra (variável do console da AWS) e reconhece produção", () => {
  const cfg = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: "https://api.asaas.com/v3/" });
  assert.equal(cfg.chave, "$aact_x");
  assert.equal(cfg.sandbox, false);
  assert.equal(cfg.url, "https://api.asaas.com/v3");
});

test("configAsaas sem endereço ou sem chave avisa o nome da variável", () => {
  assert.throws(() => configAsaas({ ASAAS_API_KEY: "$aact_x" }), /ASAAS_URL/);
  assert.throws(() => configAsaas({ ASAAS_URL: sandbox }), /ASAAS_API_KEY/);
});
