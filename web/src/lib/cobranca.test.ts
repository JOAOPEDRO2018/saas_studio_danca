import assert from "node:assert/strict";
import { test } from "node:test";
import { cobrancaDaTela, entraNoLote, mensagemDoLote, normalizarCelular, notificacoesLigadas, podeCobrar, quemPaga, valorDaCobranca, vencimentoDaCobranca, type DadosPagador } from "./cobranca.ts";

const hoje = new Date(2026, 10, 28);

function dados(campos: Partial<DadosPagador>): DadosPagador {
  return {
    nome: "Beatriz Souza",
    cpf: null,
    whatsapp: "5511984521100",
    email: "bia@exemplo.com",
    dataNascimento: new Date(2015, 2, 9),
    responsavel: "Carla Souza",
    responsavelCpf: "52998224725",
    responsavelTelefone: "5511977771234",
    ...campos,
  };
}

test("quemPaga: aluna menor → o responsável, com telefone sem o 55 e sem e-mail", () => {
  assert.deepEqual(quemPaga(dados({}), hoje), {
    pagador: { nome: "Carla Souza", cpf: "52998224725", telefone: "11977771234", email: null },
  });
});

test("quemPaga: aluna maior → a própria aluna", () => {
  assert.deepEqual(quemPaga(dados({ dataNascimento: new Date(1995, 5, 1), cpf: "52998224725" }), hoje), {
    pagador: { nome: "Beatriz Souza", cpf: "52998224725", telefone: "11984521100", email: "bia@exemplo.com" },
  });
});

test("quemPaga: aluna maior sem CPF", () => {
  assert.deepEqual(quemPaga(dados({ dataNascimento: new Date(1995, 5, 1) }), hoje), {
    falta: "Falta o CPF de quem paga",
  });
});

test("quemPaga: sem data de nascimento", () => {
  assert.deepEqual(quemPaga(dados({ dataNascimento: null }), hoje), { falta: "Falta a data de nascimento" });
});

test("quemPaga: menor sem nome, sem celular ou sem CPF do responsável", () => {
  assert.deepEqual(quemPaga(dados({ responsavel: null }), hoje), { falta: "Falta o nome do responsável" });
  assert.deepEqual(quemPaga(dados({ responsavelTelefone: null }), hoje), { falta: "Falta o celular do responsável" });
  assert.deepEqual(quemPaga(dados({ responsavelCpf: null }), hoje), { falta: "Falta o CPF de quem paga" });
});

test("valorDaCobranca já inclui a multa de 2%, no centavo exato", () => {
  assert.equal(valorDaCobranca(128.75), 131.33);
});

test("vencimentoDaCobranca é hoje + 3 dias, virando o mês", () => {
  assert.equal(vencimentoDaCobranca(hoje), "2026-12-01");
  assert.equal(vencimentoDaCobranca(new Date(2026, 11, 30)), "2027-01-02");
});

test("entraNoLote: só atrasadas há no máximo 30 dias", () => {
  const venceu = (dias: number) => new Date(2026, 10, 28 - dias);
  assert.equal(entraNoLote({ vencimento: venceu(30), pagaEm: null }, hoje), true);
  assert.equal(entraNoLote({ vencimento: venceu(1), pagaEm: null }, hoje), true);
  assert.equal(entraNoLote({ vencimento: venceu(31), pagaEm: null }, hoje), false);
  assert.equal(entraNoLote({ vencimento: venceu(0), pagaEm: null }, hoje), false);
  assert.equal(entraNoLote({ vencimento: venceu(5), pagaEm: venceu(1) }, hoje), false);
});

test("cobrancaDaTela: a mais recente não cancelada, com o dia da criação em Brasília", () => {
  const c = cobrancaDaTela([
    { situacao: "cancelada", link: "https://x/1", vencimento: "2026-11-30", criada_em: "2026-11-29T02:00:00+00:00" },
    { situacao: "aberta", link: "https://x/2", vencimento: "2026-12-01", criada_em: "2026-11-29T01:30:00+00:00" },
    { situacao: "paga", link: "https://x/0", vencimento: "2026-11-20", criada_em: "2026-11-17T12:00:00+00:00" },
  ]);
  // 01:30 UTC de 29/11 ainda é 22:30 de 28/11 em Brasília.
  assert.deepEqual(c, { situacao: "aberta", link: "https://x/2", vencimento: new Date(2026, 11, 1), criadaEm: new Date(2026, 10, 28) });
  assert.equal(cobrancaDaTela([{ situacao: "cancelada", link: "l", vencimento: "2026-11-30", criada_em: "2026-11-29T02:00:00+00:00" }]), null);
});

test("normalizarCelular: com ou sem 55 e pontuação dá o mesmo número", () => {
  for (const t of ["11984521100", "5511984521100", "+55 (11) 98452-1100", "(11) 98452-1100", " 55 11 98452 1100 "]) {
    assert.equal(normalizarCelular(t), "11984521100");
  }
  assert.equal(normalizarCelular("1133334444"), "1133334444");
  assert.equal(normalizarCelular("551133334444"), "1133334444");
});

test("podeCobrar: sem modo de teste cobra todos; com modo, só o celular de teste", () => {
  assert.equal(podeCobrar({ celularTeste: null }, "11999990000"), true);
  assert.equal(podeCobrar({ celularTeste: "11984521100" }, "5511984521100"), true);
  assert.equal(podeCobrar({ celularTeste: "11984521100" }, "11999990000"), false);
});

test("notificacoesLigadas: teste só o celular de teste; sandbox sem teste desligada; real liberada ligada", () => {
  assert.equal(notificacoesLigadas({ celularTeste: "11984521100", sandbox: false, liberado: false }, "11984521100"), true);
  assert.equal(notificacoesLigadas({ celularTeste: "11984521100", sandbox: true, liberado: false }, "11999990000"), false);
  assert.equal(notificacoesLigadas({ celularTeste: null, sandbox: true, liberado: false }, "11984521100"), false);
  assert.equal(notificacoesLigadas({ celularTeste: null, sandbox: false, liberado: true }, "11999990000"), true);
  assert.equal(notificacoesLigadas({ celularTeste: null, sandbox: false, liberado: false }, "11999990000"), false);
});

test("mensagemDoLote: nada a fazer", () => {
  assert.equal(mensagemDoLote({ geradas: 0, semDados: 0, falhas: 0, foraDoTeste: 0 }), "Nenhuma mensalidade atrasada dos últimos 30 dias sem cobrança.");
});

test("mensagemDoLote: soma de tudo, com o modo de teste", () => {
  assert.equal(
    mensagemDoLote({ geradas: 2, semDados: 1, falhas: 1, foraDoTeste: 3 }),
    "2 cobrança(s) gerada(s). 1 sem os dados de quem paga. 1 com erro no Asaas, tente de novo. 3 fora do modo de teste.",
  );
  assert.equal(mensagemDoLote({ geradas: 0, semDados: 0, falhas: 0, foraDoTeste: 3 }), "0 cobrança(s) gerada(s). 3 fora do modo de teste.");
});
