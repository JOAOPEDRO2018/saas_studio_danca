import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cabecalho, Carregando, Cartao } from "@/components/ui";
import { buscarMensalidade } from "@/lib/dados";
import { formatarData, formatarMoeda, formatarReferencia } from "@/lib/formatar";
import { hoje as dataDeHoje } from "@/lib/hoje";
import { statusDa, taxaMulta, valorComMulta } from "@/lib/mensalidades";
import { FormularioBaixa } from "./formulario-baixa";

export const metadata: Metadata = { title: "Dar baixa" };

// "AAAA-MM-DD" do dia (já no horário de Brasília).
function textoDoDia(data: Date) {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}

async function DarBaixa({ params }: { params: PageProps<"/mensalidades/[id]/baixa">["params"] }) {
  const { id } = await params;
  const [mensalidade, hoje] = await Promise.all([buscarMensalidade(id), dataDeHoje()]);
  if (!mensalidade) notFound();
  const atrasada = statusDa(mensalidade, hoje) === "atrasada";
  const sugerido = valorComMulta(mensalidade, hoje);

  return (
    <>
      <Cartao className="mb-6 max-w-xl text-sm">
        <p className="font-semibold text-texto">{mensalidade.alunaNome}</p>
        <p className="text-texto-medio">
          {formatarReferencia(mensalidade.referencia)} · vence em {formatarData(mensalidade.vencimento)} ·{" "}
          {formatarMoeda(mensalidade.valor)}
        </p>
        {atrasada && !mensalidade.pagaEm && (
          <p className="mt-2 text-rose-700">
            Atrasada: o valor sugerido inclui a multa de {taxaMulta * 100}% ({formatarMoeda(sugerido)}). Se não cobrou a
            multa, corrija o valor.
          </p>
        )}
      </Cartao>
      {mensalidade.pagaEm ? (
        <p className="text-sm text-texto-medio">
          Esta mensalidade já tem baixa.{" "}
          <Link href="/mensalidades" className="font-semibold text-marca hover:text-marca-escura">Voltar para Mensalidades</Link>
        </p>
      ) : (
        <FormularioBaixa mensalidadeId={mensalidade.id} valorSugerido={sugerido} hoje={textoDoDia(hoje)} />
      )}
    </>
  );
}

export default function PaginaDarBaixa({ params }: PageProps<"/mensalidades/[id]/baixa">) {
  return (
    <>
      <Cabecalho titulo="Dar baixa" descricao="Pagamento recebido no studio: dinheiro, Pix ou cartão." />
      <Suspense fallback={<Carregando />}>
        <DarBaixa params={params} />
      </Suspense>
    </>
  );
}
