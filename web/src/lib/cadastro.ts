import { normalizarWhatsapp } from "./formatar.ts";

// Regras da ficha cadastral da aluna. Não dependem do banco nem da tela.

// CPF com os dois dígitos verificadores certos. Devolve só os 11 números, ou
// null. "111.111.111-11" passa na conta, mas não é um CPF de verdade.
export function normalizarCpf(texto: string): string | null {
  const cpf = texto.replace(/\D/g, "");
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return null;
  const digito = (tamanho: number) => {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += Number(cpf[i]) * (tamanho + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === Number(cpf[9]) && digito(10) === Number(cpf[10]) ? cpf : null;
}

export function normalizarCep(texto: string): string | null {
  const cep = texto.replace(/\D/g, "");
  return /^\d{8}$/.test(cep) ? cep : null;
}

const siglasUf = new Set(
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "),
);

export function normalizarUf(texto: string): string | null {
  const uf = texto.trim().toUpperCase();
  return siglasUf.has(uf) ? uf : null;
}

export function emailValido(texto: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto.trim());
}

// "AAAA-MM-DD" (o formato do campo de data do navegador) → a data à meia-noite
// local, como as datas lidas do banco. Recusa data inexistente (30/02),
// futura e antes de 1900.
export function lerNascimento(texto: string, hoje: Date): Date | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (!partes) return null;
  const [ano, mes, dia] = partes.slice(1).map(Number);
  const data = new Date(ano, mes - 1, dia);
  if (data.getFullYear() !== ano || data.getMonth() !== mes - 1 || data.getDate() !== dia) return null;
  if (ano < 1900) return null;
  const inicioDeHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return data > inicioDeHoje ? null : data;
}

export function idadeEm(nascimento: Date, hoje: Date): number {
  const fezAniversario =
    hoje.getMonth() > nascimento.getMonth() ||
    (hoje.getMonth() === nascimento.getMonth() && hoje.getDate() >= nascimento.getDate());
  return hoje.getFullYear() - nascimento.getFullYear() - (fezAniversario ? 0 : 1);
}

export function ehMenor(nascimento: Date, hoje: Date): boolean {
  return idadeEm(nascimento, hoje) < 18;
}

// Data → "AAAA-MM-DD", sem passar por UTC (toISOString mudaria o dia à noite).
export function dataIso(data: Date): string {
  const doisDigitos = (n: number) => String(n).padStart(2, "0");
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}`;
}

// As colunas da ficha na tabela alunas. Campo vazio vira null.
export type CadastroAluna = {
  nome: string;
  whatsapp: string | null;
  data_nascimento: string | null;
  cpf: string | null;
  email: string | null;
  endereco: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
  responsavel: string | null;
  responsavel_cpf: string | null;
  responsavel_telefone: string | null;
  restricao_medica: string | null;
};

// Confere a ficha. `nova`: cadastro novo, que exige os dados de quem paga. Na
// edição de uma aluna antiga, o que está vazio não impede salvar (ela ainda
// não tem esses dados), mas o que foi preenchido precisa ser válido.
export function validarCadastroAluna(
  campos: Record<string, string>,
  hoje: Date,
  nova: boolean,
): { erros: Record<string, string>; aluna: CadastroAluna } {
  const texto = (nome: string) => (campos[nome] ?? "").trim();
  const ouNulo = (nome: string) => texto(nome) || null;
  const erros: Record<string, string> = {};

  const nome = texto("nome");
  if (!nome) erros.nome = "Informe o nome da aluna.";
  const whatsapp = normalizarWhatsapp(texto("whatsapp"));
  if (!whatsapp) erros.whatsapp = "Informe um celular com DDD, por exemplo (11) 98452-1100.";

  let nascimento: Date | null = null;
  if (texto("dataNascimento")) {
    nascimento = lerNascimento(texto("dataNascimento"), hoje);
    if (!nascimento) erros.dataNascimento = "Data de nascimento inválida.";
  } else if (nova) {
    erros.dataNascimento = "Informe a data de nascimento.";
  }

  // Campo opcional que, preenchido, precisa ser válido.
  const opcional = (nome: string, normalizar: (t: string) => string | null, mensagem: string) => {
    if (!texto(nome)) return null;
    const valor = normalizar(texto(nome));
    if (!valor) erros[nome] = mensagem;
    return valor;
  };
  const cpfInvalido = "CPF inválido. Confira os 11 números.";
  const cpf = opcional("cpf", normalizarCpf, cpfInvalido);
  const responsavelCpf = opcional("responsavelCpf", normalizarCpf, cpfInvalido);
  const responsavelTelefone = opcional(
    "responsavelTelefone",
    normalizarWhatsapp,
    "Informe o celular do responsável com DDD.",
  );
  const email = opcional("email", (t) => (emailValido(t) ? t : null), "E-mail inválido.");
  const uf = opcional("uf", normalizarUf, "UF inválida.");
  const cep = opcional("cep", normalizarCep, "O CEP precisa ter 8 números.");

  // Cadastro novo: os dados de quem paga são obrigatórios.
  if (nova && nascimento) {
    if (ehMenor(nascimento, hoje)) {
      if (!texto("responsavel")) erros.responsavel = "Informe o nome do responsável.";
      if (!texto("responsavelCpf")) erros.responsavelCpf = "Informe o CPF do responsável (é quem paga).";
      if (!texto("responsavelTelefone")) erros.responsavelTelefone = "Informe o celular do responsável com DDD.";
    } else if (!texto("cpf")) {
      erros.cpf = "Informe o CPF da aluna (é ela quem paga).";
    }
  }

  let restricaoMedica: string | null = null;
  if (texto("temRestricao") === "sim") {
    restricaoMedica = ouNulo("restricaoMedica");
    if (!restricaoMedica) erros.restricaoMedica = "Conte qual é a restrição médica.";
  }

  return {
    erros,
    aluna: {
      nome,
      whatsapp,
      data_nascimento: nascimento ? dataIso(nascimento) : null,
      cpf,
      email,
      endereco: ouNulo("endereco"),
      bairro: ouNulo("bairro"),
      cidade: ouNulo("cidade"),
      uf,
      cep,
      responsavel: ouNulo("responsavel"),
      responsavel_cpf: responsavelCpf,
      responsavel_telefone: responsavelTelefone,
      restricao_medica: restricaoMedica,
    },
  };
}
