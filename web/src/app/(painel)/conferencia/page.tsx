import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cabecalho, Carregando, Cartao, Tabela } from "@/components/ui";
import { analisarBaixa, totaisPorPessoaEForma, type PagamentoAConferir } from "@/lib/conferencia";
import { listarPagamentosAConferir } from "@/lib/dados";
import { formatarData, formatarMoeda, formatarReferencia } from "@/lib/formatar";
import { diaEmBrasilia } from "@/lib/fuso";
import { rotuloDaForma } from "@/lib/mensalidades";
import { membroAtual } from "@/lib/supabase";
import { BotoesConferencia } from "./botoes-conferencia";

export const metadata: Metadata = { title: "Conferência" };

const estiloLink = "font-semibold text-marca hover:text-marca-escura";

async function ListaConferencia() {
  // Só a dona. Para a recepção a página "não existe", como os Logs.
  if ((await membroAtual()).perfil !== "dona") notFound();
  const lista = await listarPagamentosAConferir();
  if (lista.length === 0) return <p className="text-sm text-texto-medio">Nenhuma baixa para conferir.</p>;
  const totais = totaisPorPessoaEForma(lista);

  return (
    <div className="flex flex-col gap-6">
      <Cartao className="max-w-xl">
        <h2 className="mb-3 font-semibold">Totais a conferir</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {totais.map((t) => (
            <li key={`${t.pessoa}-${t.forma}`} className="flex justify-between gap-4">
              <span>
                {t.pessoa} · {rotuloDaForma[t.forma]}{" "}
                <span className="text-texto-fraco">({t.quantidade} {t.quantidade === 1 ? "baixa" : "baixas"})</span>
              </span>
              <strong>{formatarMoeda(t.total)}</strong>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-texto-fraco">
          Dinheiro: o que cada pessoa deve ter entregue. Pix e cartão: o que deve aparecer no extrato.
        </p>
      </Cartao>

      <Tabela colunas={["Aluna", "Referência", "Forma", "Devido", "Recebido", "Pago em", "Registrado", "Foto", ""]}>
        {lista.map((p) => (
          <tr key={p.id} className="align-top hover:bg-[#fdf8fa]">
            <td className="px-4 py-3 font-medium">{p.alunaNome}</td>
            <td className="px-4 py-3 text-texto-medio">{formatarReferencia(p.referencia)}</td>
            <td className="px-4 py-3">{rotuloDaForma[p.forma]}</td>
            <AnaliseDaBaixa baixa={p} />
            <td className="px-4 py-3 text-texto-medio">
              {formatarData(diaEmBrasilia(p.registradoEm))} por {p.registradoPor}
            </td>
            <td className="px-4 py-3">
              <a href={`/conferencia/foto/${p.id}`} target="_blank" rel="noopener noreferrer" className={estiloLink}>
                Ver foto
              </a>
            </td>
            <td className="px-4 py-3"><BotoesConferencia pagamentoId={p.id} /></td>
          </tr>
        ))}
      </Tabela>
    </div>
  );
}

// Pagamento declarado mais de 3 dias antes de a baixa ser feita merece atenção:
// pode esconder a multa (data antes do vencimento) ou dinheiro que demorou a
// ser registrado.
const diasParaAvisar = 3;

// Colunas Devido, Recebido e Pago em, com o que a dona precisa olhar destacado.
function AnaliseDaBaixa({ baixa }: { baixa: PagamentoAConferir }) {
  const analise = analisarBaixa({
    valorRecebido: baixa.valorRecebido,
    pagoEm: baixa.pagoEm,
    diaDoRegistro: diaEmBrasilia(baixa.registradoEm),
    valorMensalidade: baixa.valorMensalidade,
    vencimento: baixa.vencimento,
  });
  const aviso = "block text-xs font-semibold";
  return (
    <>
      <td className="px-4 py-3 text-texto-medio">{formatarMoeda(analise.devido)}</td>
      <td className="px-4 py-3">
        {formatarMoeda(baixa.valorRecebido)}
        {analise.multaNaoCobrada ? (
          <span className={`${aviso} text-amber-700`}>multa não cobrada</span>
        ) : analise.diferenca < 0 ? (
          <span className={`${aviso} text-rose-700`}>{formatarMoeda(-analise.diferenca)} a menos</span>
        ) : analise.diferenca > 0 ? (
          <span className={`${aviso} text-amber-700`}>{formatarMoeda(analise.diferenca)} a mais</span>
        ) : null}
      </td>
      <td className="px-4 py-3 text-texto-medio">
        {formatarData(baixa.pagoEm)}
        {analise.diasAteRegistro > diasParaAvisar && (
          <span className={`${aviso} text-amber-700`}>registrada {analise.diasAteRegistro} dias depois</span>
        )}
      </td>
    </>
  );
}

export default function PaginaConferencia() {
  return (
    <>
      <Cabecalho titulo="Conferência"
        descricao="Baixas feitas no studio que ainda não foram conferidas com o extrato ou o dinheiro entregue." />
      <Suspense fallback={<Carregando />}>
        <ListaConferencia />
      </Suspense>
    </>
  );
}
