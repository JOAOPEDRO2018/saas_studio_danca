import assert from "node:assert/strict";
import { test } from "node:test";
import { mensagemDoErroDeSenha, validarTrocaDeSenha } from "./senha.ts";

const ok = { novaSenha: "abcdefgh", repetir: "abcdefgh", senhaAtual: "x" };

test("senha válida: sem erros", () => assert.deepEqual(validarTrocaDeSenha(ok), {}));

test("senha com 7 caracteres", () =>
  assert.equal(
    validarTrocaDeSenha({ ...ok, novaSenha: "abcdefg", repetir: "abcdefg" }).novaSenha,
    "A senha precisa ter pelo menos 8 caracteres.",
  ));

test("senhas diferentes", () =>
  assert.equal(validarTrocaDeSenha({ ...ok, repetir: "abcdefgX" }).repetir, "As senhas não são iguais."));

test("sem a senha atual", () =>
  assert.equal(validarTrocaDeSenha({ ...ok, senhaAtual: "" }).senhaAtual, "Informe a sua senha atual."));

test("validarTrocaDeSenha não apara espaços", () => {
  // " abcdefg" tem 8 caracteres contando o espaço: vale. E "abcdefgh " é diferente de "abcdefgh".
  assert.deepEqual(validarTrocaDeSenha({ ...ok, novaSenha: " abcdefg", repetir: " abcdefg" }), {});
  assert.equal(validarTrocaDeSenha({ ...ok, repetir: "abcdefgh " }).repetir, "As senhas não são iguais.");
});

test("senha acima de 72 bytes", () => {
  const longa = "é".repeat(37); // 37 caracteres, 74 bytes
  assert.equal(
    validarTrocaDeSenha({ ...ok, novaSenha: longa, repetir: longa }).novaSenha,
    "A senha pode ter no máximo 72 caracteres (sem acento).",
  );
});

test("erro do Supabase traduzido", () => {
  assert.equal(mensagemDoErroDeSenha("same_password"), "A senha nova precisa ser diferente da atual.");
  assert.equal(mensagemDoErroDeSenha("weak_password"), "Senha fraca demais. Use uma senha mais longa, com letras e números.");
  assert.equal(mensagemDoErroDeSenha(undefined), "Não foi possível trocar a senha agora. Tente de novo em instantes.");
});
