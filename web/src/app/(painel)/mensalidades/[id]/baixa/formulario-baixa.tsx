"use client";

import { useActionState, useState } from "react";
import { FotoComprovante } from "@/components/foto-comprovante";
import { Botoes, Campo, DescartaAoSair, ErroGeral, estiloEntrada } from "@/components/formulario";
import { formasManuais, orientacaoDaForma, validarBaixa, type FormaManual } from "@/lib/baixa";
import { estadoInicial, valorDe } from "@/lib/formulario";
import { rotuloDaForma } from "@/lib/mensalidades";
import { registrarBaixa } from "./acoes";

type Props = { mensalidadeId: string; valorSugerido: number; hoje: string }; // hoje: "AAAA-MM-DD" em Brasília

// Sair da tela sem salvar descarta o que foi digitado (ver DescartaAoSair).
export function FormularioBaixa(props: Props) {
  return (
    <DescartaAoSair dados={props}>
      <Formulario {...props} />
    </DescartaAoSair>
  );
}

function Formulario({ mensalidadeId, valorSugerido, hoje }: Props) {
  const [estado, acao] = useActionState(registrarBaixa.bind(null, mensalidadeId), estadoInicial);
  const [forma, setForma] = useState<FormaManual | null>(null);
  const [errosDaTela, setErrosDaTela] = useState<Record<string, string>>({});
  const erros = { ...estado.erros, ...errosDaTela };

  // Confere aqui antes de enviar. Se o servidor devolvesse o erro, o React
  // limparia o formulário e a foto já anexada se perderia. O servidor confere
  // tudo de novo.
  function aoEnviar(evento: React.FormEvent<HTMLFormElement>) {
    const form = evento.currentTarget;
    const campoFoto = form.elements.namedItem("foto") as HTMLInputElement;
    const foto = campoFoto.files?.[0];
    const [ano, mes, dia] = hoje.split("-").map(Number);
    const dados = new FormData(form);
    const { erros: encontrados } = validarBaixa(
      {
        forma: String(dados.get("forma") ?? ""),
        valor: String(dados.get("valor") ?? ""),
        pagoEm: String(dados.get("pagoEm") ?? ""),
        temFoto: !!foto,
        tamanhoFoto: foto?.size ?? 0,
      },
      new Date(ano, mes - 1, dia),
    );
    if (campoFoto.dataset.reduzindo) encontrados.foto = "Aguarde a foto ficar pronta.";
    setErrosDaTela(encontrados);
    if (Object.keys(encontrados).length > 0) evento.preventDefault();
  }

  return (
    <form action={acao} onSubmit={aoEnviar} noValidate className="flex max-w-xl flex-col gap-5">
      <ErroGeral mensagem={erros.geral} />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Forma de pagamento</legend>
        <div className="flex flex-wrap gap-2">
          {formasManuais.map((f) => (
            <label key={f}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e3d3dc] px-4 py-2 text-sm has-checked:border-marca has-checked:bg-marca-clara">
              <input type="radio" name="forma" value={f} defaultChecked={valorDe(estado, "forma") === f}
                onChange={() => setForma(f)} className="accent-marca" />
              {rotuloDaForma[f]}
            </label>
          ))}
        </div>
        {erros.forma && <p className="text-sm text-rose-700">{erros.forma}</p>}
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Campo rotulo="Valor recebido (R$)" nome="valor" erro={erros.valor}
          dica="Confira com o que entrou de fato.">
          <input id="valor" name="valor" inputMode="decimal" autoComplete="off"
            defaultValue={valorDe(estado, "valor", valorSugerido.toFixed(2).replace(".", ","))}
            aria-invalid={!!erros.valor} className={estiloEntrada} />
        </Campo>
        <Campo rotulo="Data do pagamento" nome="pagoEm" erro={erros.pagoEm}>
          <input id="pagoEm" name="pagoEm" type="date" max={hoje} defaultValue={valorDe(estado, "pagoEm", hoje)}
            aria-invalid={!!erros.pagoEm} className={estiloEntrada} />
        </Campo>
      </div>

      <FotoComprovante erro={erros.foto}
        dica={forma ? orientacaoDaForma(forma) : "Escolha a forma de pagamento para ver qual foto anexar."} />

      <Botoes voltarPara="/mensalidades" />
    </form>
  );
}
