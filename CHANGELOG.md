# Mudanças do sistema IsaDance

Cada versão tem o formato **X.Y.Z** (versionamento semântico):

- **X (maior):** mudança que exige uma ação manual para atualizar, como rodar um script no banco, trocar as chaves no console da AWS ou mudar o jeito de a equipe trabalhar.
- **Y (menor):** função nova, sem quebrar o que já existia.
- **Z (correção):** ajuste ou correção de bug.

Enquanto o sistema está em construção, a versão começa com **0** e o número do meio acompanha a etapa do plano (`docs/plano.md`): a Etapa 8 será a `0.8.0`. A **1.0.0** é a entrada em uso real no studio (Etapa 12).

A versão fica em `web/package.json`, aparece no rodapé do menu do sistema e é marcada no git com uma tag (`v0.7.0`). Para publicar uma versão nova: atualizar o `package.json`, escrever aqui o que mudou, fazer o commit e criar a tag (`git tag -a v0.8.0 -m "..."` e `git push --tags`).

## 0.10.2 (21/12/2026)

- **Logs para sempre:** nenhum registro é apagado, nem depois de 1 ano. A limpeza automática com cópia por e-mail, que estava no plano, foi cancelada.
- **Dados sensíveis fora do log:** quando alguém muda CPF, data de nascimento, telefone, e-mail, endereço ou restrição médica, o log mostra só "CPF: alterado" (ou "preenchido", "apagado"), sem o valor. Vale daqui para a frente.
- **Filtros na aba Logs:** por período, por quem fez (ou "Sistema"), por área (alunas, turmas, mensalidades, acessos...) e por nome da aluna ou da turma.
- **Baixar os logs:** o botão **Baixar** gera uma planilha (CSV, abre no Excel) com tudo o que o filtro encontrou, não só a página da tela.
- **Mensalidades do mês** agora são geradas pela rotina das 9h da AWS, junto com as cobranças, e não mais pelo agendador das 3h do Supabase.
- **Alarme:** se a rotina das 9h ou o backup falharem, chega um e-mail.
- **Backup semanal:** todo domingo às 4h, uma cópia completa dos dados e das fotos dos comprovantes vai para um balde privado da AWS (S3), por enquanto em Ohio (EUA), porque a região de São Paulo apareceu indisponível para a conta. A mudança para São Paulo fica pendente. Ficam as cópias das últimas 8 semanas. A restauração foi ensaiada e a cópia voltou igual ao sistema; o teste completo, num banco novo, fica para a Etapa 12.
- Para atualizar: rodar `supabase/09-logs-e-backup.sql` e depois `supabase/testes/05-travas.sql` no SQL Editor **antes** de publicar; cadastrar `BACKUP_TOKEN` (diferente da `ROTINA_TOKEN`) no console da Amplify (sem ela, o build para); depois de publicar, montar na AWS o alarme, o balde, a permissão, as variáveis e o agendamento do backup. Passo a passo em `web/README.md`, seções "Alarme de falha" e "Backup semanal".

## 0.10.1 (20/12/2026)

- O quadro de ajuda da tela **Mensalidades** agora explica a cobrança automática das 9h e o WhatsApp mandado pelo Asaas. O texto antigo ainda pedia para mandar o link pelo WhatsApp, o que faria a família receber a cobrança duas vezes.

## 0.10.0 (05/12/2026)

- **Cobrança automática todos os dias às 9h:** a AWS dispara o sistema, que gera as cobranças das mensalidades atrasadas dos últimos 30 dias, sem ninguém apertar botão.
- **WhatsApp pelo Asaas** para quem paga: "cobrança criada" (com o link do boleto/Pix), "cobrança vencida" (uma vez, no dia seguinte ao vencimento da cobrança) e "pagamento recebido" (o recibo). E-mail, SMS e ligação desligados. Cada mensagem custa R$ 0,55.
- A cobrança automática e o botão **Gerar cobranças atrasadas** cobram só **alunas ativas**. Mensalidade atrasada de quem saiu, a dona cobra pelo botão daquela mensalidade, se quiser.
- Se o celular de quem paga mudar na ficha, o Asaas é atualizado antes da próxima cobrança, para a mensagem não ir para o número antigo.
- **Modo de teste:** com um celular de teste configurado, só ele recebe cobrança e WhatsApp; as outras alunas aparecem como "fora do modo de teste". Numa conta real do Asaas, sem o modo de teste e sem a liberação da produção, o sistema não cobra ninguém.
- Para atualizar: rodar `supabase/08-rotina.sql` no SQL Editor **antes** de publicar; cadastrar `ROTINA_TOKEN` no console da Amplify (sem ela, o build para); criar a Lambda e o agendamento das 9h. Passo a passo em `web/README.md`, seção "Rotina diária e WhatsApp".

## 0.9.0 (28/11/2026)

- **Ficha cadastral completa** da aluna, em blocos: Aluna (nascimento, CPF, e-mail), Endereço, Responsável (aparece para menor de idade), Saúde (restrição médica) e Turmas e cobrança. Cadastro novo exige a data de nascimento e os dados de quem paga; as alunas antigas continuam editáveis e mostram o que falta para gerar a cobrança.
- **Cobrança pelo Asaas** (por enquanto no ambiente de testes): na tela Mensalidades, **Gerar cobrança** numa mensalidade atrasada cria um boleto com Pix, com a multa de 2% e vencimento em 3 dias, e **Copiar link** copia o endereço da fatura para mandar pelo WhatsApp. **Gerar cobranças atrasadas** gera de uma vez as que venceram nos últimos 30 dias.
- Quem paga é o responsável, para aluna menor de 18 anos, ou a própria aluna.
- **Baixa automática:** quando o Asaas avisa que a cobrança foi paga, a mensalidade fica paga sozinha, com baixa "Asaas" no Log. Aviso repetido não duplica nada, e pagamento de mensalidade que já estava paga fica no Log como "pagamento em dobro", para a dona devolver.
- Dar baixa manual numa mensalidade com cobrança aberta cancela a cobrança no Asaas.
- Uma baixa do Asaas não pode ser desfeita pelo sistema.
- Para atualizar: rodar `supabase/07-asaas.sql` no SQL Editor do Supabase **antes** de publicar, e cadastrar `ASAAS_URL`, `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` no console da Amplify (sem elas, o build para). Passo a passo em `web/README.md`, seção "Asaas (sandbox)".

## 0.8.1 (28/11/2026)

- Botão de olho nos campos de senha, para conferir o que foi digitado.
- Aba **Configurações** (só a dona): os logins da equipe com o e-mail de cada um, e **Trocar senha** de qualquer login, inclusive o da dona, confirmando com a senha dela. A senha nova vale na hora, e os aparelhos com a senha antiga saem do sistema.
- O Log registra cada troca de senha (sem a senha) e as tentativas com a senha da dona errada.
- A tela de acesso negado agora diz "Acesso encerrado" e oferece entrar de novo.
- Ao entrar, o sistema carrega do zero. Antes, quem tinha a senha trocada e entrava de novo no mesmo navegador caía outra vez em "Acesso encerrado" no primeiro clique, porque o navegador guardava as telas da sessão antiga.
- **Sair** encerra só o aparelho em que se clicou. Antes, sair no computador do balcão derrubava também a recepção logada no celular.
- Para atualizar: rodar `supabase/06-configuracoes.sql` no SQL Editor do Supabase **antes** de publicar o código (o login passa a conferir se a sessão ainda existe; sem a função nova, ninguém entra).

## 0.8.0 (28/11/2026)

- O sistema cria sozinho a mensalidade de cada mês, todo dia às 3h, com o valor e o dia de vencimento do cadastro. A aluna nova ou reativada começa a pagar no primeiro vencimento depois da entrada, e a mensalidade já aparece na hora do cadastro.
- **Dar baixa:** pagamento recebido no studio (dinheiro, Pix ou cartão) é registrado com a foto do comprovante, que é obrigatória. A foto é reduzida no próprio celular antes de enviar.
- **Conferência** (só a dona): as baixas ainda não conferidas, com a foto, o total por pessoa e por forma, e os botões Conferir e Desfazer (com motivo). Cada baixa mostra o valor devido ao lado do recebido e destaca valor a menos, multa não cobrada e pagamento registrado vários dias depois da data informada.
- Ninguém altera nem apaga uma baixa, nem marca uma mensalidade como paga sem passar por uma baixa. Cada foto vale para uma baixa só, e a data do pagamento não pode ser futura. As regras ficam no próprio banco.
- Ninguém da equipe apaga uma aluna (antes, apagar levava junto as mensalidades em aberto). Quem sai do studio fica inativa, como já era.
- A data a partir da qual a aluna é cobrada é definida pelo banco, sem como ser adiada pela tela.
- Para tirar alguém da equipe sem perder o histórico: `update equipe set ativa = false ...` (ver `web/README.md`).
- Mensalidade atrasada mostra a multa de 2% (sem juros), calculada no centavo exato, e a baixa já sugere o valor com a multa.
- Campo **Responsável** no cadastro da aluna.
- O Painel soma no "Recebido no mês" o valor que entrou de fato.
- Para atualizar: rodar `supabase/05-mensalidades.sql` no SQL Editor do Supabase **antes** de publicar o código (o login passa a conferir o campo `ativa` da equipe; sem ele, ninguém entra).

## 0.7.1 (27/11/2026)

- Trava de segurança: o código que lê a versão do sistema só pode rodar no servidor. Se um dia for usado no navegador, a geração do sistema falha em vez de expor a lista de bibliotecas usadas.

## 0.7.0 (27/11/2026)

Primeira versão na internet.

- O sistema está no ar na AWS (Amplify, região Ohio) e é publicado sozinho a cada envio para o GitHub.
- "Hoje" segue sempre o horário de Brasília. Antes, das 21h à meia-noite, o servidor (em UTC) já considerava o dia seguinte: aulas de amanhã no Painel e mensalidade do dia marcada como atrasada.
- Cancelar ou sair de um cadastro sem salvar descarta o que foi digitado, e reabrir mostra sempre o que está no banco, mesmo que outra pessoa tenha mudado nesse meio-tempo. Antes, ao reabrir a aluna ou a turma, aparecia o rascunho ou o valor antigo, e salvar desfazia a mudança da outra pessoa.
- Quando o banco está fora do ar, o login avisa "Não foi possível entrar agora" em vez de dizer que a senha está errada.
- Versão do sistema no rodapé do menu.
- Next.js atualizado para a 16.4.6, que corrige 7 falhas de segurança de gravidade moderada.

## 0.6.0 (08/11/2026)

- Aba **Logs**, só da dona: quem entrou e saiu, tentativas com senha errada, e cada cadastro ou alteração com o antes e o depois de cada campo.
- Ninguém altera nem apaga um registro do log com menos de 1 ano.

## 0.5.0 (21/10/2026)

- Login da equipe com e-mail e senha, com dois perfis: dona e recepção.
- Quem não está cadastrado na equipe não entra, mesmo com uma senha válida.

## 0.4.0 (21/10/2026)

- Cadastrar e editar alunas (com as turmas de cada uma) e turmas.
- Aluna que sai do studio fica inativa, sem perder o histórico.

## 0.3.0 (21/10/2026)

- Os dados passam a vir do banco (Supabase) em vez de dados de exemplo fixos.

## 0.2.0 (21/10/2026)

- Primeiras telas: Painel, Alunas, Turmas, Mensalidades e Login, com dados de exemplo.

## 0.1.0 (21/10/2026)

- Criação do projeto.
