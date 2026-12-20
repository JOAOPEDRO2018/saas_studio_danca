// Lambda "isadance-rotina-diaria" (AWS, Ohio). O agendador do EventBridge
// (isadance-cobranca-9h) a chama todo dia às 9h de Brasília. Ela só "aperta o
// botão": chama o endereço /api/rotina do sistema, que gera as mensalidades do
// mês (desde a Etapa 10b) e as cobranças das mensalidades atrasadas, e repete
// com o `proximo` até o sistema dizer que acabou. Nenhuma regra de cobrança
// mora aqui.
// Variáveis da Lambda: ROTINA_URL (https://.../api/rotina) e ROTINA_TOKEN (a
// mesma senha do sistema). No log vão só os totais (nada de nomes nem senha).
// Este arquivo é colado no editor do console da Lambda (Node.js, sem pacotes).
// Testes: node --test "aws/rotina-diaria/*.test.mjs"

export async function rodarRotina({ url, token, buscar = fetch, maxChamadas = 12 }) {
  if (!url) throw new Error("Falta a variável ROTINA_URL na Lambda.");
  if (!token) throw new Error("Falta a variável ROTINA_TOKEN na Lambda.");
  const totais = { chamadas: 0, mensalidadesCriadas: 0, geradas: 0, semDados: 0, falhas: 0, foraDoTeste: 0 };
  let proximo = null;
  do {
    if (totais.chamadas === maxChamadas) throw new Error(`Rotina não terminou em ${maxChamadas} chamadas`);
    const resposta = await buscar(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(proximo ? { aPartirDe: proximo } : {}),
      signal: AbortSignal.timeout(60_000),
    });
    totais.chamadas++;
    if (!resposta.ok) throw new Error(`Rotina respondeu ${resposta.status}`);
    const parte = await resposta.json();
    totais.mensalidadesCriadas += parte.mensalidadesCriadas ?? 0;
    totais.geradas += parte.geradas;
    totais.semDados += parte.semDados;
    totais.falhas += parte.falhas;
    totais.foraDoTeste += parte.foraDoTeste;
    proximo = parte.proximo;
  } while (proximo);
  return totais;
}

export const handler = async () => {
  const totais = await rodarRotina({ url: process.env.ROTINA_URL, token: process.env.ROTINA_TOKEN });
  console.log("Rotina diária:", JSON.stringify(totais));
  return totais;
};
