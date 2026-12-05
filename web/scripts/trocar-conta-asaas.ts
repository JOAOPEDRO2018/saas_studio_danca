// Troca de conta do Asaas (sandbox → conta de teste → conta do studio, ou de
// volta). Os ids de clientes e cobranças de uma conta não existem na outra:
// este script "esquece" a conta anterior no banco.
//   - apaga as linhas de clientes_asaas (o cliente é recriado na conta nova,
//     na próxima cobrança);
//   - marca como 'cancelada' as cobranças 'aberta' e 'cancelamento_pendente'
//     (o link delas é da conta anterior). A mensalidade continua atrasada e
//     pode ganhar cobrança nova na conta nova. Nos Logs aparece como "Sistema".
// Não chama o Asaas (na conta anterior as cobranças ficam como estão).
// Rode dentro da pasta web, DEPOIS de trocar as variáveis ASAAS_ do .env.local:
//   node --env-file=.env.local scripts/trocar-conta-asaas.ts             (só mostra o que faria)
//   node --env-file=.env.local scripts/trocar-conta-asaas.ts --confirmar (faz)
// Não imprime dados pessoais.
import { createClient } from "@supabase/supabase-js";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

const admin = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
const vivas = ["aberta", "cancelamento_pendente"];

const clientes = await admin.from("clientes_asaas").select("cpf", { count: "exact", head: true });
const cobrancas = await admin.from("cobrancas").select("id", { count: "exact", head: true }).in("situacao", vivas);
if (clientes.error || cobrancas.error) throw new Error((clientes.error ?? cobrancas.error)!.message);
console.log(`Clientes do Asaas guardados: ${clientes.count}`);
console.log(`Cobranças abertas (ou cancelamento pendente) da conta anterior: ${cobrancas.count}`);

if (!process.argv.includes("--confirmar")) {
  console.log("\nNada foi alterado. Para esquecer a conta anterior, rode de novo com --confirmar.");
} else {
  const canceladas = await admin.from("cobrancas").update({ situacao: "cancelada" }).in("situacao", vivas);
  if (canceladas.error) throw new Error(canceladas.error.message);
  const apagados = await admin.from("clientes_asaas").delete().neq("cpf", "");
  if (apagados.error) throw new Error(apagados.error.message);
  console.log("\nFeito: cobranças da conta anterior marcadas como canceladas e clientes esquecidos.");
}
