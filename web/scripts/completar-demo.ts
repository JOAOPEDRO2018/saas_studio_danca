// Completa a ficha das 8 alunas de demonstração (data de nascimento, CPF e
// responsável), para testar a cobrança no Asaas (Etapa 9). Só dados
// fictícios: os CPFs têm os dígitos verificadores certos, mas são inventados.
// Rode dentro da pasta web:  node --env-file=.env.local scripts/completar-demo.ts
// Pode rodar de novo: grava sempre os mesmos valores. Não imprime CPF.
import { createClient } from "@supabase/supabase-js";
import { normalizarCpf } from "../src/lib/cadastro.ts";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

const admin = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });

// 9 dígitos → CPF de 11 com os verificadores calculados (e conferido).
function cpfFicticio(base: string): string {
  const digito = (numeros: string) => {
    let soma = 0;
    for (let i = 0; i < numeros.length; i++) soma += Number(numeros[i]) * (numeros.length + 1 - i);
    const resto = (soma * 10) % 11;
    return String(resto === 10 ? 0 : resto);
  };
  const com1 = base + digito(base);
  const cpf = com1 + digito(com1);
  if (normalizarCpf(cpf) !== cpf) throw new Error("CPF fictício gerado errado.");
  return cpf;
}

type Ficha = {
  data_nascimento: string;
  cpf: string | null;
  responsavel?: string;
  responsavel_cpf?: string;
  responsavel_telefone?: string;
};

// Menores (responsável paga): Beatriz, Helena, Sofia e Valentina.
// Maiores (a própria aluna paga): Camila, Laura, Marina e Patrícia.
const fichas: Record<string, Ficha> = {
  "Beatriz Mendonça": {
    data_nascimento: "2012-04-15", cpf: null,
    responsavel: "Cláudia Mendonça", responsavel_cpf: cpfFicticio("100000011"), responsavel_telefone: "5511990000101",
  },
  "Helena Duarte": {
    data_nascimento: "2015-08-02", cpf: cpfFicticio("100000022"),
    responsavel: "Roberto Duarte", responsavel_cpf: cpfFicticio("100000033"), responsavel_telefone: "5511990000102",
  },
  "Sofia Martins": {
    data_nascimento: "2010-01-20", cpf: null,
    responsavel: "Fernanda Martins", responsavel_cpf: cpfFicticio("100000044"), responsavel_telefone: "5511990000103",
  },
  "Valentina Souza": {
    data_nascimento: "2013-11-05", cpf: null,
    responsavel: "Juliana Souza", responsavel_cpf: cpfFicticio("100000055"), responsavel_telefone: "5511990000104",
  },
  "Camila Rocha": { data_nascimento: "1994-06-12", cpf: cpfFicticio("100000066") },
  "Laura Fernandes": { data_nascimento: "2001-03-30", cpf: cpfFicticio("100000077") },
  "Marina Alves": { data_nascimento: "1988-09-09", cpf: cpfFicticio("100000088") },
  "Patrícia Lima": { data_nascimento: "1979-12-01", cpf: cpfFicticio("100000099") },
};

const nomes = Object.keys(fichas);
const { data: alunas, error } = await admin.from("alunas").select("id, nome").in("nome", nomes);
if (error) throw new Error(error.message);
if (alunas.length !== nomes.length || new Set(alunas.map((a) => a.nome)).size !== nomes.length) {
  throw new Error(`Esperava exatamente as ${nomes.length} alunas de demonstração; achei ${alunas.length}. Nada foi gravado.`);
}

for (const aluna of alunas) {
  const { error: erro } = await admin.from("alunas").update(fichas[aluna.nome]).eq("id", aluna.id);
  if (erro) throw new Error(`${aluna.nome}: ${erro.message}`);
}
console.log(`${alunas.length} alunas completadas`);
