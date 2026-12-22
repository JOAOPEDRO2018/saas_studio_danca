"use client";

import { useState } from "react";
import { bomCsv, linhaCsv } from "@/lib/csv";
import type { ParteLogs } from "@/lib/logs";
import { colunasCsvLogs } from "@/lib/logs-formatar";

// Botão "Baixar" da aba Logs: pede o CSV em partes a /logs/baixar (cada parte
// continua de onde a anterior parou) e entrega um arquivo só, com tudo o que o
// filtro achou. `consulta` é o filtro da URL (filtroParaUrl).
export function BotaoBaixar({ consulta, nomeArquivo }: { consulta: string; nomeArquivo: string }) {
  const [situacao, setSituacao] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function baixar() {
    setOcupado(true);
    setSituacao("Preparando…");
    try {
      const partes = [bomCsv, linhaCsv(colunasCsvLogs)];
      let antesDe: number | null = null;
      let total = 0;
      do {
        const params = [consulta, antesDe !== null ? `antesDe=${antesDe}` : ""].filter(Boolean).join("&");
        const resposta = await fetch(`/logs/baixar${params ? `?${params}` : ""}`, { cache: "no-store" });
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
        const parte = (await resposta.json()) as ParteLogs;
        partes.push(parte.csv);
        total += parte.quantidade;
        antesDe = parte.proximo;
        setSituacao(`Preparando… (${total.toLocaleString("pt-BR")} registros)`);
      } while (antesDe !== null);

      const url = URL.createObjectURL(new Blob(partes, { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeArquivo;
      link.click();
      // Soltar o arquivo da memória só depois de o navegador começar o
      // download: no Safari (iPhone), soltar na hora pode cancelar o download.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSituacao(`${total.toLocaleString("pt-BR")} registros baixados.`);
    } catch {
      setSituacao("Não foi possível baixar. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={baixar}
        disabled={ocupado}
        className="h-11 rounded-lg border border-marca px-5 text-sm font-semibold text-marca hover:bg-marca-clara disabled:opacity-60"
      >
        Baixar
      </button>
      {situacao && <span role="status" className="text-sm text-texto-medio">{situacao}</span>}
    </div>
  );
}
