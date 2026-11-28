import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cabecalho, Carregando } from "@/components/ui";
import { listarLoginsDaEquipe } from "@/lib/dados";
import { membroAtual, supabaseDaEquipe } from "@/lib/supabase";
import { FormularioSenha } from "./formulario-senha";

export const metadata: Metadata = { title: "Trocar senha" };

async function TrocarSenha({ params }: { params: PageProps<"/configuracoes/[id]/senha">["params"] }) {
  if ((await membroAtual()).perfil !== "dona") notFound();
  const { id } = await params;
  const login = (await listarLoginsDaEquipe()).find((l) => l.userId === id);
  if (!login) notFound();
  const { data } = await (await supabaseDaEquipe()).auth.getClaims();
  const ehDaPropriaDona = data?.claims.sub === login.userId;

  return (
    <>
      <p className="mb-6 max-w-xl text-sm text-texto-medio">
        Login de <strong className="text-texto">{login.nome}</strong> ({login.email}).{" "}
        {ehDaPropriaDona
          ? "Depois de trocar, você sai do sistema e entra de novo com a senha nova."
          : "Depois de trocar, os aparelhos com este login saem do sistema e entram de novo com a senha nova."}
      </p>
      <FormularioSenha alvoId={login.userId} />
    </>
  );
}

export default function PaginaTrocarSenha({ params }: PageProps<"/configuracoes/[id]/senha">) {
  return (
    <>
      <Cabecalho titulo="Trocar senha" descricao="A senha nova vale na hora." />
      <Suspense fallback={<Carregando />}>
        <TrocarSenha params={params} />
      </Suspense>
    </>
  );
}
