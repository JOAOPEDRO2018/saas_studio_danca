import { Suspense } from "react";
import { FormularioLogin } from "./formulario-login";

// /login?senha=trocada: a dona acabou de trocar a própria senha e a sessão
// dela foi encerrada (ver (painel)/configuracoes/acoes.ts).
async function LoginComAviso({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { senha } = await searchParams;
  return <FormularioLogin aviso={senha === "trocada" ? "Senha trocada. Entre com a senha nova." : undefined} />;
}

// O endereço só é conhecido na visita: com o cacheComponents, quem lê o
// searchParams fica dentro de um <Suspense>, e o resto da página é estático.
export default function PaginaLogin(props: PageProps<"/login">) {
  return (
    <Suspense fallback={<FormularioLogin />}>
      <LoginComAviso searchParams={props.searchParams} />
    </Suspense>
  );
}
