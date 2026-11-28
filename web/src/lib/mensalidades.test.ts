import assert from "node:assert/strict";
import { test } from "node:test";
import type { Mensalidade } from "./dados.ts";
import { taxaMulta, valorComMulta } from "./mensalidades.ts";

function mensalidade(campos: Partial<Mensalidade>): Mensalidade {
  return {
    id: "m1",
    alunaId: "a1",
    alunaNome: "Ana",
    referencia: "2026-11",
    vencimento: new Date(2026, 10, 10),
    valor: 120,
    pagaEm: null,
    pagamento: null,
    cobranca: null,
    pagador: {
      nome: "Ana",
      cpf: null,
      whatsapp: "5511984521100",
      email: null,
      dataNascimento: null,
      responsavel: null,
      responsavelCpf: null,
      responsavelTelefone: null,
    },
    ...campos,
  };
}

test("a multa por atraso é de 2%", () => {
  assert.equal(taxaMulta, 0.02);
});

test("no dia do vencimento ainda não há multa", () => {
  assert.equal(valorComMulta(mensalidade({}), new Date(2026, 10, 10, 22, 0)), 120);
});

test("um dia depois do vencimento, valor com 2% de multa", () => {
  assert.equal(valorComMulta(mensalidade({}), new Date(2026, 10, 11)), 122.4);
});

test("multa arredondada para centavos", () => {
  assert.equal(valorComMulta(mensalidade({ valor: 85 }), new Date(2026, 10, 30)), 86.7);
  assert.equal(valorComMulta(mensalidade({ valor: 96.33 }), new Date(2026, 10, 30)), 98.26);
});

test("mensalidade paga não tem multa", () => {
  assert.equal(valorComMulta(mensalidade({ pagaEm: new Date(2026, 10, 20) }), new Date(2026, 10, 30)), 120);
});

test("multa exata em centavos, sem erro de arredondamento", () => {
  const atrasada = (valor: number) => valorComMulta(mensalidade({ valor }), new Date(2026, 10, 30));
  assert.equal(atrasada(128.75), 131.33);
  assert.equal(atrasada(33.75), 34.43);
  assert.equal(atrasada(141.25), 144.08);
});
