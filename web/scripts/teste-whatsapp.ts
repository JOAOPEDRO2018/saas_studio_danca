// Teste do WhatsApp (Etapa 10a), com a aluna de teste cadastrada pela tela com
// o celular e o CPF de quem testa. Ela é achada pelo celular de teste
// (ASAAS_WHATSAPP_TESTE); o script nunca imprime nome, CPF ou celular.
// Rode dentro da pasta web:
//   node --env-file=.env.local scripts/teste-whatsapp.ts preparar
//     → a mensalidade em aberto mais antiga dela passa a vencer ontem (ou, se
//       não houver, cria uma com o valor do cadastro): às 9h a rotina cobra.
//   node --env-file=.env.local scripts/teste-whatsapp.ts apagar [--confirmar]
//     → sem --confirmar, só mostra o que faria. Com --confirmar: cancela no
//       Asaas a cobrança ainda aberta (senão o Asaas continua mandando
//       "cobrança vencida" e o link continua pagável), depois apaga pagamentos,
//       cobranças, mensalidades, o cliente do Asaas guardado e a aluna. Os
//       registros nos Logs ficam (ninguém apaga log antes de 1 ano; eles são
//       zerados na Etapa 12).
import { createClient } from "@supabase/supabase-js";
import { cancelarCobrancaAsaas, configAsaas } from "../src/lib/asaas.ts";
import { dataIso } from "../src/lib/cadastro.ts";
import { normalizarCelular } from "../src/lib/cobranca.ts";
import { diaEmBrasilia } from "../src/lib/fuso.ts";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

function exigir<T>(resposta: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (resposta.error) throw new Error(resposta.error.message);
  return resposta.data as NonNullable<T>;
}

const acao = process.argv[2];
if (acao !== "preparar" && acao !== "apagar") throw new Error("Use: teste-whatsapp.ts preparar | apagar");
variavel("ASAAS_WHATSAPP_TESTE");
const cfg = configAsaas(); // valida o celular de teste com a mesma regra do sistema
const celular = cfg.celularTeste as string;
const admin = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });

const alunas = exigir(await admin.from("alunas").select("id, whatsapp, cpf, valor_mensalidade, ativa"));
const achadas = alunas.filter((a) => a.whatsapp && normalizarCelular(a.whatsapp) === celular);
if (achadas.length !== 1) {
  throw new Error(
    achadas.length === 0
      ? "Nenhuma aluna com o celular de teste. Cadastre a aluna de teste pela tela."
      : `${achadas.length} alunas com o celular de teste: deixe só a aluna de teste com esse celular.`,
  );
}
const aluna = achadas[0];

if (acao === "preparar") {
  if (!aluna.ativa) throw new Error("A aluna de teste está inativa: a rotina só cobra alunas ativas.");
  const hoje = diaEmBrasilia(new Date());
  const ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  const abertas = exigir(
    await admin.from("mensalidades").select("id").eq("aluna_id", aluna.id).is("paga_em", null).order("vencimento").limit(1),
  );
  if (abertas.length === 1) {
    exigir(await admin.from("mensalidades").update({ vencimento: dataIso(ontem) }).eq("id", abertas[0].id));
  } else {
    exigir(
      await admin.from("mensalidades").insert({
        aluna_id: aluna.id,
        referencia: dataIso(ontem).slice(0, 7),
        vencimento: dataIso(ontem),
        valor: aluna.valor_mensalidade,
      }),
    );
  }
  console.log(`Pronto: a mensalidade da aluna de teste vence ontem (${dataIso(ontem)}). Às 9h a rotina gera a cobrança.`);
} else {
  const mensalidades = exigir(await admin.from("mensalidades").select("id").eq("aluna_id", aluna.id)).map((m) => m.id);
  const vivas = mensalidades.length
    ? exigir(await admin.from("cobrancas").select("asaas_id").in("mensalidade_id", mensalidades).in("situacao", ["aberta", "cancelamento_pendente"]))
    : [];
  console.log(`Aluna de teste: ${mensalidades.length} mensalidade(s), ${vivas.length} cobrança(s) aberta(s) no Asaas.`);
  if (!process.argv.includes("--confirmar")) {
    console.log("Nada foi alterado. Para cancelar no Asaas e apagar, rode de novo com --confirmar.");
    process.exit(0);
  }
  for (const c of vivas) await cancelarCobrancaAsaas(cfg, c.asaas_id);
  if (mensalidades.length > 0) {
    exigir(await admin.from("pagamentos").delete().in("mensalidade_id", mensalidades));
    exigir(await admin.from("cobrancas").delete().in("mensalidade_id", mensalidades));
    exigir(await admin.from("mensalidades").delete().in("id", mensalidades));
  }
  if (aluna.cpf) exigir(await admin.from("clientes_asaas").delete().eq("cpf", aluna.cpf));
  exigir(await admin.from("matriculas").delete().eq("aluna_id", aluna.id));
  exigir(await admin.from("alunas").delete().eq("id", aluna.id));
  console.log(`Aluna de teste apagada (${mensalidades.length} mensalidade(s)). Os Logs continuam com os registros dela até a Etapa 12.`);
}
