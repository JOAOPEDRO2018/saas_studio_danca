import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cabecalho, Carregando, Tabela } from "@/components/ui";
import { listarLogs } from "@/lib/logs";
import { filtroParaUrl, lerFiltroLogs, nomeArquivoLogs } from "@/lib/logs-filtro";
import { descreverAcao, descreverAlteracoes, formatarDataHora } from "@/lib/logs-formatar";
import { membroAtual } from "@/lib/supabase";
import { BotaoBaixar } from "./botao-baixar";
import { Filtros } from "./filtros";

export const metadata: Metadata = { title: "Logs" };

const estiloLink = "font-semibold text-marca hover:text-marca-escura";

async function ListaLogs({ searchParams }: { searchParams: PageProps<"/logs">["searchParams"] }) {
  // Só a dona. Para a recepção a página "não existe", em vez de uma tabela vazia.
  if ((await membroAtual()).perfil !== "dona") notFound();
  const params = await searchParams;
  const pagina = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const filtro = lerFiltroLogs(params);
  const { itens, temMais, nomes } = await listarLogs(pagina, filtro);
  // Links de página levam o filtro junto: /logs?de=...&pagina=2
  const consulta = filtroParaUrl(filtro);
  const paraPagina = (n: number) => {
    const partes = [consulta, n > 1 ? `pagina=${n}` : ""].filter(Boolean).join("&");
    return partes ? `/logs?${partes}` : "/logs";
  };
  const pessoas = [...new Set(Object.values(nomes))].sort((a, b) => a.localeCompare(b, "pt-BR")).concat("Sistema");

  return (
    <>
      <Filtros
        filtro={filtro}
        pessoas={pessoas}
        acaoExtra={<BotaoBaixar consulta={consulta} nomeArquivo={nomeArquivoLogs(filtro)} />}
      />
      {itens.length === 0 ? (
        <p className="text-sm text-texto-medio">
          {consulta ? "Nenhuma atividade encontrada com esse filtro." : "Nenhuma atividade registrada."}
        </p>
      ) : (
        <Tabela colunas={["Quando", "Quem", "O que fez", "Onde", "Detalhes"]}>
          {itens.map((registro) => {
            const detalhes = descreverAlteracoes(registro.acao, registro.alteracoes, nomes);
            return (
              <tr key={registro.id} className="align-top hover:bg-[#fdf8fa]">
                <td className="whitespace-nowrap px-4 py-3 text-texto-medio">{formatarDataHora(registro.criadoEm)}</td>
                <td className="px-4 py-3 font-medium">{registro.quem}</td>
                <td className="px-4 py-3">{descreverAcao(registro)}</td>
                <td className="px-4 py-3 text-texto-medio">{registro.descricao ?? "—"}</td>
                <td className="px-4 py-3 text-texto-medio">
                  {detalhes.length === 0 ? "—" : detalhes.map((linha, i) => <span key={i} className="block">{linha}</span>)}
                </td>
              </tr>
            );
          })}
        </Tabela>
      )}
      <nav className="mt-4 flex justify-between text-sm">
        {pagina > 1 ? (
          <Link href={paraPagina(pagina - 1)} className={estiloLink}>← Mais recentes</Link>
        ) : (
          <span />
        )}
        {temMais && <Link href={paraPagina(pagina + 1)} className={estiloLink}>Mais antigos →</Link>}
      </nav>
    </>
  );
}

export default function PaginaLogs({ searchParams }: PageProps<"/logs">) {
  return (
    <>
      <Cabecalho titulo="Logs" descricao="Tudo o que foi feito no sistema, do mais recente para o mais antigo." />
      <Suspense fallback={<Carregando />}>
        <ListaLogs searchParams={searchParams} />
      </Suspense>
    </>
  );
}
