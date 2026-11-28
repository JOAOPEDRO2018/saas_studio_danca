"use client";

import { useState } from "react";
import { estiloEntrada } from "./formulario";

// Campo de senha com o botão de olho, que mostra ou esconde o que foi
// digitado. Usado no login e na troca de senha (Configurações).
export function CampoSenha({ id, name, autoComplete, className = "", ...aria }: {
  id: string;
  name: string;
  autoComplete: string;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [visivel, setVisivel] = useState(false);
  return (
    <div className={`relative ${className}`}>
      <input id={id} name={name} type={visivel ? "text" : "password"} required autoComplete={autoComplete}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${estiloEntrada} pr-11`} {...aria} />
      <button type="button" onClick={() => setVisivel((v) => !v)}
        aria-label={visivel ? "Esconder senha" : "Mostrar senha"} aria-pressed={visivel} aria-controls={id}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-texto-medio hover:text-marca focus-visible:outline-2 focus-visible:outline-marca">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {visivel && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}
