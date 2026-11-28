import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ehMenor,
  emailValido,
  idadeEm,
  lerNascimento,
  normalizarCep,
  normalizarCpf,
  normalizarUf,
  validarCadastroAluna,
} from "./cadastro.ts";

const hoje = new Date(2026, 10, 28);

test("normalizarCpf aceita CPF com pontuação e devolve só os números", () => {
  assert.equal(normalizarCpf("529.982.247-25"), "52998224725");
  assert.equal(normalizarCpf(" 52998224725 "), "52998224725");
});

test("normalizarCpf recusa dígito verificador errado, tamanho errado e números iguais", () => {
  assert.equal(normalizarCpf("52998224724"), null);
  assert.equal(normalizarCpf("5299822472"), null);
  assert.equal(normalizarCpf("11111111111"), null);
  assert.equal(normalizarCpf(""), null);
});

test("normalizarCep fica com os 8 números", () => {
  assert.equal(normalizarCep("01310-100"), "01310100");
  assert.equal(normalizarCep("1310-100"), null);
});

test("normalizarUf aceita só as 27 siglas, em maiúsculas", () => {
  assert.equal(normalizarUf("sp"), "SP");
  assert.equal(normalizarUf(" DF "), "DF");
  assert.equal(normalizarUf("XX"), null);
  assert.equal(normalizarUf("São Paulo"), null);
});

test("emailValido", () => {
  assert.equal(emailValido("ana@exemplo.com.br"), true);
  assert.equal(emailValido("ana@exemplo"), false);
  assert.equal(emailValido("ana exemplo.com"), false);
});

test("lerNascimento recusa data inexistente, futura e antes de 1900", () => {
  assert.deepEqual(lerNascimento("2015-03-09", hoje), new Date(2015, 2, 9));
  assert.equal(lerNascimento("2015-02-30", hoje), null);
  assert.equal(lerNascimento("2026-11-29", hoje), null);
  assert.equal(lerNascimento("1899-12-31", hoje), null);
  assert.equal(lerNascimento("09/03/2015", hoje), null);
});

test("idadeEm conta o aniversário do ano", () => {
  assert.equal(idadeEm(new Date(2015, 2, 9), hoje), 11);
  assert.equal(idadeEm(new Date(2015, 11, 9), hoje), 10);
});

test("ehMenor: quem faz 18 anos hoje já é maior", () => {
  assert.equal(ehMenor(new Date(2008, 10, 28), hoje), false);
  assert.equal(ehMenor(new Date(2008, 10, 29), hoje), true);
});

const menorCompleta = {
  nome: "Beatriz Souza",
  dataNascimento: "2015-03-09",
  whatsapp: "(11) 98452-1100",
  responsavel: "Carla Souza",
  responsavelCpf: "529.982.247-25",
  responsavelTelefone: "(11) 97777-1234",
  temRestricao: "nao",
};

test("validarCadastroAluna: aluna nova menor completa passa e normaliza os campos", () => {
  const { erros, aluna } = validarCadastroAluna(menorCompleta, hoje, true);
  assert.deepEqual(erros, {});
  assert.equal(aluna.data_nascimento, "2015-03-09");
  assert.equal(aluna.whatsapp, "5511984521100");
  assert.equal(aluna.responsavel_cpf, "52998224725");
  assert.equal(aluna.responsavel_telefone, "5511977771234");
  assert.equal(aluna.cpf, null);
  assert.equal(aluna.email, null);
  assert.equal(aluna.restricao_medica, null);
});

test("validarCadastroAluna: aluna nova menor sem CPF do responsável", () => {
  const { erros } = validarCadastroAluna({ ...menorCompleta, responsavelCpf: "" }, hoje, true);
  assert.equal(erros.responsavelCpf, "Informe o CPF do responsável (é quem paga).");
});

test("validarCadastroAluna: aluna nova menor sem nome nem telefone do responsável", () => {
  const { erros } = validarCadastroAluna({ ...menorCompleta, responsavel: "", responsavelTelefone: "" }, hoje, true);
  assert.equal(erros.responsavel, "Informe o nome do responsável.");
  assert.equal(erros.responsavelTelefone, "Informe o celular do responsável com DDD.");
});

test("validarCadastroAluna: aluna nova maior sem CPF", () => {
  const { erros } = validarCadastroAluna(
    { nome: "Camila Rocha", dataNascimento: "1995-06-01", whatsapp: "11984521100" },
    hoje,
    true,
  );
  assert.equal(erros.cpf, "Informe o CPF da aluna (é ela quem paga).");
  assert.equal(erros.responsavelCpf, undefined);
});

test("validarCadastroAluna: aluna nova sem data de nascimento", () => {
  const { erros } = validarCadastroAluna({ ...menorCompleta, dataNascimento: "" }, hoje, true);
  assert.equal(erros.dataNascimento, "Informe a data de nascimento.");
});

test("validarCadastroAluna: aluna antiga sem dados salva e preserva o responsável", () => {
  const { erros, aluna } = validarCadastroAluna(
    { nome: "Aluna Antiga", whatsapp: "11984521100", responsavel: "Mãe da Aluna" },
    hoje,
    false,
  );
  assert.deepEqual(erros, {});
  assert.equal(aluna.responsavel, "Mãe da Aluna");
  assert.equal(aluna.data_nascimento, null);
  assert.equal(aluna.cpf, null);
});

test("validarCadastroAluna: na edição, campo preenchido precisa ser válido", () => {
  const { erros } = validarCadastroAluna(
    {
      nome: "Aluna Antiga",
      whatsapp: "11984521100",
      cpf: "52998224724",
      dataNascimento: "2015-02-30",
      email: "x@y",
      uf: "XX",
      cep: "123",
    },
    hoje,
    false,
  );
  assert.equal(erros.cpf, "CPF inválido. Confira os 11 números.");
  assert.equal(erros.dataNascimento, "Data de nascimento inválida.");
  assert.equal(erros.email, "E-mail inválido.");
  assert.equal(erros.uf, "UF inválida.");
  assert.equal(erros.cep, "O CEP precisa ter 8 números.");
});

test("validarCadastroAluna: restrição médica marcada sem dizer qual", () => {
  const { erros } = validarCadastroAluna({ ...menorCompleta, temRestricao: "sim", restricaoMedica: " " }, hoje, true);
  assert.equal(erros.restricaoMedica, "Conte qual é a restrição médica.");
});

test("validarCadastroAluna: restrição só é gravada com 'sim'", () => {
  const com = validarCadastroAluna({ ...menorCompleta, temRestricao: "sim", restricaoMedica: "Asma" }, hoje, true);
  assert.equal(com.aluna.restricao_medica, "Asma");
  const sem = validarCadastroAluna({ ...menorCompleta, temRestricao: "nao", restricaoMedica: "Asma" }, hoje, true);
  assert.equal(sem.aluna.restricao_medica, null);
});

test("validarCadastroAluna: nome e WhatsApp continuam obrigatórios", () => {
  const { erros } = validarCadastroAluna({ nome: " ", whatsapp: "123" }, hoje, false);
  assert.ok(erros.nome);
  assert.ok(erros.whatsapp);
});
