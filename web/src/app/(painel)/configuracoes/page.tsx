import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cabecalho, Carregando, Tabela } from "@/components/ui";
import { listarLoginsDaEquipe } from "@/lib/dados";
import { membroAtual } from "@/lib/supabase";

export const metadata: Metadata = { title: "Configurações" };

const rotuloDoPerfil = { dona: "Dona", recepcao: "Recepção" } as const;

async function ListaDeLogins() {
  // Só a dona. Para a recepção a página "não existe", como os Logs.
  if ((await membroAtual()).perfil !== "dona") notFound();
  const logins = await listarLoginsDaEquipe();

  return (
    <Tabela colunas={["Nome", "Perfil", "E-mail para entrar", "Acesso", ""]}>
      {logins.map((l) => (
        <tr key={l.userId} className="hover:bg-[#fdf8fa]">
          <td className="px-4 py-3 font-medium">{l.nome}</td>
          <td className="px-4 py-3">{rotuloDoPerfil[l.perfil]}</td>
          <td className="px-4 py-3 text-texto-medio">{l.email}</td>
          <td className="px-4 py-3">{l.ativa ? "ativo" : <span className="text-rose-700">desligado</span>}</td>
          <td className="px-4 py-3">
            <Link href={`/configuracoes/${l.userId}/senha`} className="font-semibold whitespace-nowrap text-marca hover:text-marca-escura">
              Trocar senha
            </Link>
          </td>
        </tr>
      ))}
    </Tabela>
  );
}

export default function PaginaConfiguracoes() {
  return (
    <>
      <Cabecalho titulo="Configurações" descricao="Logins da equipe. A senha não pode ser vista, só trocada." />
      <Suspense fallback={<Carregando />}>
        <ListaDeLogins />
      </Suspense>
    </>
  );
}
