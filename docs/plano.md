# Plano do sistema IsaDance

## Decisões

- **Um studio só** (IsaDance). Nada de multiempresa por enquanto.
- **Stack:** Next.js (pasta `web/`) + Supabase (banco Postgres e login).
- **Hospedagem:** AWS. É um objetivo de aprendizado também, então cada etapa de AWS vem explicada.
- **Cobrança:** Asaas.
- **Telas:** versão enxuta. O protótipo do Stitch (`stitch/` e `prototipo/`) fica só como referência visual. Funções novas entram quando forem necessárias.

## Fluxo de cobrança pedido pelo cliente

1. Cada aluna tem uma mensalidade por mês, com dia de vencimento.
2. **Um dia depois do vencimento**, se a mensalidade não consta como paga, o sistema gera o boleto e envia uma mensagem no WhatsApp da aluna com ele.
3. Quando o pagamento é feito, o Asaas avisa o sistema (webhook) e a mensalidade passa a constar como **paga** automaticamente.

Definido em 27–28/11/2026 (Etapa 8):
- As mensalidades são geradas sozinhas todo mês, com o valor e o dia de vencimento do cadastro. A primeira é a do primeiro vencimento a partir da entrada (ou da reativação) da aluna.
- **Multa única de 2%** por atraso, **sem juros** (o studio acha que juros afastariam os clientes).
- **Baixa manual** para o que é recebido no studio (dinheiro, Pix direto ou cartão na maquininha), sempre com **foto do comprovante**: print do Pix, recibo da maquininha, ou recibo assinado pelo responsável (sem recibo, foto do dinheiro). Ninguém altera nem apaga uma baixa; a **dona confere mensalmente** e só ela desfaz, com motivo.
- Campo **Responsável** na aluna: a maioria é criança, e a cobrança fala com a mãe ou o pai.
- Na Etapa 10, junto com o WhatsApp: recibo para o responsável a cada baixa manual.

Pontos a definir na etapa do WhatsApp:
- **Como enviar a mensagem.** As opções são o recurso de notificação por WhatsApp do próprio Asaas, se atender ao fluxo, ou a API oficial do WhatsApp Business. A API oficial exige um modelo de mensagem aprovado pela Meta e cobra por conversa. *(08/11/2026: ainda em pesquisa.)*
- **Pix junto do boleto.** *(08/11/2026: decidido que a cobrança leva Pix; o formato da mensagem ainda vai ser pesquisado.)* O Pix compensa na hora; o boleto leva de 1 a 3 dias úteis.

## Equipe e logs (definido em 21/10/2026)

- Dois perfis: **dona** e **recepção**. As duas veem e editam tudo, menos a Conferência das baixas e os Logs, que são só da dona.
- A dona tem uma aba de **logs** com o rastreio das atividades: quem, quando, onde (o registro afetado) e o que (antes e depois de cada campo alterado).
- Entram no log: entradas e saídas (inclusive senha errada), cadastros e edições, mensalidades e pagamentos (inclusive as mudanças feitas pelo sistema, como o aviso do Asaas).
- Ninguém apaga nem altera um registro de log, e os registros ficam **para sempre** (decidido em 20/12/2026, Etapa 10b: sem limpeza de 1 ano nem cópia por e-mail). Para a LGPD, os campos sensíveis (CPF, nascimento, telefones, e-mail, endereço, restrição médica) aparecem no log como "oculto". A aba tem filtros e baixa o resultado em CSV. **Risco aceito** (LGPD, decidido em 21/12/2026): sem prazo, um pedido de exclusão de uma família não tem como apagar só os registros daquela aluna; rever na Etapa 12 com a dona, junto com um procedimento manual para anonimizar os registros de uma aluna.

## Etapas

Cada etapa termina com um commit e uma versão (`CHANGELOG.md`): até a produção, a Etapa N é a versão `0.N.0`, e correções entre etapas são `0.N.1`, `0.N.2`… A produção (Etapa 12) é a `1.0.0`.

| # | Etapa | Situação |
|---|-------|----------|
| 1 | Criar o app Next.js em `web/` | feito |
| 2 | Protótipo enxuto (Painel, Alunas, Turmas, Mensalidades, Login) com dados de exemplo | feito |
| 3 | Supabase: criar o projeto e as tabelas, e trocar os dados de exemplo pelos do banco | feito |
| 4 | Cadastrar e editar alunas e turmas | feito |
| 5 | Login de verdade (Supabase Auth) com dois perfis: dona e recepção | feito |
| 6 | Logs de atividade (aba só da dona) | feito |
| 7 | Primeiro deploy na AWS (Amplify Hosting, região Ohio) | feito (v0.7.0) |
| 8 | Gerar as mensalidades de cada mês automaticamente, baixa manual com comprovante e conferência da dona | feito (v0.8.0); extra v0.8.1: Configurações da dona (troca de senha) e olho na senha |
| 9 | Asaas em ambiente de testes (sandbox): criar a cobrança e receber o aviso de pagamento | feito (v0.9.0), com a ficha cadastral completa da aluna |
| 10 | Envio pelo WhatsApp e rotina diária na AWS (EventBridge + Lambda), incluindo a limpeza dos logs | 10a feita (v0.10.0): cobrança às 9h e WhatsApp pelo Asaas. 10b feita (v0.10.2): mensalidades geradas pela rotina das 9h, logs para sempre com campos sensíveis ocultos, filtros e download dos logs, alarme de falha por e-mail e backup semanal no S3 (8 semanas, com as fotos). O recibo da baixa manual fica para quando houver WhatsApp Business |
| 11 | Refinamento com o cliente: avaliar juntos funções, telas e elementos (textos, botões, cores, informações de cada tela) e ajustar | |
| 12 | Virar a chave para produção com o cliente. Inclui o teste completo da restauração do backup num projeto Supabase novo (na 10b foi feito só o ensaio parcial, no próprio banco) e a limpeza dos dados de teste (lista abaixo) | |

## Limpeza dos dados de teste (Etapa 12)

Os registros de teste (inclusive logs antigos, de antes de 21/12/2026, que ainda guardam CPF, nascimento, telefone e restrição médica por extenso) estão em vários lugares, e o `truncate logs` sozinho não basta:

- Supabase: esvaziar as tabelas de teste e o balde `comprovantes` do Storage.
- S3: esvaziar o balde do backup inteiro (`semanal/` e `comprovantes/`), ou esperar 56 dias e esvaziar `comprovantes/`.
- Computador e CloudShell: apagar todo CSV de logs baixado, zip e pasta de cópia, e o que tiver ficado no CloudShell.
- Decidir com a dona (e o contador) o prazo de guarda das fotos dos comprovantes, aplicado nas duas pontas: Storage do Supabase e `comprovantes/` do S3 (decidido em 21/12/2026 deixar para a Etapa 12).
- Rever com a dona o risco aceito dos logs para sempre (ver "Equipe e logs").
- Ensaio da restauração com a cópia **real** do S3 (baixada pelo CloudShell): ficou pendente em 26/12/2026 porque o CloudShell estava bloqueado pela verificação da conta AWS nova. O backup real rodou em 25/12/2026 com as mesmas contagens do ensaio local (que voltou igual ao sistema). Fazer assim que o CloudShell liberar; no mesmo momento, tentar de novo o balde em São Paulo.
- Balde do backup: decidido em São Paulo, mas criado em Ohio (EUA) em 25/12/2026 porque São Paulo apareceu como indisponível para a conta. Ao passar a conta AWS para o plano pago, mudar para São Paulo; se não der, citar a guarda nos EUA no aviso de privacidade às famílias.
- Asaas: as contas de teste e o sandbox ficam de fora do sistema novo (ver "Trocar de conta do Asaas" no `web/README.md`).

