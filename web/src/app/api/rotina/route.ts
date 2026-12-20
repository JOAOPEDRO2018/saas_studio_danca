import { revalidatePath } from "next/cache";
import { tokenConfere } from "@/lib/aviso-asaas";
import { configAsaas } from "@/lib/asaas";
import { diaEmBrasilia } from "@/lib/fuso";
import { gerarCobrancas } from "@/lib/gerar-cobrancas";
import { lerPedidoRotina } from "@/lib/rotina";
import { supabaseAdmin } from "@/lib/supabase";

// Rotina diária (Etapa 10a): todo dia às 9h (Brasília) o agendador da AWS
// (EventBridge Scheduler) chama a Lambda isadance-rotina-diaria, que chama
// este endereço. Na primeira chamada do dia ele gera as mensalidades do mês
// que ainda não existem (Etapa 10b; antes era o pg_cron das 3h). Depois gera as
// cobranças das mensalidades atrasadas, como o botão "Gerar cobranças
// atrasadas", e o Asaas avisa quem paga pelo WhatsApp.
// - Só vale com a senha certa: Authorization: Bearer <ROTINA_TOKEN>. Sem ela, 401.
// - Trabalha em partes (limite de tempo da Amplify): responde `proximo`, e a
//   Lambda chama de novo com { aPartirDe: proximo } até vir null.
// - Responde só números: nomes de alunas são dados pessoais.
// O proxy.ts não passa por aqui (não há login): ver o matcher dele.
export async function POST(request: Request): Promise<Response> {
  const autorizacao = request.headers.get("authorization");
  const senha = autorizacao?.startsWith("Bearer ") ? autorizacao.slice(7) : null;
  if (!tokenConfere(senha, process.env.ROTINA_TOKEN ?? "")) {
    return new Response(null, { status: 401 });
  }

  let corpo: unknown;
  try {
    const texto = await request.text();
    corpo = texto.trim() ? JSON.parse(texto) : undefined;
  } catch {
    return new Response(null, { status: 400 });
  }
  const pedido = lerPedidoRotina(corpo);
  if (!pedido) return new Response(null, { status: 400 });

  // Mensalidades do mês: só na primeira chamada (as seguintes só continuam as
  // cobranças). Pode rodar de novo sem duplicar (on conflict do nothing). Se
  // falhar, a rotina falha inteira: a Lambda recebe 500 e o alarme avisa.
  let mensalidadesCriadas = 0;
  if (pedido.aPartirDe === null) {
    const geracao = await supabaseAdmin().rpc("gerar_mensalidades");
    if (geracao.error) {
      console.error("Rotina diária: geração das mensalidades falhou");
      return new Response(null, { status: 500 });
    }
    mensalidadesCriadas = Number(geracao.data) || 0;
  }

  try {
    const r = await gerarCobrancas(supabaseAdmin(), configAsaas(), {
      pedidaPor: null,
      hoje: diaEmBrasilia(new Date()),
      aPartirDe: pedido.aPartirDe,
    });
    if (r.geradas > 0 || mensalidadesCriadas > 0) revalidatePath("/", "layout");
    return Response.json({
      mensalidadesCriadas,
      geradas: r.geradas,
      semDados: r.semDados.length,
      falhas: r.falhas.length,
      foraDoTeste: r.foraDoTeste,
      proximo: r.proximo,
    });
  } catch (erro) {
    console.error("Rotina diária falhou:", erro instanceof Error ? erro.message : "erro inesperado");
    return new Response(null, { status: 500 });
  }
}
