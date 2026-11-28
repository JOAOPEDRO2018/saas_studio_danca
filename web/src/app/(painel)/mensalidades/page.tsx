import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Cartao, Carregando, SeloStatus, Tabela } from "@/components/ui";
import { listarMensalidades } from "@/lib/dados";
import { envioCobranca, rotuloDaForma, statusDa, taxaMulta, valorComMulta, type StatusMensalidade } from "@/lib/mensalidades";
import { formatarData, formatarMoeda, formatarReferencia } from "@/lib/formatar";
import { hoje as dataDeHoje } from "@/lib/hoje";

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
    .map((m) => ({ ...m, status: statusDa(m, hoje), envio: envioCobranca(m, hoje), comMulta: valorComMulta(m, hoje) }))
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

      <Tabela colunas={["Aluna", "Referência", "Vencimento", "Valor", "Situação", "Cobrança no WhatsApp", "Pagamento"]}>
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
              {m.status === "paga" ? `paga em ${formatarData(m.pagaEm!)}` : m.envio ? `boleto enviado em ${formatarData(m.envio)}` : "—"}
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
      <Cabecalho titulo="Mensalidades" />
      <Cartao className="mb-6 text-sm text-texto-medio">
        <strong className="text-texto">Cobrança automática:</strong> se a mensalidade não for paga até o vencimento, no dia
        seguinte o sistema envia o boleto pelo WhatsApp da aluna. Quando o pagamento é confirmado, a mensalidade passa a
        constar como paga sozinha. Pagamento recebido no studio? Use <strong className="text-texto">Dar baixa</strong> e
        anexe a foto do comprovante.
      </Cartao>
      <Suspense fallback={<Carregando />}>
        <ListaMensalidades searchParams={searchParams} />
      </Suspense>
    </>
  );
}
