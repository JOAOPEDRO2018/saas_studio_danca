import type { Metadata } from "next";
import { Suspense } from "react";
import { Cabecalho, Carregando } from "@/components/ui";
import { dataIso } from "@/lib/cadastro";
import { listarTurmas } from "@/lib/dados";
import { hoje } from "@/lib/hoje";
import { FormularioAluna } from "../formulario-aluna";

export const metadata: Metadata = { title: "Nova aluna" };

async function NovaAluna() {
  const [turmas, dia] = await Promise.all([listarTurmas(), hoje()]);
  return <FormularioAluna turmas={turmas} hojeIso={dataIso(dia)} />;
}

export default function PaginaNovaAluna() {
  return (
    <>
      <Cabecalho titulo="Nova aluna" />
      <Suspense fallback={<Carregando />}>
        <NovaAluna />
      </Suspense>
    </>
  );
}
