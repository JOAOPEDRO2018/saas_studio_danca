"use client";

import { useActionState, useState } from "react";
import { Botoes, Campo, DescartaAoSair, ErroGeral, GrupoMarcar, OpcaoMarcar, estiloEntrada } from "@/components/formulario";
import { dataIso, ehMenor, lerNascimento } from "@/lib/cadastro";
import { quemPaga } from "@/lib/cobranca";
import type { Aluna, Turma } from "@/lib/dados";
import { formatarCep, formatarCpf, formatarWhatsapp } from "@/lib/formatar";
import { estadoInicial, marcadoEm, valorDe, type EstadoFormulario } from "@/lib/formulario";
import { salvarAluna } from "./acoes";

const diasDoMes = Array.from({ length: 28 }, (_, i) => i + 1);

// hojeIso: "hoje" do servidor (Brasília), para a idade calculada aqui no
// navegador ser a mesma que o servidor vai usar ao salvar.
type Props = { aluna?: Aluna; turmas: Turma[]; hojeIso: string };

// Sair da tela sem salvar descarta o que foi digitado (ver DescartaAoSair).
export function FormularioAluna(props: Props) {
  return (
    <DescartaAoSair dados={props}>
      <Formulario {...props} />
    </DescartaAoSair>
  );
}

function Bloco({ titulo, children, escondido = false }: { titulo: string; children: React.ReactNode; escondido?: boolean }) {
  // Escondido, o bloco continua no formulário: os campos são enviados com o
  // valor que já tinham, e salvar não apaga nada.
  return (
    <section hidden={escondido} className="flex flex-col gap-5">
      <h2 className="border-b border-borda pb-2 text-lg font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

function Entrada({ estado, nome, rotulo, padrao, dica, ...resto }: {
  estado: EstadoFormulario;
  nome: string;
  rotulo: string;
  padrao: string;
  dica?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const erro = estado.erros[nome];
  return (
    <Campo rotulo={rotulo} nome={nome} erro={erro} dica={dica}>
      <input id={nome} name={nome} autoComplete="off" defaultValue={valorDe(estado, nome, padrao)}
        aria-invalid={!!erro} className={estiloEntrada} {...resto} />
    </Campo>
  );
}

function Formulario({ aluna, turmas, hojeIso }: Props) {
  const [estado, acao] = useActionState(salvarAluna.bind(null, aluna?.id ?? null), estadoInicial);
  const { erros } = estado;
  const [ano, mes, dia] = hojeIso.split("-").map(Number);
  const hoje = new Date(ano, mes - 1, dia);

  // Bloco Responsável: aparece para menor de idade, quando ainda não há data de
  // nascimento, quando a aluna já tem algum dado de responsável (para nada
  // sumir da tela) e quando algum campo dele está com erro.
  const [nascimentoTexto, setNascimentoTexto] = useState(
    valorDe(estado, "dataNascimento", aluna?.dataNascimento ? dataIso(aluna.dataNascimento) : ""),
  );
  const nascimento = lerNascimento(nascimentoTexto, hoje);
  const jaTemResponsavel = [aluna?.responsavel, aluna?.responsavelCpf, aluna?.responsavelTelefone].some((valor) => !!valor);
  const erroNoResponsavel = !!(erros.responsavel || erros.responsavelCpf || erros.responsavelTelefone);
  const mostrarResponsavel = !nascimento || ehMenor(nascimento, hoje) || jaTemResponsavel || erroNoResponsavel;

  const [temRestricao, setTemRestricao] = useState(valorDe(estado, "temRestricao", aluna?.restricaoMedica ? "sim" : "nao"));

  // Na edição: o que falta para gerar a cobrança no Asaas (pelo que está salvo).
  const pagador = aluna ? quemPaga(aluna, hoje) : null;
  const falta = pagador && "falta" in pagador ? pagador.falta : null;

  const opcional = aluna ? "" : " (opcional)";

  return (
    <form action={acao} noValidate className="flex max-w-xl flex-col gap-8">
      {falta && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {falta}: a cobrança no Asaas não pode ser gerada.
        </p>
      )}
      <ErroGeral mensagem={erros.geral} />

      <Bloco titulo="Aluna">
        <Entrada estado={estado} nome="nome" rotulo="Nome completo" padrao={aluna?.nome ?? ""} />
        <Campo rotulo="Data de nascimento" nome="dataNascimento" erro={erros.dataNascimento}>
          <input id="dataNascimento" name="dataNascimento" type="date" max={hojeIso} min="1900-01-01"
            value={nascimentoTexto} onChange={(e) => setNascimentoTexto(e.target.value)}
            aria-invalid={!!erros.dataNascimento} className={estiloEntrada} />
        </Campo>
        <Entrada estado={estado} nome="cpf" rotulo="CPF" inputMode="numeric" placeholder="000.000.000-00"
          padrao={aluna?.cpf ? formatarCpf(aluna.cpf) : ""}
          dica={!nascimento ? "Obrigatório para maior de idade (é quem paga)."
            : ehMenor(nascimento, hoje) ? "Opcional para menor de idade." : "Maior de idade: é ela quem paga."} />
        <Entrada estado={estado} nome="whatsapp" rotulo="Telefone (WhatsApp)" type="tel" inputMode="tel"
          placeholder="(11) 98452-1100" dica="Com DDD."
          padrao={aluna ? formatarWhatsapp(aluna.whatsapp) : ""} />
        <Entrada estado={estado} nome="email" rotulo={`E-mail${opcional}`} type="email" inputMode="email"
          padrao={aluna?.email ?? ""} />
      </Bloco>

      <Bloco titulo="Endereço">
        <Entrada estado={estado} nome="endereco" rotulo={`Endereço (rua e número)${opcional}`} padrao={aluna?.endereco ?? ""} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Entrada estado={estado} nome="bairro" rotulo="Bairro" padrao={aluna?.bairro ?? ""} />
          <Entrada estado={estado} nome="cidade" rotulo="Cidade" padrao={aluna?.cidade ?? ""} />
        </div>
        <div className="grid grid-cols-[6rem_1fr] gap-5">
          <Entrada estado={estado} nome="uf" rotulo="UF" maxLength={2} placeholder="SP" className={`${estiloEntrada} uppercase`}
            padrao={aluna?.uf ?? ""} />
          <Entrada estado={estado} nome="cep" rotulo="CEP" inputMode="numeric" placeholder="00000-000"
            padrao={aluna?.cep ? formatarCep(aluna.cep) : ""} />
        </div>
      </Bloco>

      <Bloco titulo="Responsável" escondido={!mostrarResponsavel}>
        <p className="-mt-2 text-sm text-texto-medio">Menor de idade: o responsável é quem paga as mensalidades.</p>
        <Entrada estado={estado} nome="responsavel" rotulo="Nome do responsável" padrao={aluna?.responsavel ?? ""} />
        <Entrada estado={estado} nome="responsavelCpf" rotulo="CPF do responsável" inputMode="numeric"
          placeholder="000.000.000-00" padrao={aluna?.responsavelCpf ? formatarCpf(aluna.responsavelCpf) : ""} />
        <Entrada estado={estado} nome="responsavelTelefone" rotulo="Celular do responsável" type="tel" inputMode="tel"
          placeholder="(11) 98452-1100" padrao={aluna?.responsavelTelefone ? formatarWhatsapp(aluna.responsavelTelefone) : ""} />
      </Bloco>

      <Bloco titulo="Saúde">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">Tem alguma restrição médica?</legend>
          <div className="flex gap-2">
            {[["nao", "Não"], ["sim", "Sim"]].map(([valor, rotulo]) => (
              <label key={valor}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e3d3dc] px-4 py-2 text-sm has-checked:border-marca has-checked:bg-marca-clara">
                <input type="radio" name="temRestricao" value={valor} checked={temRestricao === valor}
                  onChange={() => setTemRestricao(valor)} className="accent-marca" />
                {rotulo}
              </label>
            ))}
          </div>
        </fieldset>
        <div hidden={temRestricao !== "sim"}>
          <Entrada estado={estado} nome="restricaoMedica" rotulo="Qual?" padrao={aluna?.restricaoMedica ?? ""} />
        </div>
      </Bloco>

      <Bloco titulo="Turmas e cobrança">
        <div className="grid gap-5 sm:grid-cols-2">
          <Campo rotulo="Dia do vencimento" nome="diaVencimento" erro={erros.diaVencimento}>
            <select id="diaVencimento" name="diaVencimento" defaultValue={valorDe(estado, "diaVencimento", aluna?.diaVencimento ?? 10)}
              aria-invalid={!!erros.diaVencimento} className={estiloEntrada}>
              {diasDoMes.map((d) => <option key={d} value={d}>Dia {d}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Valor da mensalidade (R$)" nome="valorMensalidade" erro={erros.valorMensalidade}>
            <input id="valorMensalidade" name="valorMensalidade" type="number" min={0} step="0.01" inputMode="decimal"
              defaultValue={valorDe(estado, "valorMensalidade", aluna?.valorMensalidade)}
              aria-invalid={!!erros.valorMensalidade} className={estiloEntrada} />
          </Campo>
        </div>

        <GrupoMarcar rotulo="Turmas">
          {turmas.map((t) => (
            <OpcaoMarcar key={t.id} nome="turmas" valor={t.id} rotulo={t.nome}
              marcado={marcadoEm(estado, "turmas", t.id, aluna?.turmaIds.includes(t.id) ?? false)} />
          ))}
        </GrupoMarcar>

        {aluna && (
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="ativa" value="sim" defaultChecked={marcadoEm(estado, "ativa", "sim", aluna.ativa)}
              className="mt-0.5 accent-marca" />
            <span>
              <strong>Aluna ativa</strong>
              <span className="block text-texto-fraco">
                Desmarque quando a aluna sair do studio. O histórico de mensalidades continua guardado.
              </span>
            </span>
          </label>
        )}
      </Bloco>

      <Botoes voltarPara="/alunas" />
    </form>
  );
}
