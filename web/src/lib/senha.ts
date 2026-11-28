// Regras da senha nova na troca de senha (Configurações, só a dona). Funções
// puras, testadas em senha.test.ts (npm test). A senha nunca é aparada: um
// espaço digitado faz parte dela, como no login.

export const tamanhoMinimoSenha = 8;
// Limite do bcrypt, que o Supabase usa para guardar a senha. Letra com acento
// ocupa 2 bytes.
export const bytesMaximoSenha = 72;

export type EntradaTrocaSenha = { novaSenha: string; repetir: string; senhaAtual: string };
export type ErrosTrocaSenha = Partial<Record<keyof EntradaTrocaSenha, string>>;

// Objeto vazio = tudo certo.
export function validarTrocaDeSenha(e: EntradaTrocaSenha): ErrosTrocaSenha {
  const erros: ErrosTrocaSenha = {};
  if ([...e.novaSenha].length < tamanhoMinimoSenha) {
    erros.novaSenha = `A senha precisa ter pelo menos ${tamanhoMinimoSenha} caracteres.`;
  } else if (new TextEncoder().encode(e.novaSenha).length > bytesMaximoSenha) {
    erros.novaSenha = `A senha pode ter no máximo ${bytesMaximoSenha} caracteres (sem acento).`;
  }
  if (e.repetir !== e.novaSenha) erros.repetir = "As senhas não são iguais.";
  if (!e.senhaAtual) erros.senhaAtual = "Informe a sua senha atual.";
  return erros;
}

// O Supabase recusou gravar a senha nova.
export function mensagemDoErroDeSenha(codigo: string | undefined): string {
  if (codigo === "same_password") return "A senha nova precisa ser diferente da atual.";
  if (codigo === "weak_password") return "Senha fraca demais. Use uma senha mais longa, com letras e números.";
  return "Não foi possível trocar a senha agora. Tente de novo em instantes.";
}
