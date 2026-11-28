import { notFound, redirect } from "next/navigation";
import { linkDoComprovante } from "@/lib/dados";
import { membroAtual } from "@/lib/supabase";

// "Ver foto" da Conferência: cria na hora um link de 60 segundos para a foto
// (o balde é privado) e abre a foto. Assim o link da tela nunca vence, mesmo
// com a página aberta há horas. Só a dona.
export async function GET(_request: Request, { params }: RouteContext<"/conferencia/foto/[id]">) {
  if ((await membroAtual()).perfil !== "dona") notFound();
  const { id } = await params;
  const link = await linkDoComprovante(id);
  if (!link) notFound();
  redirect(link);
}
