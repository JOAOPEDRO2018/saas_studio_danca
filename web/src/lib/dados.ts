import "server-only";
import { connection } from "next/server";
import type { FormaManual } from "@/lib/baixa";
import type { DadosPagador } from "@/lib/cobranca";
import type { PagamentoAConferir } from "@/lib/conferencia";
import type { FormaPagamento } from "@/lib/mensalidades";
import { supabaseDaEquipe, type Perfil } from "@/lib/supabase";

// Leitura das tabelas do Supabase. As telas usam só estes tipos, sem saber
// como as colunas se chamam no banco.

export type DiaSemana = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = domingo

export type Turma = {
  id: string;
  nome: string;
  professora: string;
  dias: DiaSemana[];
  horario: string; // "HH:MM"
  capacidade: number;
};

export type Aluna = {
  id: string;
  nome: string;
  responsavel: string | null; // quem responde pela aluna (mãe, pai...)
  whatsapp: string; // só números, com DDI: "5511984521100"
  turmaIds: string[];
  diaVencimento: number;
  valorMensalidade: number;
  ativa: boolean;
  // Ficha cadastral (Etapa 9). As alunas antigas podem não ter estes dados.
  dataNascimento: Date | null;
  cpf: string | null; // só os 11 números
  email: string | null;
  endereco: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null; // só os 8 números
  responsavelCpf: string | null;
  responsavelTelefone: string | null; // como o whatsapp: "5511984521100"
  restricaoMedica: string | null; // vazio = nenhuma
};

export type Mensalidade = {
  id: string;
  alunaId: string;
  alunaNome: string;
  referencia: string; // "AAAA-MM"
  vencimento: Date;
  valor: number;
  pagaEm: Date | null;
  // A baixa que vale (a não desfeita), se houver. Mensalidades pagas antes da
  // Etapa 8 têm pagaEm sem baixa registrada.
  pagamento: { id: string; forma: FormaPagamento; valorRecebido: number; conferido: boolean } | null;
  // A cobrança do Asaas mais recente que não foi cancelada, se houver.
  cobranca: { situacao: SituacaoCobranca; link: string; vencimento: Date; criadaEm: Date } | null;
  // Os dados de quem paga, do cadastro da aluna (para saber se dá para gerar a cobrança).
  pagador: DadosPagador;
};

export type SituacaoCobranca = "aberta" | "paga" | "cancelamento_pendente" | "cancelada";

// "2026-10-05" -> 5 de outubro à meia-noite no fuso local. `new Date(texto)`
// leria como meia-noite UTC, que no Brasil ainda é o dia anterior.
function lerData(texto: string) {
  const [ano, mes, dia] = texto.split("-").map(Number);
  return new Date(ano, mes - 1, dia);
}

// Lança o erro do Supabase em vez de seguir com a lista vazia.
function exigir<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(`Erro ao ler o banco: ${error.message}`);
  return data as T;
}

const colunasTurma = "id, nome, professora, dias, horario, capacidade";

type LinhaTurma = { id: string; nome: string; professora: string; dias: number[]; horario: string; capacidade: number };

function paraTurma(t: LinhaTurma): Turma {
  return { ...t, dias: t.dias as DiaSemana[], horario: t.horario.slice(0, 5) };
}

export async function listarTurmas(): Promise<Turma[]> {
  await connection();
  const db = await supabaseDaEquipe();
  const linhas = exigir(await db.from("turmas").select(colunasTurma).order("nome"));
  return linhas.map(paraTurma);
}

// Um id fora do formato faria o banco responder com erro; para as telas de
// edição, isso é o mesmo que "não existe".
const formatoId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function buscarTurma(id: string): Promise<Turma | null> {
  await connection();
  const db = await supabaseDaEquipe();
  if (!formatoId.test(id)) return null;
  const linha = exigir(await db.from("turmas").select(colunasTurma).eq("id", id).maybeSingle());
  return linha ? paraTurma(linha) : null;
}

// Um texto só (sem "+"): o Supabase lê a lista para saber o tipo de cada coluna.
const colunasAluna =
  "id, nome, responsavel, whatsapp, dia_vencimento, valor_mensalidade, ativa, data_nascimento, cpf, email, endereco, bairro, cidade, uf, cep, responsavel_cpf, responsavel_telefone, restricao_medica, matriculas(turma_id)";

type LinhaAluna = {
  id: string;
  nome: string;
  responsavel: string | null;
  whatsapp: string;
  dia_vencimento: number;
  valor_mensalidade: number;
  ativa: boolean;
  data_nascimento: string | null;
  cpf: string | null;
  email: string | null;
  endereco: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
  responsavel_cpf: string | null;
  responsavel_telefone: string | null;
  restricao_medica: string | null;
  matriculas: { turma_id: string }[];
};

function paraAluna(a: LinhaAluna): Aluna {
  return {
    id: a.id,
    nome: a.nome,
    responsavel: a.responsavel,
    whatsapp: a.whatsapp,
    turmaIds: a.matriculas.map((m) => m.turma_id),
    diaVencimento: a.dia_vencimento,
    valorMensalidade: Number(a.valor_mensalidade),
    ativa: a.ativa,
    dataNascimento: a.data_nascimento ? lerData(a.data_nascimento) : null,
    cpf: a.cpf,
    email: a.email,
    endereco: a.endereco,
    bairro: a.bairro,
    cidade: a.cidade,
    uf: a.uf,
    cep: a.cep,
    responsavelCpf: a.responsavel_cpf,
    responsavelTelefone: a.responsavel_telefone,
    restricaoMedica: a.restricao_medica,
  };
}

export async function listarAlunas(): Promise<Aluna[]> {
  await connection();
  const db = await supabaseDaEquipe();
  const linhas = exigir(await db.from("alunas").select(colunasAluna).order("nome"));
  return linhas.map(paraAluna);
}

export async function buscarAluna(id: string): Promise<Aluna | null> {
  await connection();
  const db = await supabaseDaEquipe();
  if (!formatoId.test(id)) return null;
  const linha = exigir(await db.from("alunas").select(colunasAluna).eq("id", id).maybeSingle());
  return linha ? paraAluna(linha) : null;
}

export async function listarMensalidades(): Promise<Mensalidade[]> {
  await connection();
  const db = await supabaseDaEquipe();
  const linhas = exigir(
    await db
      .from("mensalidades")
      .select(colunasMensalidade)
      .order("vencimento", { ascending: false }),
  );
  return linhas.map(paraMensalidade);
}

// Uma mensalidade, no mesmo formato da lista (para a tela de dar baixa).
export async function buscarMensalidade(id: string): Promise<Mensalidade | null> {
  await connection();
  const db = await supabaseDaEquipe();
  if (!formatoId.test(id)) return null;
  const linha = exigir(await db.from("mensalidades").select(colunasMensalidade).eq("id", id).maybeSingle());
  return linha ? paraMensalidade(linha) : null;
}

const colunasMensalidade =
  "id, aluna_id, referencia, vencimento, valor, paga_em, alunas(nome, cpf, whatsapp, email, data_nascimento, responsavel, responsavel_cpf, responsavel_telefone), pagamentos(id, forma, valor_recebido, conferido_em, desfeito_em), cobrancas(situacao, link, vencimento, criada_em)";

type AlunaDaMensalidade = {
  nome: string;
  cpf: string | null;
  whatsapp: string;
  email: string | null;
  data_nascimento: string | null;
  responsavel: string | null;
  responsavel_cpf: string | null;
  responsavel_telefone: string | null;
};

type LinhaMensalidade = {
  id: string;
  aluna_id: string;
  referencia: string;
  vencimento: string;
  valor: number;
  paga_em: string | null;
  alunas: unknown;
  pagamentos: { id: string; forma: string; valor_recebido: number; conferido_em: string | null; desfeito_em: string | null }[];
  cobrancas: { situacao: string; link: string; vencimento: string; criada_em: string }[];
};

function paraMensalidade(m: LinhaMensalidade): Mensalidade {
  // Baixas desfeitas ficam no histórico; vale só a que não foi desfeita.
  const valendo = m.pagamentos.find((p) => p.desfeito_em === null);
  const aluna = m.alunas as AlunaDaMensalidade;
  const cobranca = m.cobrancas
    .filter((c) => c.situacao !== "cancelada")
    .sort((a, b) => b.criada_em.localeCompare(a.criada_em))[0];
  return {
    id: m.id,
    alunaId: m.aluna_id,
    alunaNome: aluna.nome,
    referencia: m.referencia,
    vencimento: lerData(m.vencimento),
    valor: Number(m.valor),
    pagaEm: m.paga_em ? lerData(m.paga_em) : null,
    pagamento: valendo
      ? {
          id: valendo.id,
          forma: valendo.forma as FormaPagamento,
          valorRecebido: Number(valendo.valor_recebido),
          conferido: valendo.conferido_em !== null,
        }
      : null,
    cobranca: cobranca
      ? {
          situacao: cobranca.situacao as SituacaoCobranca,
          link: cobranca.link,
          vencimento: lerData(cobranca.vencimento),
          criadaEm: new Date(cobranca.criada_em),
        }
      : null,
    pagador: {
      nome: aluna.nome,
      cpf: aluna.cpf,
      whatsapp: aluna.whatsapp,
      email: aluna.email,
      dataNascimento: aluna.data_nascimento ? lerData(aluna.data_nascimento) : null,
      responsavel: aluna.responsavel,
      responsavelCpf: aluna.responsavel_cpf,
      responsavelTelefone: aluna.responsavel_telefone,
    },
  };
}

// Baixas manuais que a dona ainda não conferiu (nem foram desfeitas), da mais
// antiga para a mais nova. O nome de quem registrou vem da tabela equipe: a
// dona vê a equipe toda (supabase/05-mensalidades.sql).
export async function listarPagamentosAConferir(): Promise<PagamentoAConferir[]> {
  await connection();
  const db = await supabaseDaEquipe();
  const linhas = exigir(
    await db
      .from("pagamentos")
      .select(
        "id, mensalidade_id, forma, valor_recebido, pago_em, registrado_em, comprovante, " +
          "equipe!pagamentos_registrado_por_fkey(nome), mensalidades(referencia, valor, vencimento, alunas(nome))",
      )
      .is("conferido_em", null)
      .is("desfeito_em", null)
      .neq("forma", "asaas")
      .order("registrado_em", { ascending: true }),
  ) as unknown as {
    id: string;
    mensalidade_id: string;
    forma: FormaManual;
    valor_recebido: number;
    pago_em: string;
    registrado_em: string;
    comprovante: string;
    equipe: { nome: string } | null;
    mensalidades: { referencia: string; valor: number; vencimento: string; alunas: { nome: string } };
  }[];
  return linhas.map((p) => ({
    id: p.id,
    mensalidadeId: p.mensalidade_id,
    alunaNome: p.mensalidades.alunas.nome,
    referencia: p.mensalidades.referencia,
    forma: p.forma,
    valorRecebido: Number(p.valor_recebido),
    pagoEm: lerData(p.pago_em),
    registradoPor: p.equipe?.nome ?? "(sem nome)",
    registradoEm: new Date(p.registrado_em),
    comprovante: p.comprovante,
    valorMensalidade: Number(p.mensalidades.valor),
    vencimento: lerData(p.mensalidades.vencimento),
  }));
}

// Link temporário (60 segundos) para abrir a foto de um comprovante. O balde é
// privado: sem esse link, ninguém de fora vê a foto.
export async function linkDoComprovante(pagamentoId: string): Promise<string | null> {
  await connection();
  const db = await supabaseDaEquipe();
  if (!formatoId.test(pagamentoId)) return null;
  const { data, error } = await db.from("pagamentos").select("comprovante").eq("id", pagamentoId).maybeSingle();
  if (error) throw new Error(`Erro ao ler o banco: ${error.message}`);
  const caminho = (data as { comprovante: string | null } | null)?.comprovante;
  if (!caminho) return null;
  const link = await db.storage.from("comprovantes").createSignedUrl(caminho, 60);
  return link.data?.signedUrl ?? null;
}

// Logins da equipe (tela Configurações, só a dona). O e-mail vem de
// auth.users pela função logins_da_equipe (supabase/06-configuracoes.sql),
// que recusa quem não é a dona.
export type LoginDaEquipe = { userId: string; nome: string; perfil: Perfil; ativa: boolean; email: string };

export async function listarLoginsDaEquipe(): Promise<LoginDaEquipe[]> {
  const db = await supabaseDaEquipe();
  const linhas = exigir(await db.rpc("logins_da_equipe")) as { user_id: string; nome: string; perfil: Perfil; ativa: boolean; email: string }[];
  return linhas.map((l) => ({ userId: l.user_id, nome: l.nome, perfil: l.perfil, ativa: l.ativa, email: l.email }));
}
