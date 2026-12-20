import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DescartaAoSair } from "@/components/formulario";
import { Cabecalho, Cartao, Carregando, SeloStatus, Tabela } from "@/components/ui";
import { quemPaga } from "@/lib/cobranca";
import { listarMensalidades, type Mensalidade } from "@/lib/dados";
import { rotuloDaForma, statusDa, taxaMulta, valorComMulta, type StatusMensalidade } from "@/lib/mensalidades";
import { formatarData, formatarMoeda, formatarReferencia } from "@/lib/formatar";
import { hoje as dataDeHoje } from "@/lib/hoje";
import { BotaoCopiarLink, BotaoGerarAtrasadas, BotaoGerarCobranca } from "./botoes-cobranca";

export const metadata: Metadata = { title: "Mensalidades" };

const filtros: { valor: StatusMensalidade | "todas"; rotulo: string }[] = [
  { valor: "todas", rotulo: "Todas" },
  { valor: "atrasada", rotulo: "Atrasadas" },
  { valor: "pendente", rotulo: "Pendentes" },
  { valor: "paga", rotulo: "Pagas" },
];

async function ListaMensalidades({ searchParams }: { searchParams: PageProps<"/mensalidades">["searchParams"] }) {
  const { status } = await searchParams;
  const filtro = filtros.some((f) => f.valor === status) ? (status as StatusMensalidade | "todas") : "todas";
  const [hoje, todas] = await Promise.all([dataDeHoje(), listarMensalidades()]);

  // A lista já vem do banco ordenada do vencimento mais recente para o mais antigo.
  const mensalidades = todas
    .map((m) => ({ ...m, status: statusDa(m, hoje), comMulta: valorComMulta(m, hoje) }))
    .filter((m) => filtro === "todas" || m.status === filtro);

  return (
    <>
      <nav className="mb-4 flex gap-2 overflow-x-auto">
        {filtros.map((f) => (
          <Link
            key={f.valor}
            href={f.valor === "todas" ? "/mensalidades" : `/mensalidades?status=${f.valor}`}
            className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold ${
              filtro === f.valor ? "bg-marca text-white" : "bg-superficie text-texto-medio border border-borda hover:bg-marca-clara"
            }`}
          >
            {f.rotulo}
          </Link>
        ))}
      </nav>

      <Tabela colunas={["Aluna", "Referência", "Vencimento", "Valor", "Situação", "Cobrança", "Pagamento"]}>
        {mensalidades.map((m) => (
          <tr key={m.id} className="hover:bg-[#fdf8fa]">
            <td className="px-4 py-3 font-medium">{m.alunaNome}</td>
            <td className="px-4 py-3 text-texto-medio">{formatarReferencia(m.referencia)}</td>
            <td className="px-4 py-3 text-texto-medio">{formatarData(m.vencimento)}</td>
            <td className="px-4 py-3">
              {formatarMoeda(m.valor)}
              {m.comMulta !== m.valor && (
                <span className="block text-xs text-rose-700">
                  + {taxaMulta * 100}% = {formatarMoeda(m.comMulta)}
                </span>
              )}
            </td>
            <td className="px-4 py-3"><SeloStatus status={m.status} /></td>
            <td className="px-4 py-3 text-texto-medio">
              <Cobranca mensalidade={m} status={m.status} hoje={hoje} />
            </td>
            <td className="px-4 py-3">
              {m.pagamento ? (
                <>
                  <span className="text-texto-medio">
                    {rotuloDaForma[m.pagamento.forma]} · {formatarMoeda(m.pagamento.valorRecebido)}
                  </span>
                  {m.pagamento.forma !== "asaas" && <SeloConferencia conferido={m.pagamento.conferido} />}
                </>
              ) : m.status === "paga" ? (
                <span className="text-texto-fraco">—</span>
              ) : (
                <Link href={`/mensalidades/${m.id}/baixa`} className="font-semibold text-marca hover:text-marca-escura">
                  Dar baixa
                </Link>
              )}
            </td>
          </tr>
        ))}
      </Tabela>
      {mensalidades.length === 0 && <p className="mt-4 text-sm text-texto-fraco">Nenhuma mensalidade neste filtro.</p>}
    </>
  );
}

// Coluna "Cobrança": o que dá para fazer com a cobrança do Asaas.
function Cobranca({ mensalidade: m, status, hoje }: { mensalidade: Mensalidade; status: StatusMensalidade; hoje: Date }) {
  if (status !== "atrasada") return <span className="text-texto-fraco">—</span>;
  if (m.cobranca && (m.cobranca.situacao === "aberta" || m.cobranca.situacao === "cancelamento_pendente")) {
    return (
      <div className="flex flex-col gap-1">
        <span className="whitespace-nowrap text-xs">
          Gerada em {formatarData(m.cobranca.criadaEm)} · vence {formatarData(m.cobranca.vencimento)}
        </span>
        <BotaoCopiarLink link={m.cobranca.link} />
      </div>
    );
  }
  const quem = quemPaga(m.pagador, hoje);
  if ("falta" in quem) {
    return (
      <Link href={`/alunas/${m.alunaId}`} className="text-xs font-semibold text-amber-700 hover:underline">
        {quem.falta}
      </Link>
    );
  }
  return <BotaoGerarCobranca mensalidadeId={m.id} />;
}

// Baixa manual: "a conferir" até a dona conferir com o extrato ou o dinheiro.
function SeloConferencia({ conferido }: { conferido: boolean }) {
  return (
    <span
      className={`mt-1 block w-fit rounded-full border px-2 py-0.5 text-xs font-semibold ${
        conferido ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"
      }`}
    >
      {conferido ? "conferida" : "a conferir"}
    </span>
  );
}

export default function PaginaMensalidades({ searchParams }: PageProps<"/mensalidades">) {
  return (
    <>
      <Cabecalho
        titulo="Mensalidades"
        acao={
          <DescartaAoSair dados={null}>
            <BotaoGerarAtrasadas />
          </DescartaAoSair>
        }
      />
      <Cartao className="mb-6 text-sm text-texto-medio">
        <strong className="text-texto">Cobrança pelo Asaas:</strong> todo dia às 9h o sistema gera sozinho a cobrança das
        mensalidades que venceram sem pagamento (até 30 dias), e o Asaas avisa quem paga pelo WhatsApp. O boleto com Pix
        vence em 3 dias e já inclui a multa de 2%. Quando o pagamento cai, a mensalidade fica paga sozinha. Precisa cobrar
        antes das 9h? Use <strong className="text-texto">Gerar cobrança</strong> (ou{" "}
        <strong className="text-texto">Gerar cobranças atrasadas</strong>). Pagamento recebido no studio? Use{" "}
        <strong className="text-texto">Dar baixa</strong> e anexe a foto do comprovante.
      </Cartao>
      <Suspense fallback={<Carregando />}>
        <ListaMensalidades searchParams={searchParams} />
      </Suspense>
    </>
  );
}
