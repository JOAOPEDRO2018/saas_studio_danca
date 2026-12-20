import Form from "next/form";
import Link from "next/link";
import { DescartaAoSair, estiloEntrada } from "@/components/formulario";
import { areasLog, type AreaLog, type FiltroLogs } from "@/lib/logs-filtro";

const estiloRotulo = "flex flex-col gap-1 text-sm font-semibold";

// Filtro da aba Logs. É um formulário GET: "Filtrar" só muda a URL
// (/logs?de=...&area=...), e a página lê o filtro dela. Assim a paginação e o
// download usam o mesmo filtro, e o endereço pode ser guardado ou recarregado.
// Fica dentro do DescartaAoSair para os campos mostrarem sempre o filtro da URL.
export function Filtros({ filtro, pessoas, acaoExtra }: { filtro: FiltroLogs; pessoas: string[]; acaoExtra?: React.ReactNode }) {
  return (
    <DescartaAoSair dados={filtro}>
      <Form action="/logs" className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-[#eadde3] bg-superficie p-4">
        <label className={estiloRotulo}>
          De
          <input type="date" name="de" defaultValue={filtro.de ?? ""} className={`${estiloEntrada} font-normal`} />
        </label>
        <label className={estiloRotulo}>
          Até
          <input type="date" name="ate" defaultValue={filtro.ate ?? ""} className={`${estiloEntrada} font-normal`} />
        </label>
        <label className={estiloRotulo}>
          Quem fez
          <select name="quem" defaultValue={filtro.quem ?? ""} className={`${estiloEntrada} font-normal`}>
            <option value="">Todos</option>
            {pessoas.map((nome) => (
              <option key={nome} value={nome}>{nome}</option>
            ))}
          </select>
        </label>
        <label className={estiloRotulo}>
          Área
          <select name="area" defaultValue={filtro.area ?? ""} className={`${estiloEntrada} font-normal`}>
            <option value="">Todas</option>
            {(Object.keys(areasLog) as AreaLog[]).map((area) => (
              <option key={area} value={area}>{areasLog[area]}</option>
            ))}
          </select>
        </label>
        <label className={`${estiloRotulo} min-w-48 flex-1`}>
          Aluna/turma
          <input type="search" name="busca" maxLength={100} defaultValue={filtro.busca ?? ""} placeholder="Parte do nome" className={`${estiloEntrada} font-normal`} />
        </label>
        <button type="submit" className="h-11 rounded-lg bg-marca px-5 text-sm font-semibold text-white hover:bg-marca-escura">
          Filtrar
        </button>
        <Link href="/logs" className="flex h-11 items-center px-2 text-sm font-semibold text-marca hover:text-marca-escura">
          Limpar
        </Link>
        {acaoExtra}
      </Form>
    </DescartaAoSair>
  );
}
