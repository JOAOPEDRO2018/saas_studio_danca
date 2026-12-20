import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { lerParteLogs } from "@/lib/logs";
import { lerFiltroLogs } from "@/lib/logs-filtro";
import { membroAtual } from "@/lib/supabase";

// GET /logs/baixar?<filtro>&antesDe=<id>: uma parte do CSV dos logs filtrados,
// pedida pelo botão "Baixar" (botao-baixar.tsx), que junta as partes num
// arquivo. Só a dona; para a recepção o endereço "não existe", como a página.
// Fica atrás do login (proxy.ts).
export async function GET(request: NextRequest): Promise<Response> {
  if ((await membroAtual()).perfil !== "dona") notFound();
  const params = request.nextUrl.searchParams;
  const antesDe = params.get("antesDe");
  const parte = await lerParteLogs(
    lerFiltroLogs(Object.fromEntries(params)),
    antesDe && /^\d{1,15}$/.test(antesDe) ? Number(antesDe) : null,
  );
  return Response.json(parte, { headers: { "Cache-Control": "no-store" } });
}
