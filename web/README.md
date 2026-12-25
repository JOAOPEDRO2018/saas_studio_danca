# IsaDance: app Next.js

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe o sistema em modo de desenvolvimento em http://localhost:3000 |
| `npm run build` | Gera a versão de produção (também checa os tipos) |
| `npm run lint` | Procura problemas no código |
| `npm test` | Roda os testes automáticos (arquivos `*.test.ts` em `src/lib/`) |
| `node --env-file=.env.local scripts/verificar-logs.ts` | Confere no banco as regras dos logs (grava registros de teste no log) |
| `node --env-file=.env.local scripts/verificar-mensalidades.ts` | Confere no banco a geração das mensalidades e as travas das baixas (cria e apaga os próprios dados de teste) |
| `node --env-file=.env.local scripts/verificar-configuracoes.ts` | Confere no banco a lista dos logins, o log da troca de senha e o fim das sessões (cria e apaga dois logins de teste) |
| `node --env-file=.env.local scripts/verificar-asaas.ts` | Confere no **sandbox** do Asaas e no banco a geração, o cancelamento e o aviso de pagamento das cobranças (precisa do `npm run dev` na porta 3010; cria e apaga os próprios dados de teste) |
| `node --env-file=.env.local scripts/completar-demo.ts` | Completa a ficha das 8 alunas de demonstração com nascimento e CPFs fictícios |
| `node --env-file=.env.local scripts/restaurar-backup.ts <pasta> ...` | Ensaia ou faz a restauração de uma cópia do backup semanal (ver "Backup semanal") |

## Configurar o Supabase (uma vez)

1. Crie uma conta em https://supabase.com e um projeto novo (região **South America (São Paulo)**). Guarde a senha do banco.
2. No **SQL Editor**, rode na ordem os arquivos de `../supabase/`: `01-tabelas.sql`, `02-dados-exemplo.sql`, `03-login.sql`, `04-logs.sql`, `05-mensalidades.sql`, `06-configuracoes.sql`, `07-asaas.sql`, `08-rotina.sql` e `09-logs-e-backup.sql`. Depois, para conferir as travas por perfil, rode `testes/05-travas.sql`: ele termina sempre com um "erro" de propósito, cuja mensagem é o relatório (procure `0 falha(s)`).
3. Em **Authentication > Sign In / Providers**, desligue **Allow new users to sign up**. Os acessos da equipe são criados só por você.
4. Em **Authentication > Users > Add user > Create new user**, crie o acesso de cada pessoa da equipe (e-mail e senha, com **Auto Confirm User** marcado). Depois, no SQL Editor, diga quem é quem (perfil `dona` ou `recepcao`):
   ```sql
   insert into equipe (user_id, nome, perfil)
   select id, 'Isabela', 'dona' from auth.users where email = 'email-da-dona@exemplo.com';
   ```
   Depois disso, a dona troca as senhas pela tela **Configurações** do sistema. Para tirar o acesso de alguém: `update equipe set ativa = false where user_id = (select id from auth.users where email = '...');`. A pessoa deixa de entrar e de ver qualquer dado na hora, e o histórico (baixas, logs) continua mostrando quem fez. Para devolver o acesso, `ativa = true`. Não use `delete`: quem já deu baixa não pode ser apagado.
5. Copie `.env.example` para `.env.local` (copie, não renomeie) e preencha:
   - `SUPABASE_URL`: em **Project Settings > Data API**, o campo *Project URL*, sem `/rest/v1` no final.
   - `SUPABASE_PUBLISHABLE_KEY`: em **Project Settings > API Keys**, a chave *Publishable* (começa com `sb_publishable_`).
   - `SUPABASE_SECRET_KEY`: na mesma tela, uma chave *Secret* (começa com `sb_secret_`).
   - As três do Asaas: ver a seção "Asaas (sandbox)".
6. Rode `npm run dev` e entre com um dos acessos criados no passo 4.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `src/app/(painel)/` | Telas com menu lateral: Painel (`page.tsx`), `alunas/`, `turmas/`, `mensalidades/` (com a baixa manual em `[id]/baixa/`), `conferencia/` e `logs/` (essas duas só a dona vê) |
| `src/app/(painel)/alunas/` e `turmas/` | Lista (`page.tsx`), cadastro (`nova/`), edição (`[id]/`), formulário (`formulario-*.tsx`) e gravação no banco (`acoes.ts`) |
| `src/app/login/` | Tela de login e as ações de entrar e sair (`acoes.ts`) |
| `src/proxy.ts` | Roda antes de cada página: renova a sessão e manda quem não está logado para o login |
| `src/components/` | Peças visuais reaproveitadas (`ui.tsx`), campos de formulário (`formulario.tsx`) e o menu (`menu.tsx`) |
| `src/lib/supabase.ts` | Conexões com o Supabase: da equipe logada (respeita o RLS), de login e admin (chave secreta, só para rotinas automáticas e para gravar as tentativas de login que falham) |
| `src/lib/dados.ts` | Leitura das tabelas e os tipos usados pelas telas |
| `src/lib/logs.ts` e `logs-formatar.ts` | Leitura dos logs e os textos da aba Logs ("Valor: R$ 340,00 → R$ 360,00") |
| `src/lib/matriculas.ts` | Compara as turmas da aluna com as marcadas no formulário, para gravar só o que mudou |
| `src/lib/mensalidades.ts` | Regras das mensalidades: situação (paga, pendente, atrasada), multa de 2% e envio da cobrança |
| `src/lib/baixa.ts` e `conferencia.ts` | Regras da baixa manual (formas, validação, orientação da foto) e os totais da Conferência |
| `src/components/foto-comprovante.tsx` | Campo da foto do comprovante: reduz a foto no próprio celular antes de enviar |
| `../supabase/` | SQL das tabelas, dos dados de exemplo, do login, dos logs e das mensalidades/baixas; `testes/` tem o teste das travas por perfil |
| `scripts/` | Verificações rodadas à mão contra o banco |
| `src/lib/hoje.ts` e `fuso.ts` | O dia de hoje no horário de Brasília, mesmo com o servidor em UTC (ver observação abaixo) |
| `src/lib/login-erros.ts` | Mensagem da tela de login: senha errada ou "não foi possível entrar agora" (banco fora do ar) |
| `src/lib/versao.ts` | Versão do sistema, lida do `package.json` e mostrada no rodapé do menu |
| `src/app/globals.css` | Cores e fonte do design system |
| `../amplify.yml` | Receita de build da AWS Amplify (ver "Publicar na AWS") |
| `../CHANGELOG.md` | O que mudou em cada versão |

## Logs de atividade

O próprio banco registra cada inclusão, alteração e remoção em turmas, alunas, matrículas e mensalidades (triggers do `04-logs.sql`), com quem fez, quando, onde e o antes e depois de cada campo. Mudanças sem pessoa logada aparecem como "Sistema". Entradas, saídas e tentativas de login são gravadas em `src/app/login/acoes.ts`.

**Para sempre:** ninguém altera nem apaga um registro, nem com a chave secreta (`proteger_logs()` recusa UPDATE e DELETE, e o `09-logs-e-backup.sql` tira o DELETE da chave secreta). Não há limpeza automática. Só a dona lê. Antes de ir para produção, esvazie os registros de teste no SQL Editor com `truncate logs;` (o `truncate` não passa pelas travas, mas só existe no SQL Editor: a API que o sistema usa não tem esse comando).

**Campos ocultos (LGPD):** em `cpf`, `responsavel_cpf`, `data_nascimento`, `whatsapp`, `responsavel_telefone`, `email`, `endereco`, `bairro`, `cep` e `restricao_medica`, o log guarda `"oculto"` no lugar do valor (trigger `registrar_alteracao()`). A tela mostra "CPF: alterado", "preenchido" ou "apagado" (`descreverOculto` em `src/lib/logs-formatar.ts`). Os registros antigos, de antes do 09, continuam com os valores.

**Filtros e download:** a aba Logs filtra por período (De/Até, no horário de Brasília), quem fez (ou "Sistema"), área e um texto (nome da aluna ou da turma). O filtro fica no endereço da página (`src/lib/logs-filtro.ts`) e vira o `WHERE` da consulta (`consultaFiltrada` em `src/lib/logs.ts`). **Baixar** gera um CSV (abre no Excel: `;`, acentos certos) com **tudo** o que o filtro encontra, não só a página: o navegador pede de 1000 em 1000 em `/logs/baixar` e junta. Só a dona baixa.

## Mensalidades e baixas

- **Geração automática:** a função `gerar_mensalidades()` (`05-mensalidades.sql`) cria a mensalidade do mês de cada aluna ativa, com o valor e o dia de vencimento do cadastro. Desde a Etapa 10b, quem a roda é a **rotina diária das 9h** da AWS, antes de cobrar (ver "Rotina diária e WhatsApp"). Rodar de novo não duplica nada. Ao cadastrar ou reativar uma aluna, o sistema já chama a função para ela.
- **Primeira mensalidade:** a do primeiro vencimento a partir do cadastro (ou da reativação), guardado em `alunas.cobrar_desde`. Entrou em 20/11 com vencimento dia 10: a primeira é 10/12.
- **pg_cron desligado:** o agendamento `gerar-mensalidades` do Supabase (03:00) foi removido pelo `09-logs-e-backup.sql`; o `testes/05-travas.sql` confere que ele não voltou. Se a geração falhar, a rotina responde 500, nada é cobrado naquele dia e o alarme manda e-mail.
- **Baixa manual:** dinheiro, Pix ou cartão, sempre com foto do comprovante, que fica no balde privado `comprovantes` do Storage. Cada baixa é uma linha da tabela `pagamentos`: ninguém altera nem apaga; só a dona confere ou desfaz (com motivo), na tela **Conferência**. `mensalidades.paga_em` é preenchida pelo banco a partir da baixa que vale.
- **Multa:** 2% uma vez só, depois do vencimento, sem juros (`taxaMulta` em `src/lib/mensalidades.ts`). Na baixa o valor vem sugerido com a multa, e a pessoa corrige se não cobrou.
- **Travas contra desvio:** cada foto pertence a uma baixa só (o nome do arquivo leva o id da baixa) e não pode ser vazia; a data do pagamento não pode ser futura; o "cobrar desde" da aluna é definido pelo banco, não pela tela; ninguém da equipe apaga aluna, e o banco recusa apagar aluna que tem mensalidade. Na Conferência, cada baixa mostra o valor devido (com a multa, se paga depois do vencimento) ao lado do recebido, e destaca valor a menos, multa não cobrada e pagamento registrado mais de 3 dias depois da data informada.
- **Foto sem baixa:** se a foto sobe e a gravação da baixa falha logo depois (raro), a foto fica no balde sem uso. Não atrapalha nada, e ninguém apaga foto pelo sistema.

## Asaas (sandbox)

A cobrança das mensalidades atrasadas é um boleto com Pix do Asaas. Nesta etapa, tudo roda no **sandbox** (ambiente de testes, sem dinheiro de verdade).

**Configurar (uma vez):**

1. Crie a conta em https://sandbox.asaas.com e gere a chave de API (menu do usuário > Integrações). **Não marque** a permissão de saque via API: o sistema só cria e cancela cobranças. Não configure multa nem juros padrão na conta (a multa de 2% já vai no valor).
2. Cadastre uma **chave Pix** na conta do sandbox (a chave aleatória serve). Sem ela, a fatura sai só com o boleto, sem o QR Code do Pix.
3. Invente a **senha do aviso**: de 32 a 255 caracteres, sem espaço.
4. No `web/.env.local`:
   - `ASAAS_URL=https://api-sandbox.asaas.com/v3`
   - `ASAAS_API_KEY=\$aact_...`, com uma **barra invertida antes do `$`**. O Next troca `$alguma_coisa` do `.env` pelo valor de outra variável (vazio) e a chave chegaria cortada. Se isso acontecer, o sistema avisa "A chave do Asaas chegou cortada".
   - `ASAAS_WEBHOOK_TOKEN=` a senha do aviso.
5. No console da Amplify, as mesmas três variáveis, com a chave **sem** a barra (o `amplify.yml` cuida do `$`).
6. Rode `supabase/07-asaas.sql` antes de publicar.
7. Depois de publicar, cadastre o webhook no painel do sandbox (Integrações > Webhooks): endereço `https://main.d1q0s564s42n9c.amplifyapp.com/api/asaas/aviso`, a senha do aviso no campo de token de autenticação e os eventos de cobrança. O aviso só chega no sistema publicado, não no computador.

**Como funciona:**

- **Quem paga:** menor de 18 anos, o responsável; maior, a própria aluna (`quemPaga` em `src/lib/cobranca.ts`). Um cliente do Asaas por CPF (`clientes_asaas`, que guarda também o celular e se as notificações ficaram ligadas). As notificações (WhatsApp) seguem a seção "Rotina diária e WhatsApp".
- **Gerar:** botão **Gerar cobrança** (qualquer atrasada) ou **Gerar cobranças atrasadas** (as que venceram nos últimos 30 dias, só de alunas ativas), na tela Mensalidades. Valor com a multa de 2%, vencimento em 3 dias. As duas usam `gerarCobrancas` (`src/lib/gerar-cobrancas.ts`), a mesma função que a rotina diária da Etapa 10 vai chamar. No máximo uma cobrança viva por mensalidade (índice `cobrancas_uma_aberta`); se uma tentativa cair no meio, a próxima acha a cobrança no Asaas pela referência (o id da mensalidade).
- **Aviso de pagamento:** `src/app/api/asaas/aviso/route.ts` confere a senha (senão 401) e chama `registrar_pagamento_asaas` (`07-asaas.sql`), que dá a baixa "Asaas", ignora aviso repetido ou registra no Log o **pagamento em dobro** (mensalidade que já tinha baixa: a dona devolve pelo painel do Asaas). Responde 200 a todo aviso aceito, porque o Asaas pausa a fila depois de 15 falhas. Esse endereço fica fora do login no `proxy.ts`.
- **Baixa manual com cobrança aberta:** a cobrança é cancelada no Asaas. Se o Asaas não responder, ela fica "cancelamento pendente" e é tentada de novo a cada **Gerar cobranças atrasadas**.
- **Baixa do Asaas** não pode ser desfeita pelo sistema; estorno é pelo painel do Asaas.
- **Simular um pagamento no sandbox:** na cobrança, "Confirmar recebimento em dinheiro". Em produção, recebido em dinheiro **não** dá baixa (o que é recebido no studio tem baixa manual com foto); no sandbox é aceito porque é o único jeito de simular.
- **Produção (Etapa 12):** a conta real do Asaas é aberta no nome da dona do studio (é para ela que o dinheiro vai). A troca segue "Trocar de conta do Asaas", abaixo, com `ASAAS_LIBERAR_TODOS=sim` e `ASAAS_WHATSAPP_TESTE` vazia.

## Rotina diária e WhatsApp

**O que acontece:** todo dia às 9h (Brasília), o agendador da AWS chama a Lambda `isadance-rotina-diaria`, que chama `POST /api/rotina` (`src/app/api/rotina/route.ts`). Na primeira chamada do dia, o sistema gera as **mensalidades do mês** (`gerar_mensalidades()`; a resposta traz `mensalidadesCriadas`). Depois gera as cobranças das mensalidades atrasadas dos últimos 30 dias, de alunas ativas (a mesma `gerarCobrancas` do botão), e o **Asaas manda o WhatsApp** a quem paga:

- **cobrança criada**, com o link do boleto/Pix;
- **cobrança vencida**, uma vez, no dia seguinte ao vencimento da cobrança (3 dias para pagar);
- **pagamento recebido**, que vale como recibo.

E-mail, SMS e ligação ficam desligados (`src/lib/notificacoes.ts`). O WhatsApp custa R$ 0,55 por mensagem entregue (o sandbox não envia WhatsApp).

**Em partes:** o servidor da Amplify tem limite de tempo por pedido. Cada chamada trabalha até 15 s e devolve `proximo` (o id da última mensalidade tentada); a Lambda chama de novo com `{"aPartirDe": proximo}` até vir `null`. O botão "Gerar cobranças atrasadas" faz o mesmo sozinho. Cada mensalidade é tentada uma vez por rodada; rodar duas vezes no mesmo dia não duplica nada.

**Senha:** o endereço só aceita `Authorization: Bearer <ROTINA_TOKEN>` (senão 401) e fica fora do login no `proxy.ts`. Responde só números, nunca nomes.

**Modo de teste (`ASAAS_WHATSAPP_TESTE`):** preenchida com um celular, só quem paga com esse celular recebe cobrança e WhatsApp; as outras alunas aparecem como "fora do modo de teste" e nada vai ao Asaas. Numa conta real do Asaas, sem essa variável e sem `ASAAS_LIBERAR_TODOS=sim`, o sistema **não cobra ninguém** (erro "Conta real do Asaas sem modo de teste"). Antes de cada cobrança, o sistema confere se o celular de quem paga mudou: se mudou, atualiza o cliente no Asaas, para o WhatsApp não ir para o número antigo.

**Montar na AWS (console, região Ohio; uma vez):**

1. **Lambda** > Criar função > "Criar do zero": nome `isadance-rotina-diaria`, runtime Node.js (a versão mais nova oferecida), arquitetura arm64. Depois de criada:
   - na aba **Código**, troque o conteúdo do arquivo pelo de `../aws/rotina-diaria/index.mjs` (o nome do arquivo tem de ser `index.mjs`) e clique em **Deploy**;
   - **Configuração > Configuração geral > Editar**: tempo limite **5 min**;
   - **Configuração > Variáveis de ambiente**: `ROTINA_URL` = `https://main.d1q0s564s42n9c.amplifyapp.com/api/rotina` e `ROTINA_TOKEN` = a mesma senha cadastrada na Amplify;
   - **Configuração > Invocação assíncrona > Editar**: novas tentativas **2** e idade máxima do evento **1 hora**. O agendador chama a Lambda sem esperar a resposta: se o sistema estiver fora do ar ou responder erro, é a própria Lambda que tenta de novo. Repetir é seguro (o que já foi cobrado não é cobrado de novo).
   - Teste: aba **Testar** > Testar com o evento `{}` (ou `{"tarefa":"rotina"}`). O resultado mostra os totais (mensalidadesCriadas, geradas, foraDoTeste...).
2. **EventBridge** > Scheduler > Agendamentos > Criar agendamento: nome `isadance-cobranca-9h`; padrão recorrente, baseado em cron, `0 9 * * ? *`; fuso horário **America/Sao_Paulo**; janela flexível **desativada**. Destino: AWS Lambda > `isadance-rotina-diaria`. Em "Política de repetição": no máximo **2** tentativas e idade máxima do evento **1 hora** (essa vale só se o agendador não conseguir nem chamar a Lambda). Deixe o console criar a função (role) de permissão.
3. Falhas (sistema fora do ar, erro): mandam e-mail pelo alarme (seção "Alarme de falha") e aparecem no CloudWatch da Lambda (aba **Monitorar** > Logs). Cobranças recusadas pelo Asaas ou alunas sem dados não são falha da rotina: aparecem na tela Mensalidades e são tentadas de novo no dia seguinte.
4. Evite apertar **Gerar cobranças atrasadas** entre 9h e 9h05: se o botão e a rotina pegarem a mesma mensalidade ao mesmo tempo, o banco deixa só uma cobrança, mas o Asaas pode já ter mandado o WhatsApp da outra.

Nunca clique em "Ativar recursos avançados" na conta AWS (irreversível).

**Trocar de conta do Asaas** (sandbox → conta de teste → conta do studio, ou de volta):

Faça longe das 9h (a rotina não pode rodar no meio da troca), nesta ordem:

1. Na conta nova: gerar a chave de API **sem** permissão de saque; cadastrar uma chave Pix; inventar uma senha nova do aviso e cadastrar o webhook (`.../api/asaas/aviso`) com ela.
2. No console da Amplify: trocar `ASAAS_URL`, `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN`, e pôr `ASAAS_WHATSAPP_TESTE` (teste) ou `ASAAS_LIBERAR_TODOS=sim` (produção). **Redeploy this version** e espere terminar.
3. No `web/.env.local`, as mesmas variáveis (o banco é um só: o computador e o publicado têm de apontar para a mesma conta).
4. Logo em seguida: `node --env-file=.env.local scripts/trocar-conta-asaas.ts` mostra o que será esquecido; com `--confirmar`, apaga `clientes_asaas` e marca como canceladas as cobranças abertas da conta anterior. **Só depois de trocar de conta**: rodado na mesma conta, deixaria cobranças vivas sem registro e a rotina cobraria de novo.

O `scripts/verificar-asaas.ts` só roda no sandbox.

**Teste do WhatsApp com a conta de teste:** cadastre pela tela uma aluna maior de idade, ativa, com o seu celular (o mesmo de `ASAAS_WHATSAPP_TESTE`), o seu CPF e mensalidade de R$ 5,00. Rode `node --env-file=.env.local scripts/teste-whatsapp.ts preparar` (a mensalidade passa a vencer ontem). Às 9h chega "cobrança criada"; no dia seguinte ao vencimento da cobrança (que vence 3 dias depois de criada), "cobrança vencida"; se pagar, "pagamento recebido" e a baixa automática. No fim, `teste-whatsapp.ts apagar` (mostra o que faria) e `teste-whatsapp.ts apagar --confirmar` (cancela no Asaas a cobrança ainda aberta e apaga). Os registros dela nos Logs ficam até a Etapa 12, quando os Logs são zerados.

## Alarme de falha

Se a Lambda `isadance-rotina-diaria` falhar (na rotina das 9h ou no backup de domingo), chega um e-mail. Montar uma vez, no console (região Ohio):

1. **SNS** (https://us-east-2.console.aws.amazon.com/sns/v3/home?region=us-east-2) > Tópicos > Criar tópico: tipo **Padrão**, nome `isadance-alertas`. Dentro dele, **Criar assinatura**: protocolo **E-mail**, o e-mail de quem cuida do sistema. Abra o e-mail da AWS e clique em **Confirm subscription** (sem isso, nada chega).
2. **CloudWatch** (https://us-east-2.console.aws.amazon.com/cloudwatch/home?region=us-east-2#alarmsV2:) > Criar alarme > Selecionar métrica > Lambda > Por nome da função > `isadance-rotina-diaria` > **Errors**. Estatística **Soma**, período **1 hora**; condição **maior ou igual a 1**; em "Configuração adicional", dados ausentes = **tratar como bom**. Ação: "Em alarme" → notificar `isadance-alertas`. Nome: `isadance-rotina-falhou`.
3. O e-mail diz só que a Lambda falhou. Para saber o motivo: Lambda > Monitorar > Logs (CloudWatch). Os textos de erro nunca trazem dados das alunas.

## Backup semanal

**O que acontece:** todo domingo às 4h (Brasília), o agendador chama a mesma Lambda com `{"tarefa":"backup"}`. Ela pede os dados a `POST /api/backup` (`src/app/api/backup/route.ts`), de 1000 em 1000 linhas por tabela, e grava no balde S3:

- `semanal/<AAAA-MM-DD>/<tabela>/0001.json`, `0002.json`...: as 9 tabelas (turmas, alunas, matrículas, mensalidades, equipe, pagamentos, clientes do Asaas, cobranças e logs) e a lista das fotos;
- `semanal/<AAAA-MM-DD>/pronto.json` **por último**, com a hora de início e as contagens. Pasta sem `pronto.json` é cópia que não terminou: não use;
- `comprovantes/<caminho>`: as fotos das baixas. Cada foto sobe uma vez só (já existindo no balde, é pulada).

As cópias de `semanal/` somem sozinhas depois de **56 dias** (8 semanas); as fotos em `comprovantes/` ficam (como no Supabase). Apagar uma foto ou um dado no sistema **não** apaga no S3: a foto tem de ser apagada também em `comprovantes/` do balde, e as cópias de `semanal/` somem em até 56 dias. Não reduza o "Max rows" da Data API do Supabase para menos de 1000: o backup e o download dos logs leem de 1000 em 1000 e parariam na primeira parte. O endereço só aceita `Authorization: Bearer <BACKUP_TOKEN>`, uma senha **diferente** da `ROTINA_TOKEN` (quem tem esta lê todos os dados), e fica fora do login no `proxy.ts`. A chave secreta do Supabase nunca sai da Amplify. A rota só lê: não altera nada no banco.

**Montar na AWS (uma vez).** A Lambda e o agendamento ficam em Ohio, como a rotina. O balde deveria ficar em **São Paulo** (`sa-east-1`), como o banco, para a cópia com dados de saúde de menores não ficar guardada fora do Brasil (decisão de 21/12/2026), e é essa a região que a Lambda usa se nada for dito (`regiaoDoBalde` em `index.mjs`). Mas em 25/12/2026 o console mostrou São Paulo como indisponível para esta conta, e o balde foi criado em **Ohio** (`us-east-2`), com a variável `BACKUP_REGIAO=us-east-2` na Lambda. Pendência: ao passar a conta para o plano pago, ver se São Paulo libera e mudar o balde (criar o novo, trocar `BACKUP_BALDE` e apagar `BACKUP_REGIAO`).

1. **Balde S3** (https://us-east-2.console.aws.amazon.com/s3/home?region=us-east-2; em São Paulo, quando liberar: https://sa-east-1.console.aws.amazon.com/s3/home?region=sa-east-1) > Criar bucket: nome `isadance-backup-<sufixo>` (o nome tem de ser único no mundo: use um sufixo seu, como letras aleatórias), a região escolhida, **Bloquear todo o acesso público** ligado, criptografia padrão (SSE-S3), versionamento desligado. Depois, aba **Gerenciamento** > Criar regra de ciclo de vida: nome `apagar-semanais`, prefixo `semanal/`, "Expirar as versões atuais dos objetos" em **56 dias**.
2. **Permissão da Lambda só nesse balde:** Lambda > `isadance-rotina-diaria` > Configuração > Permissões > clique no nome da função (role) > Adicionar permissões > Criar política em linha > JSON (troque `SUFIXO`), nome `isadance-backup-s3`:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject"], "Resource": "arn:aws:s3:::isadance-backup-SUFIXO/*" },
       { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::isadance-backup-SUFIXO" }
     ]
   }
   ```
   O `ListBucket` faz a AWS responder "não existe" (em vez de "proibido") quando a foto ainda não está no balde.
3. **Variáveis da Lambda** (Configuração > Variáveis de ambiente), além das da rotina: `BACKUP_URL` = `https://main.d1q0s564s42n9c.amplifyapp.com/api/backup`, `BACKUP_TOKEN` = a mesma senha cadastrada na Amplify, `BACKUP_BALDE` = o nome do balde e, enquanto o balde estiver em Ohio, `BACKUP_REGIAO` = `us-east-2`. Troque também o código pelo `../aws/rotina-diaria/index.mjs` novo e clique em **Deploy**. Em Configuração geral, suba o tempo limite para **15 min** (não custa nada a mais se não for usado): no ensaio a cópia inteira levou segundos, mas o log cresce para sempre e a cópia é sempre completa.
4. **Agendamento:** EventBridge > Scheduler > Criar agendamento: nome `isadance-backup-semanal`; cron `0 4 ? * SUN *`; fuso **America/Sao_Paulo**; janela flexível desativada. Destino: Lambda `isadance-rotina-diaria`, com a entrada (payload) `{"tarefa":"backup"}`. Política de repetição: **2** tentativas, idade máxima **1 hora**. Repetir é seguro: as partes do dia são regravadas e o `pronto.json` vem por último. Se uma rodada repetida no mesmo dia falhar no meio, podem sobrar partes da rodada anterior; a restauração percebe (as contagens não batem com o `pronto.json`) e recusa. Por isso, evite testar o backup aos domingos.
5. Teste: aba **Testar** da Lambda com o evento `{"tarefa":"backup"}`. O resultado mostra as contagens; no balde aparece `semanal/<hoje>/pronto.json`.

**Baixar uma cópia** (pelo CloudShell, que já entra com a sua permissão; https://us-east-2.console.aws.amazon.com/cloudshell/home?region=us-east-2):

```bash
aws s3 ls s3://isadance-backup-SUFIXO/semanal/                  # as datas disponíveis
aws s3 cp s3://isadance-backup-SUFIXO/semanal/AAAA-MM-DD/ copia/semanal/AAAA-MM-DD/ --recursive
aws s3 cp s3://isadance-backup-SUFIXO/comprovantes/ copia/comprovantes/ --recursive
# (com o balde em São Paulo, acrescente --region sa-east-1 a cada linha)
zip -r copia.zip copia
```

Depois, **Ações > Baixar arquivo** > `copia.zip`, e apague no CloudShell: `rm -rf copia copia.zip`. A cópia tem dados pessoais das alunas, inclusive de menores (CPF, nascimento, saúde), e fotos dos comprovantes:

- baixe e descompacte numa pasta **fora** do OneDrive e **fora** da pasta do projeto (o `.gitignore` barra `copia/` e `copia*.zip`, mas não confie só nele);
- nunca mande o zip por e-mail, WhatsApp ou nuvem;
- terminado o ensaio, no mesmo dia: rode o `--limpar` e apague o zip **e** a pasta descompactada com Shift+Delete (ou esvazie a Lixeira).

**Ensaiar a restauração** (no banco atual, num esquema separado `restauracao_teste`; o sistema não é tocado). Precisa no `.env.local`:

- `SUPABASE_DB_URL` (Supabase > **Connect** > Session pooler; símbolos da senha viram código, ver `.env.example`). É a senha do dono do banco: nunca no git, na Amplify ou no chat;
- `SUPABASE_DB_CA`, o caminho do certificado do banco (Supabase > Database > Settings > SSL Configuration > **Download certificate**), guardado fora do projeto. Sem ele o script recusa; em rede confiável (a de casa), dá para acrescentar `--sem-certificado` aos comandos.

Dentro de `web/`, apontando para a pasta descompactada:

```bash
node --env-file=.env.local scripts/restaurar-backup.ts <copia>/semanal/AAAA-MM-DD --esquema restauracao_teste --preparar-teste
node --env-file=.env.local scripts/restaurar-backup.ts <copia>/semanal/AAAA-MM-DD --esquema restauracao_teste --conferir
node --env-file=.env.local scripts/restaurar-backup.ts <copia>/semanal/AAAA-MM-DD --esquema restauracao_teste --limpar
```

O `--conferir` compara linha a linha cada tabela da cópia com o sistema (e as fotos pelo conteúdo) e termina com "Tudo certo: a cópia volta igual ao sistema". Ele compara com o banco **de agora**: o que foi criado depois da cópia aparece como "só no sistema" (os logs já são cortados na hora do início da cópia). O mesmo vale para as fotos: baixa feita depois da cópia faz a linha "fotos" acusar diferença. Por isso, confira logo depois de baixar uma cópia recente, ou leia essas diferenças como esperadas. A carga (no ensaio e na restauração de verdade) confere as contagens de cada tabela com o `pronto.json`: cópia baixada pela metade é recusada, sem gravar nada. Ensaio feito em 21/12/2026: 9 tabelas e 3 fotos iguais.

**Restaurar de verdade** (só num projeto Supabase **novo e vazio**, com o 01 e do 03 ao 09 rodados, sem o 02): preencha `RESTAURAR_DB_URL`, `RESTAURAR_SUPABASE_URL` e `RESTAURAR_SECRET_KEY` do projeto novo e rode com `--esquema public`. O script recusa se o destino for o projeto atual ou já tiver alunas ou logs. Os logins da equipe (Authentication) não estão na cópia: teriam de ser recriados. O teste completo dessa restauração fica para a Etapa 12.

## Configurações (só a dona)

- Lista os logins da equipe com o e-mail de cada um (função `logins_da_equipe()`, `06-configuracoes.sql`). A senha não pode ser vista, só trocada.
- **Trocar senha:** a dona digita a senha nova duas vezes (mínimo de 8 caracteres) e confirma com a senha dela. O servidor confere a senha dela com um login descartável (`supabaseDescartavel()`), grava a nova com a chave secreta (`auth.admin.updateUserById`), registra no Log ("Trocou a senha", nunca a senha) e encerra as sessões daquele login (`encerrar_sessoes()`). Errar a própria senha também fica no Log.
- **Fim das sessões na hora:** o crachá de login vale até 1 hora e o banco confere só a assinatura dele. Por isso `eh_da_equipe()`, `eh_dona()` e `membro_da_sessao()` exigem também que a sessão do crachá exista em `auth.sessions` (`sessao_ativa()`). Quem estava logado com a senha antiga cai em "Acesso encerrado" e entra de novo.
- Cadastrar e desligar logins continua pelo Supabase (seção acima).

## Observação: Cache Components

O projeto usa `cacheComponents` (ligado em `next.config.ts`). Com essa opção, uma tela que depende da hora da requisição, como a data de hoje ou dados do banco, precisa:

1. Ler esse dado dentro de um componente `async`, com `await hoje()` ou `await connection()`.
2. Ficar dentro de um `<Suspense>` na página.

As páginas `(painel)/page.tsx`, `alunas/page.tsx` e `mensalidades/page.tsx` seguem esse padrão.

Com `cacheComponents`, o Next também não fecha uma tela ao navegar: ele a esconde e a mostra de novo como estava, com o que foi digitado (até 3 telas; ver `node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md`). Num formulário de cadastro isso é errado, porque reabrir mostraria um rascunho velho como se fosse o dado salvo. Por isso todo formulário fica dentro de `<DescartaAoSair>` (`src/components/formulario.tsx`), que o recria do zero quando a tela é escondida. Use o mesmo envoltório em formulários novos.

O servidor da AWS roda em UTC (3 horas à frente de Brasília). Toda lógica de "que dia é hoje" usa `hoje()`, que devolve o dia em Brasília (`src/lib/fuso.ts`). Não use `new Date()` direto para isso.

## Publicar na AWS

O sistema roda na **AWS Amplify Hosting**, no projeto "Blank Slate" da conta AWS (nova experiência da AWS, região **Ohio, `us-east-2`**, fixa pelo país do cadastro). Endereço: https://main.d1q0s564s42n9c.amplifyapp.com

- **Como publica:** a cada push na branch `main`, a Amplify baixa o repositório e segue a receita do `../amplify.yml`: Node 22, `npm ci`, confere se as chaves do Supabase, do Asaas, da rotina e do backup existem, grava as chaves no `.env.production` e roda `npm run build`. Leva uns 5 minutos.
- **Chaves:** ficam no console da Amplify, em **Hosting > Environment variables**: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `ASAAS_URL`, `ASAAS_API_KEY` (sem a barra antes do `$`), `ASAAS_WEBHOOK_TOKEN`, `ROTINA_TOKEN` e `BACKUP_TOKEN`, sem aspas; e, conforme a conta do Asaas, `ASAAS_WHATSAPP_TESTE` ou `ASAAS_LIBERAR_TODOS`. A `AMPLIFY_MONOREPO_APP_ROOT=web` a Amplify cria sozinha. Para trocar uma chave: mude o valor lá e faça um novo deploy (**Redeploy this version**), porque o valor é gravado na hora do build.
- **Logs de build:** no console da Amplify, clique no deploy e abra a fase que falhou. Se faltar uma chave, o build para com "Falta a variavel X no console da Amplify".
- **Logs do servidor** (erros com o sistema já no ar): CloudWatch, pelo link **Hosting > Monitoring** da Amplify.
- **Não ative** o firewall (WAF, US$ 15/mês) nem "recursos avançados" da conta (irreversível).
- **Velocidade (medida em 27/11/2026, servidor em Ohio e banco em São Paulo):** com o servidor ativo, as telas com dados abrem em 0,9 a 1,5 s (Painel 0,9 s, Mensalidades 1,1 s, Alunas 1,3 s). O primeiro acesso depois de um tempo parado leva uns 4,5 s, porque o servidor precisa "acordar". É a referência para decidir, antes da produção, se vale aproximar o banco do servidor.
- **Supabase pausado:** no plano gratuito, o Supabase pausa o projeto depois de 7 dias sem uso. O login passa a dizer "Não foi possível entrar agora". Para resolver, restaure o projeto no painel do Supabase.

## Versões

O sistema segue o versionamento semântico (X.Y.Z), registrado no `../CHANGELOG.md`. Até a produção, a versão é `0.<etapa>.0`. Para publicar uma versão: mude o `"version"` do `package.json`, rode `npm install --package-lock-only`, escreva as mudanças no `CHANGELOG.md`, faça o commit e marque com `git tag -a vX.Y.Z -m "..."` e `git push --tags`.

## Como acrescentar um campo no cadastro

Exemplo: o cliente pede a data de nascimento da aluna.

1. **Banco:** no SQL Editor do Supabase, `alter table alunas add column data_nascimento date;` (e guarde o comando num arquivo novo em `../supabase/`).
2. **Leitura:** em `src/lib/dados.ts`, acrescente o campo no tipo `Aluna`, em `colunasAluna`, em `LinhaAluna` e em `paraAluna`.
3. **Gravação:** em `src/app/(painel)/alunas/acoes.ts`, leia o campo do `formData`, valide se precisar e inclua no objeto `aluna`.
4. **Tela:** em `formulario-aluna.tsx`, acrescente um `<Campo>` com o `<input>`.
