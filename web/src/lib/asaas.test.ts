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
  const cfg = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: "https://api.asaas.com/v3/", ASAAS_LIBERAR_TODOS: "sim" });
  assert.equal(cfg.chave, "$aact_x");
  assert.equal(cfg.sandbox, false);
  assert.equal(cfg.url, "https://api.asaas.com/v3");
});

test("configAsaas sem endereço ou sem chave avisa o nome da variável", () => {
  assert.throws(() => configAsaas({ ASAAS_API_KEY: "$aact_x" }), /ASAAS_URL/);
  assert.throws(() => configAsaas({ ASAAS_URL: sandbox }), /ASAAS_API_KEY/);
});

const producao = "https://api.asaas.com/v3";

test("configAsaas: conta real sem modo de teste nem liberação é recusada", () => {
  assert.throws(() => configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: producao }), /ASAAS_WHATSAPP_TESTE/);
  assert.throws(() => configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: producao, ASAAS_LIBERAR_TODOS: "SIM, talvez" }), /ASAAS_WHATSAPP_TESTE/);
});

test("configAsaas: conta real com celular de teste ou liberada", () => {
  const t = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: producao, ASAAS_WHATSAPP_TESTE: "+55 (11) 98452-1100" });
  assert.equal(t.celularTeste, "11984521100");
  assert.equal(t.liberado, false);
  const l = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: producao, ASAAS_LIBERAR_TODOS: "sim" });
  assert.equal(l.celularTeste, null);
  assert.equal(l.liberado, true);
});

test("configAsaas: sandbox sem variáveis continua como antes", () => {
  const s = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: sandbox });
  assert.equal(s.celularTeste, null);
  assert.equal(s.liberado, false);
});

test("configAsaas: celular de teste com zero antes do DDD é aceito; valor que não é celular é recusado", () => {
  const z = configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: producao, ASAAS_WHATSAPP_TESTE: "011 98452-1100" });
  assert.equal(z.celularTeste, "11984521100");
  for (const errado of ["sim", "1133334444", "98452-1100"]) {
    assert.throws(
      () => configAsaas({ ASAAS_API_KEY: "$aact_x", ASAAS_URL: producao, ASAAS_WHATSAPP_TESTE: errado }),
      { message: "ASAAS_WHATSAPP_TESTE não é um celular válido: use DDD + número, por exemplo 11984521100." },
      errado,
    );
  }
});
