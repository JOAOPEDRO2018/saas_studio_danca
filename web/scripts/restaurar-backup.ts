// Restaura (ou ensaia a restauração de) uma cópia do backup semanal (Etapa 10b).
// Rode dentro da pasta web. A cópia é baixada do S3 pelo CloudShell (ver
// web/README.md, "Backup semanal"): <pasta> é a pasta semanal/<AAAA-MM-DD> e as
// fotos ficam em <pasta>/../../comprovantes (ou --fotos <pasta das fotos>).
//
// ENSAIO (no banco atual, numa "pasta" separada; nada sai do banco):
//   node --env-file=.env.local scripts/restaurar-backup.ts <pasta> --esquema restauracao_teste --preparar-teste
//   node --env-file=.env.local scripts/restaurar-backup.ts <pasta> --esquema restauracao_teste --conferir
//   node --env-file=.env.local scripts/restaurar-backup.ts --esquema restauracao_teste --limpar
//   Usa SUPABASE_DB_URL (conexão "Session pooler" do banco atual) e, no
//   --conferir, SUPABASE_URL e SUPABASE_SECRET_KEY para comparar as fotos.
//
// RESTAURAÇÃO DE VERDADE (num projeto Supabase NOVO e vazio, com o 01 ao 09
// rodados, menos o 02 de dados de exemplo):
//   node --env-file=.env.local scripts/restaurar-backup.ts <pasta> --esquema public
//   Usa RESTAURAR_DB_URL, RESTAURAR_SUPABASE_URL e RESTAURAR_SECRET_KEY (do
//   projeto novo). Recusa se o projeto novo for o mesmo do sistema
//   (SUPABASE_URL) ou se ele já tiver alunas ou logs.
//
// Nos dois modos: SUPABASE_DB_CA (certificado do banco) é obrigatória, ou
// --sem-certificado em rede confiável. A carga confere as contagens de cada
// tabela com o pronto.json e desfaz tudo se não baterem.
//
// Nunca imprime endereços, senhas nem dados: só tabelas e contagens.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { diferencasDeContagem } from "../src/lib/backup.ts";

// Mesma ordem do src/lib/backup.ts (chaves estrangeiras), sem as fotos.
const tabelas = ["turmas", "alunas", "matriculas", "mensalidades", "equipe", "pagamentos", "clientes_asaas", "cobrancas", "logs"];
const esquemaDeTeste = "restauracao_teste";

function variavel(nome: string) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Falta ${nome} no arquivo web/.env.local.`);
  return valor;
}

function parar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

// ---------------------------------------------------------------- argumentos
const args = process.argv.slice(2);
const opcao = (nome: string) => args.includes(nome);
const valorDe = (nome: string) => {
  const i = args.indexOf(nome);
  return i >= 0 ? args[i + 1] : undefined;
};
const esquema = valorDe("--esquema");
if (esquema !== "public" && esquema !== esquemaDeTeste) parar(`Use --esquema public ou --esquema ${esquemaDeTeste}.`);
const limpar = opcao("--limpar");
const conferir = opcao("--conferir");
const prepararTeste = opcao("--preparar-teste");
const semCertificado = opcao("--sem-certificado");
if (esquema === "public" && (limpar || conferir || prepararTeste)) parar("--limpar, --conferir e --preparar-teste são só para o ensaio.");
const pasta = args[0] && !args[0].startsWith("--") ? resolve(args[0]) : null;
if (!limpar && !pasta) parar("Informe a pasta semanal/<AAAA-MM-DD> da cópia.");
const pastaFotos = resolve(valorDe("--fotos") ?? join(pasta ?? ".", "..", "..", "comprovantes"));

// ---------------------------------------------------------------- cópia
type Pronto = { data: string; inicio: string; contagens: Record<string, number> };

function lerPronto(): Pronto {
  const arquivo = join(pasta!, "pronto.json");
  if (!existsSync(arquivo)) parar("Cópia incompleta: falta o pronto.json (o backup não terminou). Use outra semana.");
  return JSON.parse(readFileSync(arquivo, "utf8")) as Pronto;
}

// As partes de uma tabela, na ordem (0001.json, 0002.json...).
function partesDe(tabela: string): string[] {
  const dir = join(pasta!, tabela);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n)).sort().map((n) => join(dir, n));
}

// Todas as fotos da pasta, com o caminho igual ao do balde "comprovantes".
function fotosDaPasta(): { caminho: string; arquivo: string }[] {
  if (!existsSync(pastaFotos)) return [];
  const lista: { caminho: string; arquivo: string }[] = [];
  const andar = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      const cheio = join(dir, nome);
      if (statSync(cheio).isDirectory()) andar(cheio);
      else lista.push({ caminho: relative(pastaFotos, cheio).split(sep).join("/"), arquivo: cheio });
    }
  };
  andar(pastaFotos);
  return lista;
}

// ---------------------------------------------------------------- banco
// O Supabase usa um certificado próprio. Com SUPABASE_DB_CA (caminho do
// certificado baixado no painel: Database > Settings > SSL Configuration) a
// conexão confere quem responde. Sem ele, o script recusa: a conexão entra como
// dono do banco, e numa rede de terceiros alguém no meio poderia se passar pelo
// Supabase. --sem-certificado aceita assim mesmo (só em rede confiável).
function conectar(url: string) {
  const ca = process.env.SUPABASE_DB_CA;
  if (!ca && !semCertificado) {
    parar("Falta SUPABASE_DB_CA (certificado do banco; ver web/README.md, \"Backup semanal\"). Em rede confiável, dá para seguir com --sem-certificado.");
  }
  if (!ca) console.log("aviso: --sem-certificado: o certificado do banco não é conferido.");
  const semSslmode = url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
  return new pg.Client({ connectionString: semSslmode, ssl: ca ? { ca: readFileSync(ca, "utf8") } : { rejectUnauthorized: false } });
}

const id = (nome: string) => `"${nome.replaceAll('"', '""')}"`;

async function prepararEsquema(db: pg.Client) {
  await db.query(`create schema ${id(esquemaDeTeste)}`);
  for (const t of tabelas) {
    await db.query(`create table ${id(esquemaDeTeste)}.${id(t)} (like public.${id(t)} including all)`);
  }
  // Chaves estrangeiras entre as tabelas copiadas (o LIKE não copia), para o
  // ensaio provar que a ordem de carga respeita as ligações. As que apontam
  // para fora (equipe → logins do Auth) ficam de fora.
  const { rows } = await db.query<{ tabela: string; nome: string; definicao: string }>(
    `select c.conrelid::regclass::text as tabela, c.conname as nome, pg_get_constraintdef(c.oid) as definicao
     from pg_constraint c
     where c.contype = 'f'
       and c.conrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname = any($1))
       and c.confrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname = any($1))`,
    [tabelas],
  );
  await db.query(`set search_path = ${id(esquemaDeTeste)}`);
  for (const fk of rows) {
    const tabela = fk.tabela.replace(/^public\./, "").replaceAll('"', "");
    await db.query(`alter table ${id(tabela)} add constraint ${id(fk.nome)} ${fk.definicao}`);
  }
  await db.query("set search_path = public");
  console.log(`esquema ${esquemaDeTeste} criado: ${tabelas.length} tabelas, ${rows.length} chaves estrangeiras`);
}

// INSERT ... SELECT * FROM jsonb_populate_recordset(...): o próprio Postgres
// converte cada campo do JSON para o tipo da coluna (data, número, jsonb...).
// Tabela sendo carregada, para a mensagem de erro dizer onde parou.
let tabelaAtual: string | null = null;

async function carregar(db: pg.Client, pronto: Pronto) {
  await db.query("begin");
  if (esquema === "public") {
    // Sem os gatilhos: senão a trava do log reescreveria as datas como "agora"
    // e o próprio log registraria cada linha restaurada como "criou".
    await db.query("set local session_replication_role = replica");
  }
  const lidas: Record<string, number> = {};
  for (const t of tabelas) {
    tabelaAtual = t;
    let total = 0;
    for (const arquivo of partesDe(t)) {
      const r = await db.query(
        `insert into ${id(esquema!)}.${id(t)} overriding system value
         select * from jsonb_populate_recordset(null::${id(esquema!)}.${id(t)}, $1::jsonb)`,
        [readFileSync(arquivo, "utf8")],
      );
      total += r.rowCount ?? 0;
    }
    console.log(`${t.padEnd(15)} ${String(total).padStart(6)} linhas`);
    lidas[t] = total;
  }
  tabelaAtual = null;
  // A cópia tem de bater com o pronto.json: parte faltando (download pela
  // metade) ou sobrando (rodada repetida no mesmo dia) desfaz tudo.
  const erradas = diferencasDeContagem(lidas, pronto.contagens, tabelas);
  if (erradas.length > 0) {
    throw new Error(`a cópia não bate com o pronto.json em: ${erradas.join(", ")}. Nada foi gravado; baixe a cópia de novo ou use outra semana.`);
  }
  // O próximo log continua depois do último id restaurado.
  await db.query(
    `select setval(pg_get_serial_sequence('${id(esquema!)}.logs', 'id'), coalesce((select max(id) from ${id(esquema!)}.logs), 1))`,
  );
  await db.query("commit");
}

async function enviarFotos(url: string, chave: string) {
  const destino = createClient(url, chave, { auth: { persistSession: false } });
  let enviadas = 0;
  for (const { caminho, arquivo } of fotosDaPasta()) {
    const { error } = await destino.storage.from("comprovantes").upload(caminho, readFileSync(arquivo), { contentType: "image/jpeg" });
    if (error) parar(`Foto não enviada (${enviadas} enviadas até aqui).`);
    enviadas++;
  }
  console.log(`fotos enviadas: ${enviadas}`);
}

async function compararComSistema(db: pg.Client, pronto: Pronto) {
  let falhas = 0;
  for (const t of tabelas) {
    const soNoBackup = await db.query(
      `select count(*)::int as n from (select * from ${id(esquemaDeTeste)}.${id(t)} except all select * from public.${id(t)}) x`,
    );
    // Logs criados depois do início do backup estão só no sistema, de propósito.
    const filtroLogs = t === "logs" ? "where criado_em <= $1" : "";
    const soNoSistema = await db.query(
      `select count(*)::int as n from (select * from public.${id(t)} ${filtroLogs} except all select * from ${id(esquemaDeTeste)}.${id(t)}) x`,
      t === "logs" ? [pronto.inicio] : [],
    );
    const certo = soNoBackup.rows[0].n === 0 && soNoSistema.rows[0].n === 0;
    if (!certo) falhas++;
    console.log(`${certo ? "ok     " : "FALHOU "} ${t.padEnd(15)} diferentes: ${soNoBackup.rows[0].n} só na cópia, ${soNoSistema.rows[0].n} só no sistema`);
  }
  // Fotos: cada arquivo da cópia tem que ser igual, byte a byte, ao do balde.
  const sistema = createClient(variavel("SUPABASE_URL"), variavel("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
  const resumo = (dados: Uint8Array) => createHash("sha256").update(dados).digest("hex");
  let iguais = 0;
  const fotos = fotosDaPasta();
  for (const { caminho, arquivo } of fotos) {
    const { data, error } = await sistema.storage.from("comprovantes").download(caminho);
    if (!error && resumo(new Uint8Array(await data.arrayBuffer())) === resumo(readFileSync(arquivo))) iguais++;
  }
  const fotosCertas = fotos.length > 0 && iguais === fotos.length && fotos.length === (pronto.contagens.comprovantes ?? 0);
  if (!fotosCertas) falhas++;
  console.log(`${fotosCertas ? "ok     " : "FALHOU "} fotos           ${iguais} de ${fotos.length} iguais (a cópia diz ${pronto.contagens.comprovantes ?? 0})`);
  console.log(falhas === 0 ? "\nTudo certo: a cópia volta igual ao sistema." : `\n${falhas} item(ns) com diferença.`);
  process.exitCode = falhas === 0 ? 0 : 1;
}

// ---------------------------------------------------------------- execução
const db = conectar(esquema === "public" ? variavel("RESTAURAR_DB_URL") : variavel("SUPABASE_DB_URL"));
await db.connect();
try {
  if (limpar) {
    await db.query(`drop schema if exists ${id(esquemaDeTeste)} cascade`);
    console.log(`esquema ${esquemaDeTeste} apagado`);
  } else if (conferir) {
    await compararComSistema(db, lerPronto());
  } else {
    const pronto = lerPronto();
    console.log(`cópia de ${pronto.data}`);
    if (esquema === "public") {
      const urlNovo = variavel("RESTAURAR_SUPABASE_URL");
      if (urlNovo.replace(/\/$/, "") === (process.env.SUPABASE_URL ?? "").replace(/\/$/, "")) {
        parar("O projeto de destino é o mesmo do sistema. A restauração é só para um projeto novo e vazio.");
      }
      const { rows } = await db.query("select (select count(*) from public.alunas) + (select count(*) from public.logs) as n");
      if (Number(rows[0].n) > 0) parar("O banco de destino já tem alunas ou logs. A restauração é só para um banco vazio.");
      await carregar(db, pronto);
      await enviarFotos(urlNovo, variavel("RESTAURAR_SECRET_KEY"));
    } else {
      if (prepararTeste) await prepararEsquema(db);
      await carregar(db, pronto);
    }
    console.log("carga terminada");
  }
} catch (erro) {
  await db.query("rollback").catch(() => {});
  const e = erro as { message?: string; code?: string };
  // Erro do banco: só o código e a tabela. A mensagem do Postgres pode trazer
  // o valor que falhou (uma data de nascimento, um CPF), e ela não vai para a tela.
  if (e.code) console.error(`Falhou no banco (código ${e.code})${tabelaAtual ? ` ao carregar ${tabelaAtual}` : ""}. Nada foi gravado.`);
  else console.error(`Falhou: ${e.message ?? "erro inesperado"}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
