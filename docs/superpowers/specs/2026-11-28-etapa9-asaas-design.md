# Etapa 9 (v0.9.0): ficha cadastral completa e cobrança pelo Asaas (sandbox)

Data: 28/11/2026. Decidido com o usuário (que fala pelo cliente, o studio IsaDance).

## Por que

O fluxo pedido pelo cliente (`docs/plano.md`) é: venceu e não pagou → no dia seguinte o sistema gera o boleto e manda no WhatsApp → o responsável paga → a mensalidade passa a constar como paga sozinha. A Etapa 8 deixou pronta a mensalidade de cada mês e a baixa manual. A Etapa 9 liga o sistema ao **Asaas em ambiente de testes (sandbox)**: criar a cobrança e receber o aviso de pagamento que dá a baixa automática.

Para o Asaas aceitar uma cobrança, quem paga precisa de **nome e CPF**. Hoje a aluna só tem nome, responsável (texto), WhatsApp, vencimento e valor. Por isso a etapa também completa o cadastro da aluna com os campos da ficha de matrícula em papel que o studio já usa.

**Sucesso:**
- a recepção cadastra uma aluna com a ficha completa;
- numa mensalidade atrasada, ela clica em "Gerar cobrança" e copia o link do Asaas;
- quando o pagamento é simulado no painel do sandbox, a mensalidade aparece paga, com baixa "Asaas" e registro no Log, sem ninguém mexer.

## Objetivos

1. Tela Nova aluna / editar aluna com os campos da ficha de matrícula.
2. Gerar a cobrança no Asaas (boleto com Pix) de uma mensalidade atrasada, por botão. A Etapa 10 chama a mesma função todo dia, sozinha.
3. Receber o aviso de pagamento do Asaas (webhook) e registrar a baixa automática.
4. Baixa manual de uma mensalidade com cobrança aberta cancela a cobrança no Asaas.

## Fora do escopo (não fazer)

- **Envio pelo WhatsApp** e **rotina diária automática**: Etapa 10. Até lá a recepção copia o link e manda ela mesma.
- **Planos de pagamento** da ficha em papel: serão descontinuados. "Modalidades" e "Dias/horários" da ficha já são as **turmas** da aluna.
- **Cartão de crédito** no Asaas (taxa maior).
- **Juros** de qualquer tipo, e multa configurada no Asaas (a multa de 2% já vai no valor).
- **Asaas de produção** (chave real, dinheiro real): Etapa 12.
- **Desfazer uma baixa "Asaas"** ou estornar pelo sistema: se for preciso, a dona faz no painel do Asaas.
- Importar os dados reais da planilha: Etapa 12.

## Anti-objetivos (seria um fracasso mesmo funcionando)

- Gerar **duas cobranças** para a mesma mensalidade, ou deixar o responsável pagar duas vezes sem ninguém ficar sabendo.
- Aceitar um aviso de pagamento **falso** (qualquer um que descubra o endereço do webhook poderia "pagar" mensalidades).
- Mostrar ou gravar a **chave do Asaas** no código, no git, no log ou na tela.
- Travar a edição das alunas antigas, que ainda não têm CPF.
- Tela poluída: o cliente pediu telas simples.

## Restrições

- Next.js 16 (`web/`, cacheComponents ligado: leitura de data e banco depois de `await connection()` e dentro de `<Suspense>`), Supabase (RLS, funções `security definer` com `search_path = ''`) e AWS Amplify (Ohio). Seguir os padrões já usados (Server Actions + `useActionState`, `DescartaAoSair` em todo formulário, textos em português do Brasil).
- Sandbox: `https://api-sandbox.asaas.com/v3`. A conta do sandbox e a chave de API são criadas **pelo usuário**, nunca pelo construtor.
- Variáveis novas, no `web/.env.local` e no console da Amplify:
  - `ASAAS_URL`: endereço da API (o do sandbox agora);
  - `ASAAS_API_KEY`: chave do sandbox, começa com `$aact_`;
  - `ASAAS_WEBHOOK_TOKEN`: senha do aviso, inventada pelo usuário e cadastrada também no painel do Asaas.
  - Atualizar `web/.env.example` (sem valores) e o `amplify.yml`, que confere os nomes e grava no `.env.production`.
  - O `amplify.yml` grava as variáveis com `env | grep`. O `$` da chave não pode ser interpretado em nenhum passo; testar.
- O aviso do Asaas só chega no **sistema publicado** (endereço amplifyapp.com), não no computador de desenvolvimento. O teste ponta a ponta do webhook é na versão no ar.
- Antes do push, conferir que nenhuma chave real (`sb_secret_`, `sb_publishable_`, `$aact_` com valor) está no intervalo de commits.
- O SQL novo (`supabase/07-asaas.sql`) é rodado **pelo usuário** no SQL Editor **antes** do push, como nas etapas anteriores.
- LGPD: CPF, data de nascimento e restrição médica são dados sensíveis (muitas alunas são crianças).
  - Ficam só no banco, com RLS, e só a equipe logada lê.
  - Nunca vão para o log do servidor (`console.error`) nem para o chat.
  - Nos logs de atividade da dona, as alterações de cadastro já aparecem com antes e depois (`registrar_alteracao`). Isso continua valendo para os campos novos, porque a dona pode ver os dados de qualquer jeito.
- Testes com CPFs **fictícios válidos** (com dígitos verificadores certos). Nada de dados reais de clientes. O usuário ofereceu os próprios dados, mas preferiu os fictícios.

## Caminhos considerados (quem dispara a criação da cobrança)

| Caminho | Como | A favor | Contra |
|---|---|---|---|
| **A) Botão + função compartilhada** (escolhido) | Botão "Gerar cobrança" em cada mensalidade atrasada e "Gerar cobranças atrasadas" para todas. Os dois chamam a mesma função de servidor que a rotina da Etapa 10 vai chamar. | Testável na hora no sandbox; nada novo de infraestrutura; a Etapa 10 só agenda a chamada. | Até a Etapa 10 alguém precisa clicar. |
| B) pg_cron + pg_net chamando uma rota do sistema | O agendador do banco chama todo dia uma rota protegida. | Já automático. | Extensão nova e segredo guardado no banco; a Etapa 10 refaz na AWS; para testar, esperar o horário. |
| C) Só a função, rodada por script | `npm run` do desenvolvedor. | Mínimo de código. | O usuário não testa sozinho; a recepção não vê nada. |

O usuário escolheu **A**, sabendo que a geração automática diária chega na **Etapa 10**: a rotina da AWS chama a mesma função, e o botão continua como opção manual.

## O que foi decidido

### 1. Ficha cadastral da aluna

A tela Nova aluna e a de editar aluna passam a ter blocos (títulos simples, um embaixo do outro, no celular também):

- **Aluna:**
  - nome completo (já existe: `nome`);
  - data de nascimento;
  - CPF;
  - telefone (WhatsApp; já existe: `whatsapp`);
  - e-mail.
- **Endereço:** endereço (rua e número), bairro, cidade, UF e CEP.
- **Responsável:** só aparece quando a data de nascimento indica **menos de 18 anos** (calculado na tela; ver item 2). Campos: nome (já existe: `responsavel`), CPF e telefone.
- **Saúde:** restrição médica sim/não. Se sim, um campo "Qual?".
- **Turmas, dia do vencimento e valor:** como hoje.

**Obrigatórios ao cadastrar uma aluna nova:**
- nome completo, data de nascimento e telefone;
- o CPF de quem paga: o da aluna se ela for maior de idade, o do responsável se for menor;
- se menor, também o nome e o telefone do responsável.

Endereço, e-mail e saúde são opcionais. O CPF da aluna menor de idade é opcional.

**Alunas já cadastradas (sem esses dados):**
- não são travadas: a edição salva mesmo com campos obrigatórios faltando;
- a tela mostra um aviso, por exemplo "Falta o CPF de quem paga: a cobrança no Asaas não pode ser gerada".

*Decisão minha:* "não travar" vale só para quem já estava cadastrado. Cadastro novo exige tudo. Na edição, o campo que foi preenchido precisa ser válido (CPF com dígitos certos, data real, UF válida, CEP com 8 dígitos). O que está vazio não impede salvar.

**Validação:**
- CPF com dígitos verificadores, guardado só com os números;
- data de nascimento real e não futura;
- e-mail com formato válido;
- UF entre as 27 siglas;
- CEP com 8 dígitos;
- telefone do responsável no mesmo formato do WhatsApp de hoje (`normalizarWhatsapp`).

*Decisão minha:* o bloco Responsável aparece quando a aluna é menor de idade, **ou quando já tem algum dado de responsável preenchido**, ou quando ainda não tem data de nascimento. Assim, nenhum dado que já existe some da tela, e salvar nunca apaga o responsável em silêncio. Para aluna maior de idade, os campos do responsável são opcionais.

*Decisão minha:* restrição médica fica num campo de texto só (`restricao_medica`). Vazio quer dizer "não". A tela mostra sim/não e o "Qual?", e marcar "sim" com o "Qual?" vazio dá erro.

**As alunas de exemplo** (dados de demonstração no banco) ganham CPF fictício válido e data de nascimento, para os testes com o Asaas. Precisa haver pelo menos uma menor de idade com responsável e uma maior de idade.

### 2. Quem paga (o "cliente" no Asaas)

- **Menor de 18 anos na data de hoje:** paga o **responsável** (nome, CPF e telefone do responsável).
- **Maior de idade:** paga a **aluna**.
- **Sem data de nascimento** (aluna antiga): a cobrança não pode ser gerada, e o aviso diz o que falta.
- A idade é calculada pela data de nascimento, não guardada.

*Decisão minha:* irmãs com o mesmo responsável são **um cliente só** no Asaas. O sistema guarda o cliente do Asaas pelo CPF de quem paga e reaproveita. O Asaas permite clientes duplicados, então o sistema confere antes de criar.

*Decisão minha:* o cliente é criado com as **notificações do Asaas desligadas** (`notificationDisabled`). O canal de aviso do studio é o WhatsApp, na Etapa 10, que também vai decidir se usa o aviso por WhatsApp do próprio Asaas. Sem isso, o Asaas mandaria e-mails e SMS por conta própria. Vão para o Asaas só o nome, o CPF, o telefone (`mobilePhone`) e o e-mail, se houver. O endereço não vai.

### 3. A cobrança

- **Quais mensalidades:** atrasadas (vencimento antes de hoje, sem pagamento), sem cobrança aberta, e com os dados de quem paga completos.
- **Valor:** o da mensalidade **com a multa de 2%** (`comMulta`, já existente; a cobrança só nasce depois do vencimento). No Asaas, multa e juros ficam zerados.
- **Vencimento da cobrança:** **hoje + 3 dias** (decidido com o usuário). O Asaas não aceita vencimento no passado. O Pix compensa na hora; o boleto, em 1 a 3 dias úteis.
- **Forma:** boleto com QR Code de Pix (`billingType` de boleto). Cartão fica de fora.
  - O construtor confere na documentação do Asaas que o boleto sai com Pix no sandbox. Se for preciso cadastrar uma chave Pix na conta, isso entra no passo a passo do usuário.
- **Referência externa:** a cobrança leva o id da mensalidade (`externalReference`). Se o sistema cair entre "o Asaas criou" e "o banco gravou", a próxima tentativa procura a cobrança no Asaas por essa referência antes de criar outra.
- **Passou do prazo de 3 dias sem pagar:** a cobrança **continua aberta** no Asaas (ainda dá para pagar pelo mesmo link), sem multa nova. A mensalidade segue "Atrasada".
- **Na tela Mensalidades,** a coluna "Cobrança no WhatsApp" vira **"Cobrança"**, que mostra uma destas situações:
  - "—" quando não se aplica (paga ou ainda não venceu);
  - botão **Gerar cobrança** (mensalidade atrasada sem cobrança, com os dados completos);
  - "Falta CPF de quem paga" (ou o que faltar), com link para a aluna;
  - "Gerada em dd/mm · vence dd/mm", com o botão **Copiar link** (o link da fatura do Asaas, onde aparecem o boleto e o Pix).
- **Botão "Gerar cobranças atrasadas"** no topo da tela: gera as das mensalidades elegíveis que **venceram nos últimos 30 dias** e diz quantas gerou e quantas ficaram de fora (e por quê).
- **Limite de 30 dias** (decidido com o usuário): o lote e a rotina diária da Etapa 10 só pegam mensalidades vencidas há no máximo 30 dias. As mais antigas continuam com o botão **Gerar cobrança** individual, e a recepção decide caso a caso. Dívida antiga costuma ser conversada antes, e isso evita mandar vários boletos de uma vez depois da importação da planilha (Etapa 12).
- O texto de explicação no topo da tela Mensalidades hoje diz que o boleto "é enviado pelo WhatsApp". Ele passa a explicar o que vale nesta etapa.
- **Quem pode:** dona e recepção.
- **Log:** a criação da cobrança entra no Log da dona.
  - *Decisão minha:* a gravação é feita pelo servidor com a chave secreta (a mesma função roda depois sem pessoa logada). O "quem" do log aparece como "Sistema", e a cobrança guarda **quem pediu** (nulo quando for a rotina da Etapa 10), que aparece nas alterações do log.

### 4. Aviso de pagamento (webhook)

- Rota do sistema (`/api/asaas/aviso`, POST) que o Asaas chama.
- **Só aceita** o aviso cujo cabeçalho `asaas-access-token` é igual a `ASAAS_WEBHOOK_TOKEN`, comparado em tempo constante. Senão responde 401 e não grava nada.
- **Evento que dá baixa:** pagamento recebido (`PAYMENT_RECEIVED`) de uma cobrança que o sistema conhece (pelo id da cobrança do Asaas). Os outros eventos recebem 200 e são ignorados.
  - O construtor confere na documentação se algum outro evento significa "dinheiro recebido" no fluxo de boleto/Pix.
  - Pagamento marcado à mão no painel do Asaas como "recebido em dinheiro" **não** dá baixa: a baixa do que é recebido no studio é a manual, com foto.
- **Baixa automática:**
  - uma linha em `pagamentos` com `forma = 'asaas'`, valor recebido = o valor pago informado pelo Asaas, data = a data do pagamento informada pelo Asaas, e sem foto (o banco já permite isso para `asaas`);
  - a cobrança passa a "paga";
  - o Log registra como "Sistema", pelo gatilho que já existe.
- **Aviso repetido** (o Asaas reenvia): não duplica, porque já existe a regra de uma baixa valendo por mensalidade. A resposta é 200.
- **Pagamento em dobro** (o aviso chega para uma mensalidade que já tem baixa manual):
  - não grava uma segunda baixa, porque o banco não deixa;
  - *decisão minha:* grava no Log da dona um registro "Pagamento em dobro pelo Asaas" com a aluna, o mês e o valor, para ela devolver pelo painel do Asaas;
  - responde 200.
- Responde rápido e sempre com 200 depois de gravar (ou de decidir ignorar). O Asaas interrompe a fila de avisos depois de várias falhas seguidas.
- A rota usa a chave secreta do Supabase (não há pessoa logada), como o `supabaseAdmin()` já prevê.

### 5. Baixa manual com cobrança aberta

- Ao registrar uma baixa manual de uma mensalidade com cobrança aberta, o sistema **cancela a cobrança no Asaas** logo depois de gravar a baixa.
- **Se o Asaas não responder:** a baixa vale do mesmo jeito. A cobrança fica marcada "cancelamento pendente" e o sistema tenta de novo:
  - toda vez que alguém usar "Gerar cobranças atrasadas";
  - todo dia, pela rotina da Etapa 10.
- Se o responsável pagou no Asaas antes do cancelamento, cai no caso "pagamento em dobro" do item 4.
- *Decisão minha:* **a dona desfaz a baixa manual na Conferência** (foto falsa, valor errado). A mensalidade volta a ficar atrasada **sem cobrança aberta**, porque a antiga foi cancelada, e por isso volta a poder receber uma cobrança **nova** (link novo, vencimento hoje + 3). A cobrança cancelada nunca é reaberta.
- *Decisão minha:* chega um pagamento de uma cobrança "cancelada" ou com "cancelamento pendente":
  - se a mensalidade **não tem baixa valendo** (a manual foi desfeita), o dinheiro entrou de verdade, então vira baixa "Asaas" normal;
  - se tem, é "pagamento em dobro" (item 4).
- *Decisão minha:* **baixa "Asaas" não pode ser desfeita pelo sistema.** O banco passa a recusar desfazer um pagamento com `forma = 'asaas'`; hoje a regra "dona confere e desfaz" permite qualquer um. Isso mantém o "fora do escopo" e evita gerar uma segunda cobrança de algo que o Asaas já recebeu. A Conferência já não mostra as baixas do Asaas.

### 5b. Mudanças no cadastro com cobrança aberta

- *Decisão minha:* a cobrança aberta **continua como está** quando o cadastro muda (CPF corrigido, responsável trocado, aluna que fez 18 anos). Boleto e Pix podem ser pagos por qualquer pessoa, e cancelar e recriar geraria um link novo sem necessidade. A mudança vale para a próxima cobrança.
- O valor de uma mensalidade já gerada não muda: a equipe só lê `mensalidades`, e mudar o valor no cadastro da aluna só afeta os meses seguintes (Etapa 8). Nenhuma tela da Etapa 8 precisa mudar por causa disso.
- Atualizar os dados do cliente no Asaas (nome, telefone, e-mail) quando eles mudam fica a critério do construtor.

### 6. Dados (novo `supabase/07-asaas.sql`, pode rodar de novo sem estragar nada)

- **`alunas`**, colunas novas, todas opcionais no banco (as antigas não têm):
  - `data_nascimento`, `cpf`, `email`;
  - `endereco`, `bairro`, `cidade`, `uf`, `cep`;
  - `responsavel_cpf`, `responsavel_telefone`;
  - `restricao_medica`.
  - Checks de formato no banco: CPF com 11 dígitos, UF com 2 letras maiúsculas, CEP com 8 dígitos.
- **`clientes_asaas`** (cpf → id do cliente no Asaas): só a chave secreta grava e lê.
- **`cobrancas`**:
  - colunas: mensalidade, id da cobrança no Asaas (único), valor, vencimento, link da fatura, situação (aberta / paga / cancelamento pendente / cancelada), quem pediu, quando foi criada;
  - **no máximo uma cobrança "aberta" ou "cancelamento pendente" por mensalidade** (índice único parcial, como em `pagamentos`);
  - a equipe logada só **lê**; quem grava é o servidor com a chave secreta;
  - a criação e as mudanças de situação entram no Log (gatilho `registrar_alteracao`, com o "onde" = aluna e mês).
- Novo caso de ação no Log (`logs_acao_check`) para o pagamento em dobro.
- Casos novos em `supabase/testes/05-travas.sql`:
  - a equipe não grava em `cobrancas`;
  - ninguém da equipe lê `clientes_asaas`;
  - não existem duas cobranças abertas para a mesma mensalidade.

### 7. Configuração que o usuário faz (passo a passo no README)

1. Criar a conta no sandbox do Asaas e gerar a chave de API.
2. Inventar a senha do aviso.
3. Cadastrar as 3 variáveis no `web/.env.local` e no console da Amplify.
4. Rodar `supabase/07-asaas.sql`.
5. Depois de publicar, cadastrar o webhook no painel do sandbox, com o endereço `https://<app>.amplifyapp.com/api/asaas/aviso` e a senha do aviso.
6. Para testar o pagamento, simular o recebimento no painel do sandbox.

### 8. Versão

`0.9.0`: `web/package.json`, uma entrada no `CHANGELOG.md` (com "Para atualizar: rodar 07 antes de publicar e cadastrar as variáveis"), `docs/plano.md` (Etapa 9 feita) e a tag `v0.9.0`.

## O que fica para o construtor

- Nomes de arquivos, funções e componentes, seguindo os padrões do projeto (`web/src/lib/*.ts` para regras puras com testes `node:test`; `web/src/lib/asaas.ts` só no servidor).
- Como organizar a função compartilhada de "gerar cobranças".
  - **Exigência:** que possa ser chamada sem pessoa logada (a Etapa 10 vai chamá-la de uma Lambda ou de uma rota protegida), e que a Server Action confira o login antes de chamá-la.
- O formato exato das mensagens de erro e dos avisos, no tom das telas atuais.
- O script de verificação com o sandbox (`web/scripts/verificar-asaas.ts`), no estilo dos outros `verificar-*.ts`:
  - criar cliente e cobrança, achar a cobrança pela referência externa, cancelar;
  - chamar a rota do webhook com e sem a senha.
  - Usa só CPFs fictícios e limpa o que criou quando der.
- Como simular o pagamento no sandbox para o teste (pelo painel ou pela API do sandbox, se houver).
