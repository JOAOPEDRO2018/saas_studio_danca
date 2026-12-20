# Etapa 10b — Logs para sempre, mensalidades na AWS, alarme e backup semanal

Data: 20/12/2026. Situação: aguardando aprovação do usuário (checagem do construtor feita).

## Para que serve

A 10a deixou a cobrança automática às 9h funcionando. A 10b fecha a parte de "operação" do sistema antes da
Etapa 11 (refinamento com a cliente):

1. **Logs para sempre, com consulta e download.** A dona precisa poder consultar o histórico quando quiser
   ("a cópia serve como backup caso a dona precise consultar"). Em vez de apagar o log com mais de 1 ano e mandar
   uma cópia por e-mail (regra antiga do `docs/plano.md`, linha 33), o log **não é mais apagado**, e a aba Logs
   ganha **filtros** e um botão para **baixar em Excel** o que o filtro achou. Medido em 20/12/2026: 1.162
   registros, ~400 bytes cada; em produção (≈40 alunas) a estimativa é de 4 a 18 MB por ano, longe do limite do
   Supabase (500 MB no gratuito).
2. **Sem dado sensível no log (LGPD).** Guardar para sempre só é aceitável se o log deixar de guardar os valores
   de CPF, telefone, nascimento, endereço e restrição médica (princípio da necessidade, LGPD art. 6º, III). O log
   passa a registrar só que o campo mudou.
3. **Mensalidades geradas pela rotina da AWS.** Hoje a geração do mês roda no banco (pg_cron, 3h). Ela passa para a
   rotina das 9h, que já existe na AWS, e o pg_cron sai.
4. **Aviso quando a rotina falhar.** Hoje a falha só fica no log da Lambda (spec da 10a, "fora do escopo").
5. **Backup semanal.** O plano gratuito do Supabase não guarda nenhuma cópia do banco. Passa a existir um backup
   semanal na AWS (S3), com restauração escrita e testada.

## Decisões do usuário

- Logs: **ficam para sempre**; a rotina de limpeza e a cópia por e-mail (SES) **saem**.
- LGPD: **opção B** — o log para de guardar os valores dos campos sensíveis (fica "alterado"). Descartadas: A
  (guardar tudo com valores para sempre: conflita com a LGPD) e C (mascarar depois de 1 ano: exige rotina anual e
  abrir exceção na trava que proíbe alterar log). Consequência aceita: não dá mais para desfazer uma edição de
  telefone a partir do log.
- Lista de campos ocultos, filtros e formato do download, como propostos abaixo: **aprovados** ("está certo").
- Mensalidades: **juntas na rotina das 9h** (um agendamento só); no dia 1º, entre 3h e 9h, a mensalidade do mês
  ainda não aparece — aceito.
- Alarme: **CloudWatch + SNS por e-mail**, para o **e-mail do usuário (desenvolvedor)**, sem SES.
- Backup: **opção A** (cópia semanal no S3, últimas 8 semanas, com fotos dos comprovantes e restauração testada).
  Descartadas: plano Pro do Supabase (US$ 25/mês, não copia as fotos) e deixar para a etapa 12.
- Teste da restauração: **parcial nesta etapa** (esquema separado no banco atual); o teste completo fica para
  depois.
- Caminho do backup: **1** — a Lambda só "aperta o botão": chama uma rota de leitura do sistema, protegida por um
  token próprio, que entrega os dados em partes. A chave secreta do Supabase continua só na Amplify.

## Objetivos

- A dona filtra o log por período, pessoa, área e nome, e baixa o resultado inteiro num arquivo que abre no Excel.
- Nenhum valor dos campos sensíveis entra no log a partir desta etapa.
- Nenhum registro de log pode ser apagado (nem com a chave secreta); só o SQL Editor (dono da tabela), de
  propósito, para a limpeza dos dados de teste na etapa 12.
- A mensalidade do mês nasce todo dia às 9h, antes da cobrança das atrasadas, sem pg_cron.
- Se a rotina diária ou o backup falhar, o usuário recebe um e-mail.
- Toda semana existe uma cópia completa (tabelas + fotos) num balde S3 privado, e o procedimento de restauração
  foi executado de verdade pelo menos uma vez.

## Fora do escopo

- Outras melhorias de telas (histórico dentro da ficha da aluna, visões das demais abas): Etapa 11, com a cliente.
- Copiar os logins (Supabase Auth): senhas não saem do Auth. Na restauração, os logins são recriados (ver abaixo).
- Apagar agora os valores sensíveis dos logs antigos: são dados de teste, zerados na etapa 12 (a trava proíbe
  UPDATE, e não vale abrir exceção para isso).
- Backup diário, ou mais de 8 semanas de histórico.
- Anti-goal: nenhum segredo forte (chave secreta do Supabase, senha do banco) passa a morar na AWS.

## Abordagens consideradas

Para os logs e o alarme há um caminho sensato só (ver decisões). A escolha real foi **como a AWS chega aos dados
do backup**:

| | Como | Por que sim / por que não |
|---|---|---|
| **1. AWS aperta o botão (escolhida)** | Lambda chama `/api/backup` (token próprio, só leitura), recebe os dados em partes e links temporários das fotos, grava no S3 | Mesmo padrão da 10a; chave secreta só na Amplify. Custo: paginar (resposta da Amplify tem limite de ~6 MB e de tempo) |
| 2. Lambda direto no Supabase | Lambda guarda a chave secreta | Chave mais poderosa em dois lugares |
| 3. `pg_dump` na Lambda | Senha do banco na AWS + binário do Postgres | Pacote extra, segredo forte na AWS, não copia fotos |

## Como fica

### 1. Logs sem dado sensível (SQL)

Novo arquivo `supabase/09-logs-e-backup.sql`, rodado pelo usuário no SQL Editor antes do push. Ele:

- Recria `public.registrar_alteracao()` (versão atual em `07-asaas.sql:89`) com uma lista de campos ocultos:
  `cpf`, `responsavel_cpf`, `data_nascimento`, `whatsapp`, `responsavel_telefone`, `email`, `endereco`, `bairro`,
  `cep`, `restricao_medica`. Para esses campos, o par `{antes, depois}` continua sendo gravado, mas cada valor
  **não nulo** vira o texto `"oculto"` (nulo continua nulo). Assim o log ainda diz se o campo foi preenchido,
  apagado ou alterado, sem o valor. A comparação "mudou ou não" continua sendo feita com os valores reais, antes
  de ocultar. Vale para inclusão, alteração e remoção, em todas as tabelas com o gatilho.
  Continuam com valor: `nome`, `responsavel`, `cidade`, `uf`, valores, datas de vencimento, `ativa`, turmas,
  pagamentos e cobranças.
- Recria `public.proteger_logs()`: **DELETE sempre recusado** ("Registros do log não podem ser apagados."),
  UPDATE recusado como hoje, INSERT com `criado_em := now()` como hoje.
- `revoke delete on logs from service_role` (a limpeza anual não existe mais).
- `select cron.unschedule('gerar-mensalidades')` (tolerante a já não existir).
- Atualiza `supabase/testes/05-travas.sql` (hoje confere que o job das 3h existe; passa a conferir que não
  existe, que DELETE de log é recusado e que um CPF alterado aparece como `"oculto"`).
- `04-logs.sql` não é editado (arquivo histórico, já rodado); o `09` explica a mudança no cabeçalho.

Tela: `logs-formatar.ts` mostra `"oculto"` como **"CPF: alterado"** (alteração), **"CPF: preenchido"**
(inclusão com valor) ou **"CPF: apagado"** (de valor para nulo), nunca o texto `oculto` cru. Registros antigos
(com valores) continuam sendo mostrados como hoje.

Conhecido e aceito: na tentativa de login com senha errada, o log guarda o e-mail digitado em `quem` (já é assim;
serve para a segurança). Fica para sempre como os demais.

### 2. Aba Logs: filtros e download

Filtros (na URL, para a paginação e o download respeitarem o mesmo filtro):

- **De / Até** (datas no horário de Brasília; "Até" inclui o dia inteiro). Vazio = sem limite.
- **Quem fez**: lista com os nomes da equipe e "Sistema". Filtra `quem` igual ao nome.
- **Área**: Alunas, Turmas, Matrículas, Mensalidades, Pagamentos, Cobranças, Acessos e Todas. "Acessos" =
  registros sem `tabela` (entradas, saídas, senha errada) **ou** com `tabela = 'equipe'` (troca de senha, que o
  `06-configuracoes.sql:103` grava assim). Escolha do gestor, a partir da checagem do construtor.
- **Aluna/turma**: texto procurado em `descricao` (sem diferenciar maiúsculas; `%` e `_` digitados são tratados
  como texto, não como curinga).

O filtro vira `WHERE` na consulta ao banco (nunca filtragem no navegador), sobre o índice `logs(criado_em desc)`
que já existe. Paginação de 50 como hoje. Sem filtro: tudo, do mais recente para o mais antigo (como hoje). O
subtítulo da página deixa de dizer "nos últimos 12 meses".

Download (**Baixar**):

- Baixa **tudo o que o filtro achou**, não só a página. Funciona para qualquer período (sem teto): o arquivo é
  montado em partes, para nenhuma resposta passar do limite de tamanho da Amplify, e nenhuma consulta pedir mais
  de 1000 linhas (limite silencioso do supabase-js). Como montar em partes fica com o construtor.
- Formato **CSV para o Excel brasileiro**: UTF-8 com BOM, separador `;`, quebras `\r\n`, aspas quando preciso.
  Colunas: Quando (dd/mm/aaaa hh:mm, Brasília), Quem, O que fez, Onde, Detalhes (as mesmas frases da tela,
  separadas por " | ").
- Proteção contra fórmula no Excel: célula que começa com `=`, `+`, `-`, `@`, tab ou CR ganha um `'` na frente.
- Nome do arquivo: `isadance-logs-<de>-a-<ate>.csv` (ou `isadance-logs-tudo.csv`).
- Só a dona (para a recepção, 404, como a página).
- Sem biblioteca nova.

### 3. Mensalidades na rotina das 9h

- `/api/rotina`, **no primeiro pedido** (sem `aPartirDe`), chama `gerar_mensalidades()` antes de gerar cobranças,
  e responde também `mensalidadesCriadas` (número). Pedidos seguintes (com `aPartirDe`) não geram de novo.
- A Lambda soma `mensalidadesCriadas` nos totais do log dela.
- Se a geração falhar, a rotina responde 500 (a Lambda falha e o alarme avisa); as cobranças não rodam nesse dia
  (a geração é pré-requisito barato e raro de falhar; o botão manual continua existindo).
- O cadastro de aluna continua gerando na hora (`alunas/acoes.ts:71`).

### 4. Alarme de falha

- Tópico SNS `isadance-alertas` (Ohio), assinatura por e-mail para o e-mail do usuário (ele confirma o link).
- Alarme do CloudWatch sobre a métrica `Errors` da Lambda `isadance-rotina-diaria`: soma ≥ 1 em 1 hora →
  `isadance-alertas`. Dados ausentes = não é alarme. Cobre a rotina e o backup (mesma Lambda).
- Feito pelo usuário no console, com links `https://us-east-2.console.aws.amazon.com/...` e passo a passo no
  `web/README.md`. Teste: disparar uma falha de propósito (ex.: rodar a Lambda com um evento de teste inválido)
  e ver o e-mail chegar.

### 5. Backup semanal

**Rota `/api/backup`** (POST, fora do `proxy.ts` como a rotina):

- Autorização `Bearer <BACKUP_TOKEN>`, token **diferente** do `ROTINA_TOKEN`, comparado em tempo constante
  (`tokenConfere`). Sem ele: 401.
- Só lê (usa a chave secreta do servidor, mas nenhum caminho escreve).
- Pedido: `{ tabela, aPartirDe }`. Tabelas, na ordem das chaves estrangeiras (a mesma da restauração):
  `turmas`, `alunas`, `matriculas`, `mensalidades`, `equipe`, `pagamentos`, `clientes_asaas`, `cobrancas`, `logs`,
  e o pseudo-item `comprovantes` (fotos de `pagamentos.comprovante`). `equipe` vem antes de `pagamentos` e
  `cobrancas` porque eles apontam para ela (ajuste do plano). `matriculas` (chave composta) e `equipe` também vão
  inteiras, sem cursor.
- Resposta: `{ linhas, proximo }` em partes (ordem pela chave primária, `WHERE chave > aPartirDe`, nunca OFFSET),
  com tamanho de parte que fique bem abaixo de ~6 MB e de 1000 linhas por consulta. Exceção: `clientes_asaas` tem
  o **CPF como chave**, então é lida de uma vez, sem paginar, para o CPF nunca viajar como `aPartirDe`/`proximo`
  (escolha do gestor; a tabela tem uma linha por aluna). Para `comprovantes`: a lista
  de arquivos do balde `comprovantes` em partes, cada um com um link assinado de poucos minutos.
- Erros sem dados pessoais no corpo nem no log (só nome da tabela e mensagem genérica).
- `BACKUP_TOKEN` entra na conferência de nomes e no `.env.production` do `amplify.yml`, e no `.env.example`.

**Lambda** (`aws/rotina-diaria/index.mjs`, mesma função, colada no console, sem pacotes; o SDK do S3 já vem no
runtime Node da Lambda):

- O evento diz a tarefa: `{"tarefa":"backup"}` → backup; vazio ou `{"tarefa":"rotina"}` → rotina (o agendamento
  das 9h atual continua funcionando sem mudar).
- Backup: percorre as tabelas com o vai-e-volta do `proximo`, grava cada parte recebida como
  `semanal/<AAAA-MM-DD>/<tabela>/<NNNN>.json` (um arquivo por parte, para a Lambda não acumular anos de log na
  memória) e `semanal/<AAAA-MM-DD>/pronto.json` por último (marca de cópia completa, com contagens).
  Fotos em `comprovantes/<mesmo caminho do Supabase>`, enviadas **só se ainda não existem** no S3 (as fotos
  nunca são apagadas no sistema: `pagamentos` não aceita DELETE).
- Variáveis novas: `BACKUP_URL`, `BACKUP_TOKEN`, `BACKUP_BALDE`. Log da Lambda: só contagens.
- Tempo limite da Lambda aumentado o suficiente para o backup (valor fica com o construtor, medido).
- Qualquer falha → erro → alarme.

**Balde S3** (Ohio, criado pelo usuário no console, passo a passo no README):

- Privado, "Bloquear todo o acesso público" ligado, criptografia padrão (SSE-S3).
- Regra de ciclo de vida: objetos em `semanal/` expiram em **56 dias** (8 semanas). `comprovantes/` não expira.
- A função da Lambda ganha permissão só nesse balde: gravar, ler e listar (para saber se a foto já existe).

**Agendamento**: novo agendamento no EventBridge Scheduler, `isadance-backup-semanal`, **domingo às 4h
(America/Sao_Paulo)**, chamando a mesma Lambda com `{"tarefa":"backup"}`.

**Restauração** (`web/scripts/restaurar-backup.ts`):

- Entrada: uma pasta local com uma cópia semanal baixada do S3 (o README explica como baixar pelo **CloudShell**
  do console da AWS, sem criar chave de acesso) e as fotos.
- Grava num banco Supabase **vazio** (estrutura criada rodando `01` a `09`), pela conexão direta do Postgres
  (`SUPABASE_DB_URL` no `.env.local`, segredo, nunca impresso). Recusa se as tabelas já tiverem dados.
- Dentro de uma transação, com `set session_replication_role = replica`, para que os gatilhos não disparem
  (senão `proteger_logs` reescreveria as datas como "agora" e `registrar_alteracao` criaria um log por linha).
  Insere na ordem das chaves estrangeiras.
- Envia as fotos de volta para o balde `comprovantes`.
- Logins: `equipe.user_id` aponta para o Auth. O README descreve recriar os logins da equipe e acertar o
  `user_id` (ou criar o login com o mesmo id, se o Auth permitir; fica com o construtor).
- Imprime só contagens por tabela.

**Teste da restauração nesta etapa: parcial** (decisão do usuário, opção B; não há como testar num segundo projeto
agora, e não há Docker na máquina para um Supabase local):

- O script aceita um **esquema de destino**. No teste, o destino é um esquema `restauracao_teste` **dentro do banco
  atual**, com as mesmas tabelas, colunas, restrições (`check`, `not null`, `unique`) e chaves estrangeiras entre
  as tabelas copiadas (preparo em SQL, fica com o construtor). Esquema novo não é exposto pela API do Supabase.
- Confere: todas as linhas de todas as tabelas voltam iguais às de `public` (contagem e conteúdo, inclusive datas,
  `jsonb` e números), a ordem das chaves estrangeiras funciona e as datas dos logs não mudam.
- Fotos: confere que cada arquivo no S3 é byte a byte igual ao do balde `comprovantes` (não devolve ao Storage).
- No fim, `drop schema restauracao_teste cascade`. Nenhum dado sai do banco atual.
- **Não testado nesta etapa:** gatilhos desligados com `session_replication_role` no esquema `public`, devolução
  das fotos ao Storage e recriação dos logins. O **teste completo fica pendente** (sugestão: na etapa 12, num
  projeto vazio, antes de entrar dado real) e vai registrado no `docs/plano.md`.
- O script se recusa a gravar em `public` de um banco que já tem dados (proteção contra restaurar por cima do
  sistema por engano).

## Restrições

- Tudo da seção "Segurança e LGPD" do `CLAUDE.md`. Em especial: CPF, nascimento, telefone, restrição médica nunca
  em log, console, URL ou erro — inclusive no log da Lambda e nas respostas de erro de `/api/backup`.
- O backup contém todos os dados pessoais: balde privado, criptografado, só a função da Lambda escreve, 8 semanas.
- Nenhum segredo forte na AWS (só `ROTINA_TOKEN` e `BACKUP_TOKEN`).
- Sem dependência nova no sistema publicado. Para o script de restauração, uma dependência de desenvolvimento
  (cliente Postgres, ex. `pg`) é aceitável, com `npm audit`.
- `cacheComponents`: leituras com `await connection()`; formulário de filtros dentro de `DescartaAoSair` se for
  um formulário de ação (ver `web/README.md`).
- Testes em `src/lib/*.test.ts` (node:test) e `aws/rotina-diaria/*.test.mjs`; verificação em
  `web/scripts/verificar-*.ts`.

## Documentação e versão

- `docs/plano.md`: linha 33 (logs para sempre, sem valores sensíveis) e linha 50 (10b feita).
- `web/README.md`: rotina (mensalidades às 9h), alarme, balde, agendamento do backup, restauração, `BACKUP_TOKEN`.
- `CHANGELOG.md` em português para o usuário.
- Versão **0.10.2** (escolha do gestor: a 10b ainda é a etapa 10; `0.11.0` fica para a Etapa 11).
- Revisores no fim: `seguranca` e `governanca-dados` em paralelo, mais a revisão geral (opus).

## Fica com o construtor

- Como o download monta o arquivo em partes (ex.: o navegador pede páginas a uma rota e junta; ou resposta em
  fluxo, se a Amplify suportar).
- Tamanho das partes do `/api/backup`, tempo limite da Lambda.
- Validação dos parâmetros de filtro (datas inválidas → ignoradas; área desconhecida → todas).
- Formato exato do JSON de backup (desde que a restauração o leia de volta sem perda: datas, `jsonb`, números).
- Como preparar o esquema `restauracao_teste` (ex.: `create table ... (like public.x including all)` e depois as
  chaves estrangeiras).
