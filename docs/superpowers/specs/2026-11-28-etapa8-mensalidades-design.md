# Etapa 8: mensalidades automáticas, baixa manual com comprovante e campo Responsável

Desenho combinado em 27–28/11/2026. Versão alvo: **0.8.0**.

## Por quê

A cobrança automática (Etapas 9 e 10: Asaas e WhatsApp) parte das mensalidades de cada mês. Hoje elas só existem se alguém as cria no banco, e a planilha do studio é preenchida à mão. Esta etapa faz o sistema criar as mensalidades sozinho e dá à equipe um jeito **controlado** de registrar pagamentos recebidos na mão. A maior preocupação do dono do projeto é o **desvio de dinheiro**: uma baixa manual não pode ser só um clique sem respaldo.

## Objetivos

1. **Gerar as mensalidades sozinho:** todo dia, de madrugada, cada aluna ativa recebe a mensalidade do mês corrente, se ainda não tiver, com o valor e o dia de vencimento do cadastro.
2. **Baixa manual com comprovante obrigatório:** registrar pagamento recebido no studio (dinheiro, Pix direto ou cartão na maquininha), sempre com a foto do comprovante.
3. **Conferência mensal da dona:** uma tela onde a dona vê as baixas manuais ainda não conferidas, com a foto e os totais por pessoa e por forma, e confere ou desfaz cada uma.
4. **Multa única de 2%** por atraso, sem juros: aparece no valor das atrasadas e é sugerida na baixa.
5. **Campo Responsável** (opcional) no cadastro da aluna.

## Fora desta etapa (não-objetivos)

- Asaas (Etapa 9) e WhatsApp, incluindo o recibo ao responsável (Etapa 10).
- Importar a planilha real (Etapa 12).
- Valor proporcional, juros por dia, desconto ou edição do valor de uma mensalidade, apagar mensalidade.
- Verificar o conteúdo da foto: o sistema só garante que há uma imagem.
- Gerar meses passados ou futuros: só o mês corrente.

## Anti-objetivos (seria um fracasso mesmo funcionando)

- Recepção conseguir alterar ou apagar uma baixa, mudar `paga_em` ou apagar uma mensalidade, **inclusive fora da tela** (com o login dela direto na API do Supabase).
- Gravar uma baixa manual sem foto.
- Foto de comprovante acessível por quem não é da equipe (traz nome, CPF e banco do responsável: LGPD).
- Mensalidade duplicada, ou cobrança de um mês anterior à entrada da aluna.

## Regras de negócio (decididas com o cliente)

- **Primeira mensalidade = primeiro vencimento a partir da data de entrada.** Entrou em 20/11 com vencimento dia 10: a primeira é 10/12. Entrou em 05/11: é 10/11. Aluna **reativada** segue a mesma regra, contando da data da reativação. Os meses em que a aluna esteve inativa não são cobrados.
- O valor fica gravado em cada mensalidade. Reajuste no cadastro só vale para os meses gerados depois.
- Inativar uma aluna não apaga mensalidades em aberto: a dívida continua.
- **Multa:** 2% sobre o valor, uma vez só, quando hoje é depois do vencimento. Arredondamento para centavos. Sem juros. O 2% fica numa constante única no código.
- **Baixa manual:**
  - forma `dinheiro`, `pix` ou `cartao`;
  - valor recebido: vem sugerido (com multa se atrasada) e a pessoa confirma ou corrige;
  - data do pagamento: padrão hoje, nunca no futuro;
  - foto obrigatória;
  - qualquer pessoa da equipe registra;
  - depois de gravada, ninguém da recepção altera.
- **Orientação na tela:** Pix → print do comprovante; cartão → foto do recibo da maquininha; dinheiro → foto do recibo assinado pelo responsável; sem recibo → foto do dinheiro recebido.
- A mensalidade aparece como **paga** desde a baixa (para ninguém cobrar de novo). "A conferir" é um selo à parte.
- **Só a dona** confere e desfaz. Desfazer exige um motivo. Tudo vai para os Logs.
- A baixa feita pela própria dona também entra "a conferir" (ela confere na hora, se quiser).

## Abordagens consideradas (quem dispara a geração)

Todas usam uma função única e idempotente no banco, `gerar_mensalidades()`, que pode rodar várias vezes sem duplicar (`unique (aluna_id, referencia)` + `on conflict do nothing`).

- **A) Agendador do Supabase (pg_cron), diário às 03:00 de Brasília. Escolhida.** Não custa nada, funciona já e não depende da AWS. Rodar todo dia cobre aluna nova e reativada no meio do mês, e um dia que falhe é corrigido no seguinte. Se o Supabase gratuito pausar, o agendador para junto, mas aí o sistema todo também está fora.
- B) Gerar quando alguém abre a tela. Descartada: se ninguém abrir, nada é gerado, e a tela ficaria mais lenta, misturando leitura com gravação.
- C) Antecipar a EventBridge + Lambda da Etapa 10. Descartada por ora: traria uma parte grande da AWS só para chamar uma função.

**Transição:** na Etapa 10, a Lambda diária chama a mesma função antes de cobrar, e o pg_cron é desligado (`select cron.unschedule('gerar-mensalidades');`). Assim a ordem fica garantida: primeiro gerar, depois cobrar.

## O que muda (decidido)

### Banco: novo script `supabase/05-mensalidades.sql`

**`alunas`**:
- `responsavel text null`;
- `cobrar_desde date not null`, que é a data de entrada ou de reativação.
  - Linhas existentes: `criada_em` convertido para o dia de Brasília.
  - Novas: o dia de hoje em Brasília (`(now() at time zone 'America/Sao_Paulo')::date`).
  - Um trigger atualiza para hoje quando `ativa` passa de false para true.

**Nova tabela `pagamentos`** (histórico das baixas; uma baixa é um INSERT):

| coluna | tipo |
|---|---|
| `id` | uuid pk |
| `mensalidade_id` | uuid → mensalidades, `on delete restrict` |
| `forma` | text check in (`dinheiro`, `pix`, `cartao`, `asaas`). `asaas` só pela chave secreta, na Etapa 9 |
| `valor_recebido` | numeric(10,2) > 0 |
| `pago_em` | date not null, `<=` hoje em Brasília |
| `comprovante` | text: caminho no Storage. Obrigatório quando a forma é `dinheiro`, `pix` ou `cartao` |
| `registrado_por` | uuid → equipe |
| `registrado_em` | timestamptz default now() |
| `conferido_por`, `conferido_em` | só a dona |
| `desfeito_por`, `desfeito_em`, `motivo_desfeito` | só a dona; motivo obrigatório quando desfeito |

- Índice único parcial: no máximo um pagamento **não desfeito** por mensalidade.
- Um trigger mantém `mensalidades.paga_em` = `pago_em` do pagamento ativo, e null ao desfazer. As telas e o Painel continuam lendo `paga_em`.

**RLS e travas:**
- `mensalidades`: equipe só **lê**. A geração (pg_cron roda como `postgres`) e o trigger de pagamento gravam por fora do RLS. Isso troca a policy `for all` atual.
- `pagamentos`:
  - equipe lê;
  - equipe insere só com `registrado_por = auth.uid()`, forma `dinheiro`/`pix`/`cartao` e comprovante preenchido;
  - só a dona atualiza (`eh_dona()`), e um trigger recusa mudança em qualquer coluna além de conferido_* e desfeito_*;
  - ninguém apaga.
- **Logs:** o trigger `registrar_alteracao` passa a valer em `pagamentos`. O "onde" é "Aluna, AAAA-MM". Rótulos novos em `logs-formatar.ts` para os campos novos (responsável, cobrar desde, forma, valor recebido, comprovante, conferido, desfeito, motivo).

**Função `gerar_mensalidades(p_aluna uuid default null) returns integer`** (quantas criou):
- Para cada aluna ativa (ou só `p_aluna`), cria a mensalidade da referência do mês corrente em Brasília, com:
  - `vencimento = make_date(ano, mês, dia_vencimento)`;
  - `valor = valor_mensalidade`.
- Só cria **se `vencimento >= cobrar_desde`**.
- O pg_cron agenda `'0 6 * * *'` (06:00 UTC = 03:00 Brasília).
- O servidor também chama a função para a aluna logo depois de cadastrar ou reativar, assim a mensalidade aparece na hora, sem esperar a madrugada.
- Só o servidor executa a função: `revoke` de `public`/`anon`/`authenticated`.

**Storage:**
- Balde **privado** `comprovantes`, limite de 2 MB por arquivo, tipos `image/jpeg`, `image/png`, `image/webp`.
- Caminho: `AAAA/MM/<id do pagamento>.jpg`.
- Policies em `storage.objects`: equipe insere e lê no balde; ninguém atualiza nem apaga.
- A dona vê a foto por link assinado de 5 minutos.

### Telas

- **Mensalidades:**
  - atrasada mostra "R$ 120,00 + 2% = R$ 122,40";
  - não paga ganha **Dar baixa**;
  - paga manual mostra forma e selo **a conferir** / **conferida**.
- **Dar baixa** (`/mensalidades/[id]/baixa`):
  - campos: forma (dinheiro, Pix ou cartão), valor recebido (sugerido), data do pagamento, foto (`accept="image/*"`, abre a câmera no celular) e orientação conforme a forma;
  - no navegador, a foto é reduzida para JPEG de até ~1600 px antes do envio (fica com ~200–300 KB e converte o HEIC do iPhone);
  - a Server Action valida tudo de novo, envia a foto ao Storage e grava o pagamento;
  - envolver no `DescartaAoSair`, como os outros formulários.
- **Conferência** (`/conferencia`, só a dona, como os Logs):
  - lista das baixas manuais não conferidas (qualquer mês), com aluna, referência, forma, valor, data, quem registrou e um botão para ver a foto;
  - totais **por pessoa e por forma** (o dinheiro que cada pessoa deve ter entregue);
  - botões **Conferir** e **Desfazer** (este pede o motivo).
- **Cadastro da aluna:** campo **Responsável** (opcional). Na lista de alunas aparece abaixo do nome.
- **Painel:** "Recebido no mês" passa a somar o valor recebido, quando houver, em vez do valor da mensalidade.

### Verificação

- Testes de unidade (`npm test`) para:
  - o valor com multa;
  - a orientação por forma;
  - a validação da baixa (data futura, valor ≤ 0, sem foto).
- Script `web/scripts/verificar-mensalidades.ts`, no mesmo estilo do `verificar-logs.ts`. Contra o banco, com dados de teste que ele mesmo cria e remove, prova:
  - a regra da primeira mensalidade (antes, no dia e depois do vencimento; reativação);
  - a idempotência;
  - que a recepção não altera `paga_em`, não apaga mensalidade nem pagamento e não muda a baixa;
  - que não há baixa manual sem comprovante;
  - que a dona confere e desfaz;
  - que o desfeito exige motivo.
- No navegador: dar baixa com foto pelo celular (largura de 390 px); conferir e desfazer como dona; a recepção não vê a Conferência.

## Passos que o dono do projeto faz nas contas dele

- Rodar `supabase/05-mensalidades.sql` no SQL Editor. O pg_cron é ativado pelo próprio script (`create extension if not exists pg_cron`); se o Supabase pedir, ativar em Database → Extensions.
- Nenhuma mudança na AWS.

## Deixado para quem constrói

- Nomes internos, layout exato e textos curtos das telas (seguindo o padrão das telas atuais).
- Parâmetros exatos da compressão da foto.
- Se o envio da foto vai pela Server Action (precisa do limite de corpo da requisição ajustado em `next.config.ts`; ver a documentação do Next 16 em `node_modules/next/dist/docs`) ou por upload assinado direto do navegador. A regra "sem foto não grava" precisa continuar no servidor e no banco.
- Arquivo órfão no Storage, quando a foto sobe mas o INSERT falha: aceitável nesta etapa. Registrar no README.

## Decisões do desenvolvedor (para o dono do projeto conferir)

- **Pagamento adiantado** (em 28/11 a família quer pagar dezembro, que ainda não foi gerado): a recepção espera o dia 1, quando a mensalidade aparece às 3h, e dá baixa com a data real do pagamento (`pago_em` pode ser anterior à geração). Não há geração antecipada nesta etapa.
- **O selo "a conferir/conferida" aparece para toda a equipe**, não só para a dona: a transparência ajuda, e só a dona tem os botões.
- **Dar baixa antes do vencimento** é permitido, e o valor sugerido vem sem multa.
- **Mudar o dia de vencimento ou o valor no cadastro** não altera a mensalidade do mês já gerada, só as seguintes.
- **A regra "data do pagamento não pode ser futura"** fica num trigger, não num CHECK, porque depende de "hoje".
- **Mensalidades pagas antes desta etapa** (dados de exemplo) continuam pagas sem um registro em `pagamentos`. Elas aparecem como pagas, sem forma nem selo.

## Depois (registrado para não esquecer)

- **Etapa 9:** Asaas grava pagamento `forma = 'asaas'` pela chave secreta. Multa de 2% configurada na cobrança do Asaas, sem juros.
- **Etapa 10:** recibo ao responsável pelo WhatsApp a cada baixa manual; trocar pg_cron pela Lambda.
- **Etapa 12:** o importador da planilha cria as mensalidades pagas como pagamentos. A forma ainda está a definir, por exemplo `importado`.
