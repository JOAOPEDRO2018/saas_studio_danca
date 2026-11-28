import type { Metadata } from "next";
import { sair } from "../login/acoes";

export const metadata: Metadata = { title: "Sem acesso" };

// Para quem tem um crachá de login válido mas não é reconhecido pelo banco:
// fora da equipe, desligado (ativa = false) ou com a sessão encerrada porque a
// dona trocou a senha deste login (supabase/06-configuracoes.sql).
export default function PaginaSemAcesso() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-borda bg-superficie p-8 text-center">
        <h1 className="text-xl font-bold">Acesso encerrado</h1>
        <p className="mt-2 text-sm text-texto-medio">
          A senha deste login pode ter sido trocada. Entre de novo com a senha nova. Se não conseguir, fale com a dona do
          studio.
        </p>
        <form action={sair} className="mt-6">
          <button type="submit" className="h-11 w-full rounded-lg bg-marca font-semibold text-white hover:bg-marca-escura">
            Entrar de novo
          </button>
        </form>
      </div>
    </main>
  );
}
