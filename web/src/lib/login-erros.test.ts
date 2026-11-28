import assert from "node:assert/strict";
import { test } from "node:test";
import { mensagemDeErroDoLogin } from "./login-erros.ts";

test("senha errada ou e-mail inexistente: a mesma mensagem, sem revelar qual dos dois", () => {
  assert.equal(mensagemDeErroDoLogin("invalid_credentials"), "E-mail ou senha incorretos.");
});

test("banco fora do ar (sem código de erro): não culpa a senha", () => {
  assert.equal(mensagemDeErroDoLogin(undefined), "Não foi possível entrar agora. Tente de novo em instantes.");
});

test("outros problemas, como muitas tentativas seguidas: não culpa a senha", () => {
  assert.equal(mensagemDeErroDoLogin("over_request_rate_limit"), "Não foi possível entrar agora. Tente de novo em instantes.");
});
