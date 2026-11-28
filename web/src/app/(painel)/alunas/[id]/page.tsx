import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cabecalho, Carregando } from "@/components/ui";
import { dataIso } from "@/lib/cadastro";
import { buscarAluna, listarTurmas } from "@/lib/dados";
import { hoje } from "@/lib/hoje";
import { FormularioAluna } from "../formulario-aluna";

export const metadata: Metadata = { title: "Editar aluna" };

async function EditarAluna({ params }: { params: PageProps<"/alunas/[id]">["params"] }) {
  const { id } = await params;
  const [aluna, turmas, dia] = await Promise.all([buscarAluna(id), listarTurmas(), hoje()]);
  if (!aluna) notFound();
  return <FormularioAluna aluna={aluna} turmas={turmas} hojeIso={dataIso(dia)} />;
}

export default function PaginaEditarAluna({ params }: PageProps<"/alunas/[id]">) {
  return (
    <>
      <Cabecalho titulo="Editar aluna" />
      <Suspense fallback={<Carregando />}>
        <EditarAluna params={params} />
      </Suspense>
    </>
  );
}
