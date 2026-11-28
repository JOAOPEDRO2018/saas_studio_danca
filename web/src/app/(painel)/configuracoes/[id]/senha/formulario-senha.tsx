"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { CampoSenha } from "@/components/campo-senha";
import { Campo, DescartaAoSair, ErroGeral } from "@/components/formulario";
import { validarTrocaDeSenha } from "@/lib/senha";
import { trocarSenha, type EstadoTrocaSenha } from "../../acoes";

const estadoInicial: EstadoTrocaSenha = { erros: {} };

// Sair da tela sem salvar descarta o que foi digitado (ver DescartaAoSair).
export function FormularioSenha({ alvoId }: { alvoId: string }) {
  return (
    <DescartaAoSair dados={alvoId}>
      <Formulario alvoId={alvoId} />
    </DescartaAoSair>
  );
}

function Formulario({ alvoId }: { alvoId: string }) {
  const [estado, acao] = useActionState(trocarSenha.bind(null, alvoId), estadoInicial);
  const [errosDaTela, setErrosDaTela] = useState<Record<string, string>>({});
  const erros: Record<string, string | undefined> = { ...estado.erros, ...errosDaTela };

  if (estado.trocada) {
    return (
      <div className="flex max-w-xl flex-col gap-3">
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Senha trocada. Os aparelhos com este login vão precisar entrar de novo.
        </p>
        <Link href="/configuracoes" className="font-semibold text-marca hover:text-marca-escura">Voltar para Configurações</Link>
      </div>
    );
  }

  // Confere aqui antes de enviar: o React limpa o formulário depois de cada
  // envio, e um erro de digitação não deve obrigar a digitar as três senhas
  // de novo. O servidor confere tudo outra vez.
  function aoEnviar(evento: React.FormEvent<HTMLFormElement>) {
    const dados = new FormData(evento.currentTarget);
    const encontrados = validarTrocaDeSenha({
      novaSenha: String(dados.get("novaSenha") ?? ""),
      repetir: String(dados.get("repetir") ?? ""),
      senhaAtual: String(dados.get("senhaAtual") ?? ""),
    });
    setErrosDaTela(encontrados as Record<string, string>);
    if (Object.keys(encontrados).length > 0) evento.preventDefault();
  }

  const aria = (nome: string) => (erros[nome] ? { "aria-invalid": true, "aria-describedby": `${nome}-erro` } : {});

  return (
    <form action={acao} onSubmit={aoEnviar} noValidate className="flex max-w-xl flex-col gap-5">
      <ErroGeral mensagem={erros.geral} />
      <Campo rotulo="Nova senha" nome="novaSenha" erro={erros.novaSenha} dica="Pelo menos 8 caracteres.">
        <CampoSenha id="novaSenha" name="novaSenha" autoComplete="new-password" {...aria("novaSenha")} />
      </Campo>
      <Campo rotulo="Repita a nova senha" nome="repetir" erro={erros.repetir}>
        <CampoSenha id="repetir" name="repetir" autoComplete="new-password" {...aria("repetir")} />
      </Campo>
      <Campo rotulo="Sua senha atual (dona)" nome="senhaAtual" erro={erros.senhaAtual} dica="Para confirmar que é você.">
        <CampoSenha id="senhaAtual" name="senhaAtual" autoComplete="current-password" {...aria("senhaAtual")} />
      </Campo>
      <Botoes />
    </form>
  );
}

function Botoes() {
  const { pending } = useFormStatus();
  return (
    <div className="flex gap-3">
      <button type="submit" disabled={pending}
        className="h-11 rounded-lg bg-marca px-6 font-semibold text-white hover:bg-marca-escura disabled:opacity-60">
        {pending ? "Trocando…" : "Trocar senha"}
      </button>
      <Link href="/configuracoes" className="flex h-11 items-center rounded-lg px-4 font-semibold text-texto-medio hover:bg-marca-clara">
        Cancelar
      </Link>
    </div>
  );
}
