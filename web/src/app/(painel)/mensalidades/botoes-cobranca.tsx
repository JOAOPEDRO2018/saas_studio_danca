"use client";

import { useState, useTransition } from "react";
import { mensagemDoLote, type TotaisDoLote } from "@/lib/cobranca";
import { gerarCobranca, gerarCobrancasAtrasadas } from "./acoes";

const estiloBotao =
  "h-9 shrink-0 rounded-lg border border-marca px-3 text-sm font-semibold text-marca hover:bg-marca-clara disabled:opacity-60";

export function BotaoGerarCobranca({ mensalidadeId }: { mensalidadeId: string }) {
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <button type="button" disabled={pendente} className={`${estiloBotao} w-fit`}
        onClick={() => iniciar(async () => setErro((await gerarCobranca(mensalidadeId)).erro ?? null))}>
        {pendente ? "Gerando…" : "Gerar cobrança"}
      </button>
      {erro && <p role="alert" className="max-w-56 text-xs text-rose-700">{erro}</p>}
    </div>
  );
}

// Copia o link da fatura do Asaas (boleto e Pix) para mandar pelo WhatsApp.
// Se o navegador não deixar copiar, mostra o link para copiar à mão.
export function BotaoCopiarLink({ link }: { link: string }) {
  const [copiado, setCopiado] = useState(false);
  const [mostrar, setMostrar] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setMostrar(true);
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={copiar} className={`${estiloBotao} w-fit`}>
        {copiado ? "Link copiado" : "Copiar link"}
      </button>
      {mostrar && (
        <input readOnly value={link} onFocus={(e) => e.target.select()} autoFocus
          className="w-56 rounded border border-borda px-2 py-1 text-xs" aria-label="Link da cobrança" />
      )}
    </div>
  );
}

// O lote vem em partes: chama de novo com o `proximo` até acabar (no máximo
// 20 partes) e mostra os totais somados. A pessoa clica uma vez só.
async function gerarTodas(): Promise<string> {
  const totais: TotaisDoLote = { geradas: 0, semDados: 0, falhas: 0, foraDoTeste: 0 };
  let proximo: string | null = null;
  for (let parte = 0; parte < 20; parte++) {
    const r = await gerarCobrancasAtrasadas(proximo);
    if ("erro" in r) return `Não foi possível gerar as cobranças: ${r.erro}`;
    totais.geradas += r.totais.geradas;
    totais.semDados += r.totais.semDados;
    totais.falhas += r.totais.falhas;
    totais.foraDoTeste += r.totais.foraDoTeste;
    proximo = r.proximo;
    if (proximo === null) return mensagemDoLote(totais);
  }
  return `${mensagemDoLote(totais)} Ainda há mensalidades: clique de novo.`;
}

export function BotaoGerarAtrasadas() {
  const [pendente, iniciar] = useTransition();
  const [mensagem, setMensagem] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" disabled={pendente}
        className="h-10 rounded-lg bg-marca px-4 text-sm font-semibold text-white hover:bg-marca-escura disabled:opacity-60"
        onClick={() => iniciar(async () => setMensagem(await gerarTodas()))}>
        {pendente ? "Gerando…" : "Gerar cobranças atrasadas"}
      </button>
      <p role="status" className="max-w-72 text-right text-sm text-texto-medio">{mensagem}</p>
    </div>
  );
}
