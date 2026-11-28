"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { estiloEntrada } from "@/components/formulario";
import { estadoInicial } from "@/lib/formulario";
import { conferirPagamento, desfazerPagamento } from "./acoes";

function BotaoEnviar({ children, perigo = false }: { children: React.ReactNode; perigo?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}
      className={`h-9 rounded-lg px-4 text-sm font-semibold disabled:opacity-60 ${
        perigo ? "border border-rose-300 text-rose-700 hover:bg-rose-50" : "bg-marca text-white hover:bg-marca-escura"
      }`}>
      {pending ? "Salvando…" : children}
    </button>
  );
}

// Conferir (um clique) e Desfazer (pede o motivo antes).
export function BotoesConferencia({ pagamentoId }: { pagamentoId: string }) {
  const [desfazendo, setDesfazendo] = useState(false);
  const [estado, desfazer] = useActionState(desfazerPagamento.bind(null, pagamentoId), estadoInicial);

  if (!desfazendo) {
    return (
      <div className="flex flex-wrap gap-2">
        <form action={conferirPagamento.bind(null, pagamentoId)}>
          <BotaoEnviar>Conferir</BotaoEnviar>
        </form>
        <button type="button" onClick={() => setDesfazendo(true)}
          className="h-9 rounded-lg px-3 text-sm font-semibold text-texto-medio hover:bg-marca-clara">
          Desfazer
        </button>
      </div>
    );
  }

  return (
    <form action={desfazer} noValidate className="flex flex-col gap-2">
      <label htmlFor={`motivo-${pagamentoId}`} className="text-sm font-semibold">Por que desfazer esta baixa?</label>
      <input id={`motivo-${pagamentoId}`} name="motivo" autoComplete="off" placeholder="Ex.: baixa na aluna errada"
        aria-invalid={!!estado.erros.motivo} className={estiloEntrada} />
      {(estado.erros.motivo || estado.erros.geral) && (
        <p className="text-sm text-rose-700">{estado.erros.motivo ?? estado.erros.geral}</p>
      )}
      <div className="flex gap-2">
        <BotaoEnviar perigo>Desfazer a baixa</BotaoEnviar>
        <button type="button" onClick={() => setDesfazendo(false)}
          className="h-9 rounded-lg px-3 text-sm font-semibold text-texto-medio hover:bg-marca-clara">
          Voltar
        </button>
      </div>
    </form>
  );
}
