import assert from "node:assert/strict";
import { test } from "node:test";
import { bomCsv, celulaCsv, linhaCsv } from "./csv.ts";

test("célula simples fica como está", () => {
  assert.equal(celulaCsv("Ana Lima"), "Ana Lima");
});

test("célula com ; aspas e quebra vira uma célula só", () => {
  assert.equal(celulaCsv('a;b "c"\nd'), '"a;b ""c""\nd"');
});

test("célula que parece fórmula ganha apóstrofo", () => {
  for (const v of ["=1+1", "+5", "-2", "@x", "\tx", "\rx"]) assert.ok(celulaCsv(v).replace(/^"/, "").startsWith("'"), v);
  assert.equal(celulaCsv("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
});

test("linha separa por ; e termina em CRLF", () => {
  assert.equal(linhaCsv(["a", "b;c"]), 'a;"b;c"\r\n');
});

test("BOM do UTF-8 para o Excel reconhecer os acentos", () => {
  assert.equal(bomCsv, "﻿");
});
