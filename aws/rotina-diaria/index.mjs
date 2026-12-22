// Lambda "isadance-rotina-diaria" (AWS, Ohio). Ela só "aperta o botão":
// chama endereços protegidos do sistema e repete com o `proximo` até o sistema
// dizer que acabou. Nenhuma regra de cobrança mora aqui. Duas tarefas, pelo
// evento que o agendador manda:
// - {} ou {"tarefa":"rotina"}: agendamento isadance-cobranca-9h, todo dia às
//   9h de Brasília. Chama /api/rotina, que gera as mensalidades do mês (desde a
//   Etapa 10b) e as cobranças das mensalidades atrasadas.
// - {"tarefa":"backup"}: agendamento isadance-backup-semanal, domingo às 4h
//   (Etapa 10b). Chama /api/backup, que entrega os dados em partes, e grava
//   cada parte no balde do S3; as fotos dos comprovantes vão uma vez só.
// Variáveis da Lambda: ROTINA_URL e ROTINA_TOKEN (a mesma senha do sistema);
// BACKUP_URL (https://.../api/backup), BACKUP_TOKEN (a senha do backup, outra)
// e BACKUP_BALDE (nome do balde). A função precisa de permissão de gravar, ler
// e listar SÓ nesse balde (web/README.md, "Backup semanal").
// No log vão só os totais (nada de nomes, dados nem senhas). Este arquivo é
// colado no editor do console da Lambda (Node.js, sem pacotes: o SDK do S3 já
// vem no Node da Lambda). Testes: node --test "aws/rotina-diaria/*.test.mjs"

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

// Backup semanal: cada parte vira um arquivo semanal/<data>/<tabela>/<NNNN>.json
// (um por parte, para não juntar anos de log na memória). As fotos ficam em
// comprovantes/<caminho> e só são enviadas se ainda não estão lá (o sistema
// nunca troca nem apaga foto). O pronto.json, gravado por último, marca a cópia
// como completa: sem ele, a restauração recusa a pasta.
// `data` = AAAA-MM-DD (Brasília). `s3` = { gravar(chave, corpo, tipo), existe(chave) }.
export async function rodarBackup({ url, token, data, s3, buscar = fetch, maxChamadas = 2000 }) {
  if (!url) throw new Error("Falta a variável BACKUP_URL na Lambda.");
  if (!token) throw new Error("Falta a variável BACKUP_TOKEN na Lambda.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? "")) throw new Error("Backup sem data válida.");
  const inicio = new Date().toISOString();
  const contagens = {};
  const numeroDaParte = {};
  let partes = 0;
  let fotosNovas = 0;
  let pedido = {};
  while (pedido) {
    if (partes === maxChamadas) throw new Error(`Backup não terminou em ${maxChamadas} chamadas`);
    const resposta = await buscar(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(pedido),
      signal: AbortSignal.timeout(60_000),
    });
    partes++;
    if (!resposta.ok) throw new Error(`Backup respondeu ${resposta.status}`);
    const parte = await resposta.json();
    const tabela = parte.tabela;
    if (parte.linhas) {
      numeroDaParte[tabela] = (numeroDaParte[tabela] ?? 0) + 1;
      const chave = `semanal/${data}/${tabela}/${String(numeroDaParte[tabela]).padStart(4, "0")}.json`;
      await s3.gravar(chave, JSON.stringify(parte.linhas), "application/json");
      contagens[tabela] = (contagens[tabela] ?? 0) + parte.linhas.length;
    }
    for (const arquivo of parte.arquivos ?? []) {
      const chave = `comprovantes/${arquivo.caminho}`;
      contagens[tabela] = (contagens[tabela] ?? 0) + 1;
      if (await s3.existe(chave)) continue;
      const foto = await buscar(arquivo.url);
      if (!foto.ok) throw new Error(`Foto do comprovante não baixou (${foto.status})`);
      await s3.gravar(chave, new Uint8Array(await foto.arrayBuffer()), foto.headers.get("content-type") ?? "image/jpeg");
      fotosNovas++;
    }
    pedido = parte.proximo;
  }
  await s3.gravar(`semanal/${data}/pronto.json`, JSON.stringify({ data, inicio, contagens }), "application/json");
  return { partes, ...contagens, fotosNovas };
}

// O balde fica em São Paulo (sa-east-1), como o banco: a cópia com dados de
// saúde de menores não fica guardada fora do Brasil. A Lambda roda em Ohio e
// grava lá. BACKUP_REGIAO só se um dia o balde mudar de região.
export const regiaoDoBalde = (env) => env.BACKUP_REGIAO?.trim() || "sa-east-1";

// S3 de verdade (só na Lambda; os testes usam um falso). Sem a permissão de
// listar o balde, o S3 responde 403 (e não 404) para foto que não existe.
async function s3DoBalde(balde) {
  const { S3Client, PutObjectCommand, HeadObjectCommand } = await import("@aws-sdk/client-s3");
  const cliente = new S3Client({ region: regiaoDoBalde(process.env) });
  return {
    gravar: (chave, corpo, tipo) => cliente.send(new PutObjectCommand({ Bucket: balde, Key: chave, Body: corpo, ContentType: tipo })),
    existe: async (chave) => {
      try {
        await cliente.send(new HeadObjectCommand({ Bucket: balde, Key: chave }));
        return true;
      } catch (erro) {
        if (erro?.$metadata?.httpStatusCode === 404) return false;
        throw erro;
      }
    },
  };
}

// Dia de hoje em Brasília, AAAA-MM-DD (a Lambda roda em UTC).
const hojeEmBrasilia = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

export const handler = async (evento) => {
  const tarefa = evento?.tarefa ?? "rotina";
  if (tarefa === "rotina") {
    const totais = await rodarRotina({ url: process.env.ROTINA_URL, token: process.env.ROTINA_TOKEN });
    console.log("Rotina diária:", JSON.stringify(totais));
    return totais;
  }
  if (tarefa === "backup") {
    const balde = process.env.BACKUP_BALDE;
    if (!balde) throw new Error("Falta a variável BACKUP_BALDE na Lambda.");
    const totais = await rodarBackup({
      url: process.env.BACKUP_URL,
      token: process.env.BACKUP_TOKEN,
      data: hojeEmBrasilia(),
      s3: await s3DoBalde(balde),
    });
    console.log("Backup semanal:", JSON.stringify(totais));
    return totais;
  }
  throw new Error(`Tarefa desconhecida: ${String(tarefa).slice(0, 30)}`);
};
