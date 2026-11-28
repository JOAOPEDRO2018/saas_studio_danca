// Mensagem que a tela de login mostra quando o Supabase recusa a entrada.
// Senha errada e e-mail inexistente têm a mesma mensagem, para não revelar
// quais e-mails têm acesso. Qualquer outro problema (banco fora do ar ou
// pausado, muitas tentativas seguidas) não é culpa da senha, e a mensagem diz
// isso, para ninguém trocar uma senha que estava certa.
export function mensagemDeErroDoLogin(codigo: string | undefined): string {
  if (codigo === "invalid_credentials") return "E-mail ou senha incorretos.";
  return "Não foi possível entrar agora. Tente de novo em instantes.";
}
