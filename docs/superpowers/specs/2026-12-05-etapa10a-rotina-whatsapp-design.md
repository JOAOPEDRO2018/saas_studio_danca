# Etapa 10a — Cobrança automática às 9h e WhatsApp pelo Asaas (v0.10.0)

Data: 05/12/2026. Situação: aguardando aprovação do usuário (checagem do construtor feita).

## Para que serve

O fluxo combinado com o cliente ([docs/plano.md](../../plano.md), "Fluxo de cobrança") é: um dia depois do
vencimento, se a mensalidade não foi paga, o sistema gera o boleto/Pix e avisa a aluna (ou o responsável) pelo
WhatsApp; quando ela paga, o Asaas dá a baixa sozinho (já feito na Etapa 9).

Hoje a cobrança só nasce quando alguém aperta um botão na tela Mensalidades, e o Asaas não avisa ninguém
(clientes criados com `notificationDisabled: true`). A 10a fecha o fluxo:

1. **Uma rotina diária às 9h (Brasília), todos os dias**, gera as cobranças das mensalidades atrasadas, sem
   ninguém apertar nada.
2. **O próprio Asaas manda o WhatsApp** (recurso de notificações dele, ≈R$ 0,55 por mensagem).
3. O usuário (desenvolvedor) quer **receber o WhatsApp de verdade no próprio celular** para mostrar ao cliente que
   funciona. Como o sandbox do Asaas não envia WhatsApp ("O envio não é realizado no Sandbox devido ao custo da
   mensageria", docs.asaas.com/docs/o-que-pode-ser-testado), o teste usa uma **conta real (produção) do Asaas no
   CPF do usuário, só para o teste**, com um **modo de teste** que impede qualquer cobrança ou mensagem para outra
   pessoa.

## Decisões do usuário (como foram tomadas)

- WhatsApp pelo recurso de notificação do Asaas, para começar; WhatsApp Business próprio fica para depois.
- Três mensagens, só por WhatsApp (e-mail, SMS e ligação desligados):
  1. **cobrança criada** (com o link do boleto/Pix);
  2. **cobrança vencida**, uma vez, 1 dia depois do vencimento da cobrança;
  3. **pagamento recebido** (vale como recibo).
  Sem lembrete antes do vencimento e sem novos avisos em 7/15/30 dias.
- Rotina às **9h, todos os dias** (fim de semana incluído), por estar em horário comercial.
- Abordagem **A**: EventBridge Scheduler → Lambda pequena → endereço protegido do sistema, que trabalha em lotes.
- A rotina (e o lote) cobra **só alunas ativas**. Mensalidade atrasada de quem saiu: a dona decide como cobrar
  (o botão "Gerar cobrança" da mensalidade continua funcionando para qualquer aluna).
- Testes de WhatsApp **nunca** usam os números do sistema; só o número do usuário, que ele mesmo digita (na tela e
  no `.env`/Amplify), nunca no código, no git ou no chat.
- Conta real do Asaas **no CPF do usuário, só para o teste**. A conta do studio (no nome da dona) continua na
  Etapa 12; a troca é só de variáveis e do cadastro do aviso de pagamento.
- No teste em conta real, quem paga a cobrança é o próprio usuário, com o **CPF real dele** (digitado por ele na
  tela). Um CPF inventado poderia ser de uma pessoa que existe. A aluna de teste é apagada depois.
- Divisão: **10a agora**; **10b depois** (logo após a 10a funcionar, antes da Etapa 11): mensalidades das 3h saem
  do pg_cron para a AWS, e a limpeza dos logs de mais de 1 ano com cópia por e-mail (SES).

## Objetivos

- Rotina diária às 9h que gera as cobranças atrasadas (mesma regra do botão "Gerar cobranças atrasadas"), só de
  alunas ativas, sem estourar o limite de tempo do servidor da Amplify.
- Notificações do cliente no Asaas configuradas para exatamente as três mensagens, só por WhatsApp.
- Modo de teste que, numa conta real, só deixa cobrar e avisar quem paga com o número de teste.
- Trava "falha fechada": numa conta real, sem o modo de teste e sem a liberação explícita, o sistema não cria
  cobrança nenhuma.
- Troca de conta do Asaas (sandbox → conta de teste → conta da dona) sem deixar o banco apontando para clientes e
  cobranças da conta anterior.

## Fora do escopo (não fazer)

- Recibo da baixa manual (o Asaas só avisa pagamentos que passam por ele): fica para quando houver WhatsApp
  Business.
- Tudo da 10b (mensalidades na AWS, limpeza dos logs, e-mail pelo SES).
- Alerta por e-mail quando a rotina falhar (depende do SES da 10b). Nesta etapa, as falhas ficam no log da Lambda
  (CloudWatch) e as cobranças criadas aparecem na tela e nos Logs como "rotina automática".
- Mudar o texto das mensagens: o texto é o padrão do Asaas.

## O que nunca pode acontecer (anti-objetivos)

- Uma mensagem ou um boleto real para uma aluna de demonstração ou para qualquer número que não seja o de teste.
- O número do usuário, o CPF dele, chaves ou senhas no código, no git, em log, em URL ou em mensagem de erro.
- A Lambda conter regra de cobrança (a regra fica num lugar só, no sistema).
- A rotina repetir para sempre a mesma mensalidade que falha.

## Abordagens consideradas

- **A) EventBridge Scheduler → Lambda pequena → `POST /api/rotina` com senha (escolhida).** O sistema faz o
  trabalho com o código já testado; a Lambda só "aperta o botão" e repete enquanto o sistema disser que falta.
- B) Lambda com o código de cobrança empacotado: até 15 min de prazo, mas duas publicações por mudança e chaves
  em dois lugares.
- C) EventBridge chamando o endereço direto (API destination): desiste depois de 5 s, pouco para várias cobranças.
- Descartada: pg_cron + pg_net (senha dentro do banco; vai contra aprender AWS; a 10b refaria).

## Desenho

### 1. Modo de teste e liberação (variáveis)

- `ASAAS_WHATSAPP_TESTE`: celular de teste (DDD + número; com ou sem 55, com ou sem pontuação; o sistema compara
  só os dígitos, sem o 55). **Preenchida = modo de teste**, em qualquer conta: só quem paga com esse celular recebe
  cobrança e notificação; para os outros, nada vai ao Asaas.
- `ASAAS_LIBERAR_TODOS=sim`: só na produção de verdade (Etapa 12).
- Regra "falha fechada": se `ASAAS_URL` não é sandbox, `ASAAS_WHATSAPP_TESTE` está vazia e `ASAAS_LIBERAR_TODOS`
  não é `sim`, a configuração do Asaas é recusada (erro claro, nenhuma cobrança). No sandbox sem a variável, tudo
  continua como hoje (cobra todo mundo, notificações desligadas).
- Notificação ligada para um pagador = (modo de teste **e** é o celular de teste) **ou** (conta real **e**
  liberada). Nos outros casos, desligada.

### 2. Cliente do Asaas e notificações

- `clientes_asaas` ganha `telefone` e `notificacoes` (boolean): o que foi configurado no Asaas da última vez.
- Antes de cada cobrança, `clienteDe` compara o pagador com a linha salva. Se é novo, se o celular mudou ou se o
  estado desejado das notificações mudou: cria/acha o cliente, atualiza o celular no Asaas, configura as
  notificações e grava a linha. Assim, troca de celular do responsável não deixa a mensagem indo para o número
  antigo.
- Configurar notificações = `GET /customers/{id}/notifications` e um `PUT /notifications/batch`:
  - **ligadas** (`enabled: true`, só `whatsappEnabledForCustomer: true`, os outros canais `false`, inclusive os
    avisos ao studio por e-mail/SMS): `PAYMENT_CREATED`; `PAYMENT_OVERDUE` que dispara no dia em que a cobrança
    vence sem pagamento (1 dia depois do vencimento; na lista padrão é a de `scheduleOffset` 0 — conferir no
    sandbox); `PAYMENT_RECEIVED`;
  - **desligadas** (`enabled: false`): todas as outras, inclusive a segunda `PAYMENT_OVERDUE` (7 dias).
  - Notificação desligada para o pagador: todas com `enabled: false`.
- Cliente novo continua nascendo com `notificationDisabled: true` quando a notificação deve ficar desligada. Quando
  deve ficar ligada, nasce com `false` e a configuração em lote acontece **antes** de criar a cobrança; se a
  configuração falhar, a cobrança não é criada (fica para a próxima vez).
- A confirmar no sandbox (primeira tarefa do plano): se `notificationDisabled` pode ser mudado depois
  (`POST /customers/{id}`) e se ele prevalece sobre o `enabled` das notificações; a lista real de notificações de
  um cliente novo e os `scheduleOffset` dela. O desenho acima se ajusta ao que o sandbox mostrar.

### 3. Geração (lote e botões)

- `gerarCobrancas` passa a aceitar:
  - no lote (sem `mensalidadeIds`), **só alunas ativas** — vale para a rotina e para o botão "Gerar cobranças
    atrasadas";
  - um cursor: candidatas em **ordem de id**, a partir de um id (`aPartirDe`), parando quando acabar um orçamento
    de tempo (≈15 s); devolve `proximo` (o id para continuar) ou `null` se acabou. Cada mensalidade é tentada no
    máximo uma vez por rotina, mesmo se falhar ou faltar dado.
  - um novo grupo no resultado: `foraDoTeste` (quantas foram puladas pelo modo de teste, sem nomes).
- Botão de uma mensalidade, no modo de teste e com pagador fora do teste: mensagem "Modo de teste: só o celular de
  teste recebe cobranças."
- Botão "Gerar cobranças atrasadas" *(decisão minha)*: a tela chama a ação de novo com o `proximo` até vir `null`
  (cada chamada fica dentro do limite da Amplify) e mostra os totais somados no fim. A pessoa clica uma vez só.

### 4. Endereço da rotina — `POST /api/rotina`

- Senha no cabeçalho `Authorization: Bearer <ROTINA_TOKEN>`, conferida com `tokenConfere`. Sem senha certa: 401.
- Corpo opcional `{ "aPartirDe": "<id>" }`. Resposta: `{ geradas, semDados, falhas, foraDoTeste, proximo }`, só
  números e o id (sem nomes de alunas, que são dados pessoais).
- `pedidaPor` nulo (aparece como "rotina automática" nos Logs). `hoje` = dia de Brasília.
- Fora do login: o matcher do `proxy.ts` exclui `api/rotina$`, como o aviso do Asaas.

### 5. AWS (Ohio, us-east-2)

- **Lambda** `isadance-rotina-diaria` (Node.js, código de ~30 linhas guardado em `aws/rotina-diaria/index.mjs` e
  colado pelo usuário no console): lê `ROTINA_URL` e `ROTINA_TOKEN` das variáveis dela; chama o endereço,
  repassa `proximo` até vir `null`, com no máximo 12 chamadas (12 × ≈15 s cabe nos 5 min); escreve no log só os
  totais. Tempo limite da Lambda: 5 min.
- *(Decisões minhas)* **O que é falha da Lambda:** só quando o sistema não responde, responde erro (não 200) ou o
  limite de chamadas acaba antes de `proximo` vir `null`. `falhas > 0` (o Asaas recusou uma cobrança, faltou
  dado) **não** é falha da rotina: aparece na tela Mensalidades, como hoje, e a mensalidade é tentada de novo no dia
  seguinte (até sair da janela de 30 dias). **Novas tentativas:** até 2, dentro de 1 hora. *(Corrigido na revisão
  final: o agendador chama a Lambda sem esperar a resposta, então quem repete depois de um erro é a configuração de
  invocação assíncrona da Lambda — 2 tentativas, idade máxima 1 h; a política do agendador só cobre não conseguir
  chamar a Lambda.)* Repetir a rotina inteira é seguro: as já cobradas não
  são mais candidatas e o índice `cobrancas_uma_aberta` impede cobrança dupla.
- **EventBridge Scheduler** `isadance-cobranca-9h`: `cron(0 9 * * ? *)`, fuso `America/Sao_Paulo`, alvo a Lambda.
- O `README` ganha o passo a passo no console (o usuário faz; eu explico cada tela). Nunca clicar em "Ativar
  recursos avançados".

### 6. Troca de conta do Asaas

- Script `web/scripts/trocar-conta-asaas.ts` (rodado pelo usuário, com a chave secreta do Supabase): apaga as
  linhas de `clientes_asaas` e marca como `cancelada` as cobranças `aberta`/`cancelamento_pendente` da conta
  anterior (no Asaas antigo elas ficam como estão; no sandbox isso não importa). Os Logs registram como
  "Sistema". Serve também para a Etapa 12 e para voltar ao sandbox.
- Variáveis na Amplify e no `.env.local`: `ASAAS_URL` de produção (`https://api.asaas.com/v3`), chave nova (sem
  permissão de saque), `ASAAS_WEBHOOK_TOKEN` novo e o aviso cadastrado no painel novo, `ASAAS_WHATSAPP_TESTE`,
  `ROTINA_TOKEN`. O `amplify.yml` passa a exigir `ROTINA_TOKEN` e a repassar as variáveis novas.
- Enquanto a conta de teste estiver ligada, o `.env.local` aponta para a mesma conta e o mesmo modo de teste (o
  banco é um só). `verificar-asaas.ts` recusa rodar fora do sandbox.

### 7. Roteiro do teste do usuário

1. Antes da troca, tudo verificado no sandbox (testes, `verificar-asaas.ts` ampliado, rotina chamada à mão).
2. Conta real aprovada → chave e aviso de pagamento cadastrados → variáveis → `trocar-conta-asaas.ts` → publicar.
3. O usuário cadastra pela tela uma aluna de teste maior de idade, ativa, com o celular e o CPF dele e mensalidade
   de R$ 5,00 (mínimo do Asaas).
4. Um script move a mensalidade dela para vencida ontem (procura pela aluna de teste pelo celular de teste, sem
   imprimir dados).
5. Às 9h a rotina gera a cobrança → **WhatsApp "cobrança criada"**. Um dia depois do vencimento dela (3 dias) →
   **"cobrança vencida"**. Se o usuário pagar (opcional, ≈R$ 2 de tarifa) → **"pagamento recebido"** e baixa
   automática.
6. Depois: script `web/scripts/apagar-aluna-teste.ts` (rodado pelo usuário; acha a aluna pelo celular de teste,
   sem imprimir dados) apaga, de baixo para cima, pagamentos, cobranças, mensalidades, a linha de `clientes_asaas`
   e a aluna. A exclusão é travada no banco de propósito (`on delete restrict`, gatilhos de pagamento): o script
   respeita a ordem e, se alguma trava recusar, para e explica, sem desligar trava nenhuma.
   **Decisão do usuário (opção A):** o CPF e o celular dele ficam nos Logs (que ninguém apaga antes de 1 ano) até a
   Etapa 12, quando os Logs são zerados. Até lá, a tela de Logs com esse registro não é mostrada à cliente.

## Custos

Tabela da conta real (conferida pelo usuário em 05/12/2026):
- WhatsApp: **R$ 0,55 por mensagem entregue** → até R$ 1,65 por cobrança (3 mensagens).
- E-mail e SMS: R$ 0,99 por cobrança paga — mais um motivo para ficarem desligados.
- Boleto pago: R$ 1,08 (promocional até 05/03/2027; depois R$ 2,15).
- Transferência para banco: R$ 5,00; Pix de saída: gratuito.
No teste: R$ 1,10 a R$ 1,65 em mensagens, mais R$ 1,08 se pagar por boleto. AWS: Lambda e Scheduler ficam no
nível gratuito.

## Restrições

- LGPD: CPF, nascimento, celular, restrição médica e o corpo dos avisos nunca vão para log, console, URL ou erro.
- Chave do Asaas nunca com permissão de saque; chaves nunca impressas.
- SQL novo é rodado pelo usuário no SQL Editor antes do push.
- Testes com `node:test` em `src/lib/*.test.ts`; regras puras separadas do acesso à rede.
- Versão 0.10.0 (CHANGELOG, `package.json`, tag).

## Perguntas em aberto (não bloqueiam a 10a)

- (a) Pagamento em dobro seguido de a dona desfazer a baixa manual.

## Deixado para quem constrói

- Nomes internos de funções e tipos; o orçamento de tempo exato do lote (≈15 s, abaixo do limite da Amplify);
  formato exato do log da Lambda (só totais).
