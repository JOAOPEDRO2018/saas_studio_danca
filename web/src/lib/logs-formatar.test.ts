import assert from "node:assert/strict";
import { test } from "node:test";
import { celulasDoLog, colunasCsvLogs, descreverAcao, descreverAlteracoes, formatarDataHora, type RegistroLog } from "./logs-formatar.ts";

// O Intl separa "R$" do número com um espaço que não quebra linha ( ).
const reais = (texto: string) => texto.replaceAll("R$ ", "R$ ");

function registro(campos: Partial<RegistroLog>): RegistroLog {
  return { id: 1, criadoEm: new Date(), quem: "Isa", acao: "alterou", tabela: null, descricao: null, alteracoes: null, ...campos };
}

test("data e hora sempre no horário de Brasília", () => {
  assert.equal(formatarDataHora(new Date("2026-11-08T17:05:00Z")), "08/11/2026 14:05");
});

test("valor da mensalidade em reais", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { valor_mensalidade: { antes: 340, depois: 360 } }), [
    reais("Valor: R$ 340,00 → R$ 360,00"),
  ]);
});

test("situação ativa ou inativa", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { ativa: { antes: true, depois: false } }), ["Situação: ativa → inativa"]);
});

test("mensalidade sem pagamento aparece como não paga", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { paga_em: { antes: null, depois: "2026-10-05" } }), [
    "Pagamento: não pago → 05/10/2026",
  ]);
});

test("dias da semana pelo nome", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { dias: { antes: [1, 3], depois: [2, 4] } }), [
    "Dias: Seg e Qua → Ter e Qui",
  ]);
});

test("WhatsApp, horário e dia do vencimento no formato da tela", () => {
  assert.deepEqual(
    descreverAlteracoes("alterou", {
      whatsapp: { antes: "5511984521100", depois: "5511984521101" },
      horario: { antes: "17:00:00", depois: "18:30:00" },
      dia_vencimento: { antes: 5, depois: 10 },
    }),
    ["WhatsApp: (11) 98452-1100 → (11) 98452-1101", "Dia do vencimento: dia 5 → dia 10", "Horário: 17:00 → 18:30"],
  );
});

test("valor que não existia aparece como —", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { professora: { antes: null, depois: "Bia" } }), ["Professora: — → Bia"]);
});

test("na inclusão mostra só os valores novos, e na remoção só os antigos", () => {
  assert.deepEqual(descreverAlteracoes("criou", { nome: { antes: null, depois: "Ana" } }), ["Nome: Ana"]);
  assert.deepEqual(descreverAlteracoes("removeu", { capacidade: { antes: 12, depois: null } }), ["Capacidade: 12"]);
});

test("campos na ordem do cadastro, não na ordem em que o banco guarda", () => {
  assert.deepEqual(
    descreverAlteracoes("criou", { dias: { antes: null, depois: [1] }, nome: { antes: null, depois: "Jazz" } }),
    ["Nome: Jazz", "Dias: Seg"],
  );
});

test("registro sem alterações não tem detalhes", () => {
  assert.deepEqual(descreverAlteracoes("entrou", null), []);
});

test("o que foi feito, em português", () => {
  assert.equal(descreverAcao(registro({ acao: "alterou", tabela: "alunas" })), "Alterou a aluna");
  assert.equal(descreverAcao(registro({ acao: "criou", tabela: "turmas" })), "Criou a turma");
  assert.equal(descreverAcao(registro({ acao: "criou", tabela: "matriculas" })), "Fez a matrícula");
  assert.equal(descreverAcao(registro({ acao: "removeu", tabela: "matriculas" })), "Cancelou a matrícula");
  assert.equal(descreverAcao(registro({ acao: "senha_errada" })), "Tentou entrar com senha errada");
  assert.equal(descreverAcao(registro({ acao: "entrou" })), "Entrou no sistema");
});

test("responsável da aluna", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { responsavel: { antes: null, depois: "Carla" } }), ["Responsável: — → Carla"]);
});

test("data a partir da qual a aluna paga", () => {
  assert.deepEqual(descreverAlteracoes("criou", { cobrar_desde: { antes: null, depois: "2026-11-20" } }), [
    "Cobrar desde: 20/11/2026",
  ]);
});

test("baixa manual registrada", () => {
  assert.equal(descreverAcao(registro({ acao: "criou", tabela: "pagamentos" })), "Criou o pagamento");
  assert.deepEqual(
    descreverAlteracoes("criou", {
      forma: { antes: null, depois: "cartao" },
      valor_recebido: { antes: null, depois: 122.4 },
      pago_em: { antes: null, depois: "2026-11-20" },
      comprovante: { antes: null, depois: "2026/11/abc.jpg" },
      registrado_por: { antes: null, depois: "0d1e2f" },
    }),
    [reais("Forma: Cartão"), reais("Valor recebido: R$ 122,40"), "Pagamento: 20/11/2026", "Comprovante: foto anexada"],
  );
});

test("baixa conferida e desfeita", () => {
  assert.deepEqual(
    descreverAlteracoes("alterou", {
      conferido_em: { antes: null, depois: "2026-11-28T17:05:00+00:00" },
      conferido_por: { antes: null, depois: "0d1e2f" },
    }),
    ["Conferido em: — → 28/11/2026 14:05"],
  );
  assert.deepEqual(
    descreverAlteracoes("alterou", {
      desfeito_em: { antes: null, depois: "2026-11-28T17:05:00+00:00" },
      desfeito_por: { antes: null, depois: "0d1e2f" },
      motivo_desfeito: { antes: null, depois: "Aluna errada" },
    }),
    ["Desfeito em: — → 28/11/2026 14:05", "Motivo: — → Aluna errada"],
  );
});

test("troca de senha pela dona", () => {
  assert.equal(descreverAcao(registro({ acao: "trocou_senha", tabela: "equipe" })), "Trocou a senha");
  assert.equal(descreverAcao(registro({ acao: "confirmacao_errada", tabela: "equipe" })), "Errou a própria senha ao trocar uma senha");
});

test("pagamento em dobro pelo Asaas diz o que a dona precisa fazer", () => {
  assert.equal(
    descreverAcao(registro({ acao: "pagamento_em_dobro", tabela: "cobrancas" })),
    "Pagamento em dobro pelo Asaas: devolver pelo painel do Asaas",
  );
});

test("cobrança do Asaas criada e paga", () => {
  assert.equal(descreverAcao(registro({ acao: "criou", tabela: "cobrancas" })), "Criou a cobrança");
  assert.deepEqual(
    descreverAlteracoes("criou", {
      asaas_id: { antes: null, depois: "pay_123" },
      valor: { antes: null, depois: 131.33 },
      vencimento: { antes: null, depois: "2026-12-01" },
      link: { antes: null, depois: "https://sandbox.asaas.com/i/123" },
      situacao: { antes: null, depois: "aberta" },

    }).map(reais),
    [reais("Valor: R$ 131,33"), "Vencimento: 01/12/2026", "Situação da cobrança: aberta"],
  );
  assert.deepEqual(descreverAlteracoes("alterou", { situacao: { antes: "cancelamento_pendente", depois: "cancelada" } }), [
    "Situação da cobrança: cancelamento pendente → cancelada",
  ]);
});

test("campos da ficha cadastral com nome e formato", () => {
  assert.deepEqual(
    descreverAlteracoes("alterou", {
      data_nascimento: { antes: null, depois: "2015-03-09" },
      cpf: { antes: null, depois: "52998224725" },
      responsavel_cpf: { antes: null, depois: "52998224725" },
      responsavel_telefone: { antes: null, depois: "5511977771234" },
      restricao_medica: { antes: null, depois: "Asma" },
      cep: { antes: null, depois: "01310100" },
    }),
    [
      "Nascimento: — → 09/03/2015",
      "CPF: — → 529.982.247-25",
      "CEP: — → 01310-100",
      "CPF do responsável: — → 529.982.247-25",
      "Celular do responsável: — → (11) 97777-1234",
      "Restrição médica: — → Asma",
    ],
  );
});

test("quem pediu a cobrança aparece pelo nome; sem pessoa, foi a rotina automática", () => {
  const id = "6f1c2d3e-0000-0000-0000-000000000000";
  assert.deepEqual(descreverAlteracoes("criou", { pedida_por: { antes: null, depois: id } }, { [id]: "Recepção" }), [
    "Pedida por: Recepção",
  ]);
  assert.deepEqual(descreverAlteracoes("criou", { pedida_por: { antes: null, depois: null } }), ["Pedida por: rotina automática"]);
});

// Etapa 10b (supabase/09-logs-e-backup.sql): campos sensíveis chegam como "oculto".
test("campo oculto: alteração, preenchimento e apagamento, sem o texto 'oculto'", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { cpf: { antes: "oculto", depois: "oculto" } }), ["CPF: alterado"]);
  assert.deepEqual(descreverAlteracoes("alterou", { whatsapp: { antes: null, depois: "oculto" } }), ["WhatsApp: preenchido"]);
  assert.deepEqual(descreverAlteracoes("alterou", { email: { antes: "oculto", depois: null } }), ["E-mail: apagado"]);
  assert.deepEqual(descreverAlteracoes("criou", { data_nascimento: { antes: null, depois: "oculto" } }), ["Nascimento: preenchido"]);
  assert.deepEqual(descreverAlteracoes("removeu", { restricao_medica: { antes: "oculto", depois: null } }), ["Restrição médica: preenchido"]);
});

test("campo não sensível com o texto 'oculto' aparece como valor", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { nome: { antes: "oculto", depois: "Ana" } }), ["Nome: oculto → Ana"]);
});

test("log antigo com valor real continua formatado como antes", () => {
  assert.deepEqual(descreverAlteracoes("alterou", { cpf: { antes: "52998224725", depois: "11144477735" } }), ["CPF: 529.982.247-25 → 111.444.777-35"]);
});

test("celulasDoLog: as colunas do CSV, com os detalhes unidos por |", () => {
  const r = registro({
    criadoEm: new Date("2026-12-20T14:42:00Z"),
    acao: "alterou",
    tabela: "alunas",
    descricao: "Ana",
    alteracoes: { nome: { antes: "A", depois: "B" }, valor_mensalidade: { antes: 1, depois: 2 } },
  });
  assert.deepEqual(colunasCsvLogs, ["Quando", "Quem", "O que fez", "Onde", "Detalhes"]);
  assert.deepEqual(celulasDoLog(r, {}), ["20/12/2026 11:42", "Isa", "Alterou a aluna", "Ana", reais("Nome: A → B | Valor: R$ 1,00 → R$ 2,00")]);
  assert.deepEqual(celulasDoLog(registro({ acao: "entrou" }), {}).slice(2), ["Entrou no sistema", "", ""]);
});
