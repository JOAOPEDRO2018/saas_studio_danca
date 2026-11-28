# Configurações da dona e olho na senha (desenho curto)

## Intenção

- **Olho na senha:** quem digita a senha pode conferir o que digitou antes de entrar, sem errar várias vezes.
- **Configurações:** a dona vê quem tem acesso ao sistema e troca a senha de qualquer login sozinha, sem depender de ninguém de fora. Exemplos: a recepção esqueceu a senha; uma recepcionista saiu e a senha precisa mudar.
- O login é do **cargo**, não da pessoa. Sempre existem o login da dona e o da recepção, e quem usa o login da recepção pode mudar.

## Objetivos

1. Botão de olho em todo campo de senha (login e Configurações): mostra ou esconde o que foi digitado.
2. Aba **Configurações**, só da dona, com a lista dos logins da equipe: nome, perfil (Dona / Recepção), e-mail usado para entrar e se o login está ativo.
3. **Trocar senha** em cada login, incluindo o da própria dona.

## Fora do escopo

- Ver a senha atual de alguém. É impossível: o Supabase guarda só um "embaralhado" sem volta.
- Cadastrar ou desligar logins pela tela. Continua pelo Supabase, como diz o `web/README.md`.
- A recepção trocar a própria senha. Quem troca é a dona.
- "Esqueci minha senha" por e-mail.

## O que não pode acontecer

- A recepção conseguir trocar senha, mesmo chamando o servidor direto, sem a tela.
- Alguém que pegue o computador com a dona logada trocar as senhas sem saber a senha dela.
- A senha (nova ou atual) aparecer em log, mensagem de erro ou endereço da página.

## Abordagens consideradas

- **A (escolhida pelo usuário):** a dona define a senha nova na tela e confirma com a senha atual dela. O servidor confere que é a dona e que a senha dela está certa, e grava a nova com a chave secreta (`auth.admin.updateUserById`). É um caminho só para os dois logins, funciona na hora e não precisa de e-mail.
- **B:** igual à A, mas a dona troca a própria senha pelo caminho do usuário logado. Seriam dois mecanismos para a mesma tela, sem ganho.
- **C:** link de troca por e-mail. Precisa de um servidor de e-mail, e não combina com login por cargo. Descartada.

## Decisões do usuário

- Só nomes e troca de senha (sem cadastrar ou desligar pela tela).
- Abordagem A.
- Ao trocar a senha de um login, **todos os aparelhos conectados com ele saem** do sistema, inclusive o computador do balcão. Quem estiver lá entra de novo com a senha nova.

## Como funciona (proposta, a conferir na aprovação)

**Tela `/configuracoes`**
- Item "Configurações" no menu, só para a dona.
- Para a recepção, a página "não existe", como Logs e Conferência.

```
Configurações
Logins da equipe
┌──────────────┬──────────┬────────────────────────┬────────┬──────────────┐
│ Nome         │ Perfil   │ E-mail para entrar     │ Acesso │              │
├──────────────┼──────────┼────────────────────────┼────────┼──────────────┤
│ Isa          │ Dona     │ isa@...                │ ativo  │ Trocar senha │
│ Recepção     │ Recepção │ recepcao@...           │ ativo  │ Trocar senha │
└──────────────┴──────────┴────────────────────────┴────────┴──────────────┘
```

**"Trocar senha"** abre um formulário com três campos, todos com o olho:

| Campo | Para quê |
|---|---|
| Nova senha | a senha nova do login escolhido |
| Repita a nova senha | conferir que não houve erro de digitação |
| Sua senha atual (dona) | confirmar que é mesmo a dona |

**Regras**
- A nova senha tem **no mínimo 8 caracteres**, e as duas precisam ser iguais.
- A senha da dona é conferida no servidor com um login de teste que não mexe na sessão aberta.
- Mensagens de erro:
  - "Sua senha atual não confere."
  - "As senhas não são iguais."
  - "A senha precisa ter pelo menos 8 caracteres."

**Depois de trocar**
- O banco apaga as sessões daquele login com uma função nova, que só o servidor pode chamar.
- Se a senha trocada foi a da recepção, aparece a mensagem "Senha trocada. Os aparelhos com este login vão precisar entrar de novo.".
- Se foi a da própria dona, ela sai do sistema e cai no login com o aviso "Senha trocada. Entre com a senha nova.".

**Log**
- Ação nova **"trocou a senha"**: quem trocou, de qual login e quando. Nunca a senha.
- A tentativa com a senha atual errada também entra no log.

**Banco**
- Arquivo novo `supabase/06-configuracoes.sql` com:
  - a ação nova no log;
  - a função que encerra as sessões.

## Decisões minhas (o usuário pode corrigir)

- Mínimo de 8 caracteres (o padrão do Supabase é 6).
- A dona confirma com a senha dela em **toda** troca, não só na dela.
- **Versão 0.8.1:** a 0.8.0 é publicada antes e separada. O número do meio fica reservado para as etapas do plano, então este extra da etapa 8 vira 0.8.1.

## Testes

- Testes automáticos:
  - as regras da senha (tamanho e as duas iguais);
  - a recepção recebe "página não encontrada";
  - a recepção não consegue chamar a troca de senha nem a função que encerra sessões.
- A troca de verdade só dá para testar com um login de teste. Ver a pergunta na aprovação: criar e apagar um login temporário no Supabase precisa de autorização.
