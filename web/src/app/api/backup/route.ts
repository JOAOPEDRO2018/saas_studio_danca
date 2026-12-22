import { tokenConfere } from "@/lib/aviso-asaas";
import { casarLinksDasFotos, lerPedidoBackup, proximoPedido, tabelasDoBackup, tamanhoParteBackup, type PedidoBackup } from "@/lib/backup";
import { supabaseAdmin } from "@/lib/supabase";

// Backup semanal (Etapa 10b): todo domingo às 4h (Brasília) o agendador da AWS
// chama a Lambda isadance-rotina-diaria com {"tarefa":"backup"}, que chama
// este endereço e grava cada parte num balde privado do S3.
// - Só vale com a senha do backup: Authorization: Bearer <BACKUP_TOKEN>
//   (diferente da senha da rotina). Sem ela, 401.
// - SÓ LÊ. Usa a chave secreta do servidor, mas nenhum caminho daqui grava.
// - Trabalha em partes (limite de tamanho e de tempo da Amplify): responde
//   `proximo`, e a Lambda chama de novo com ele até vir null.
// - As fotos vão como links assinados de 5 minutos (a Lambda baixa e guarda).
// - Erros sem dados pessoais: no log só o nome da tabela.
// O proxy.ts não passa por aqui (não há login): ver o matcher dele.

type Parte = {
  tabela: string;
  linhas?: unknown[];
  arquivos?: { caminho: string; url: string }[];
  proximo: PedidoBackup | null;
};

const validadeDoLinkSegundos = 300;

async function lerParte(pedido: PedidoBackup): Promise<Parte> {
  const admin = supabaseAdmin();
  const info = tabelasDoBackup.find((t) => t.nome === pedido.tabela)!;

  if (info.nome === "comprovantes") {
    let consulta = admin.from("pagamentos").select("id, comprovante").not("comprovante", "is", null);
    if (pedido.aPartirDe) consulta = consulta.gt("id", pedido.aPartirDe);
    const { data, error } = await consulta.order("id").limit(tamanhoParteBackup);
    if (error) throw new Error("leitura");
    const caminhos = data.map((p) => String(p.comprovante));
    let arquivos: { caminho: string; url: string }[] = [];
    if (caminhos.length > 0) {
      const links = await admin.storage.from("comprovantes").createSignedUrls(caminhos, validadeDoLinkSegundos);
      // Foto que não existe no balde é falha do backup (o alarme avisa), e não
      // um buraco silencioso na cópia.
      const casados = links.error ? null : casarLinksDasFotos(caminhos, links.data);
      if (!casados) throw new Error("fotos");
      arquivos = casados;
    }
    const ultima = data.length > 0 ? String(data[data.length - 1].id) : null;
    return { tabela: info.nome, arquivos, proximo: proximoPedido(info.nome, ultima, data.length === tamanhoParteBackup) };
  }

  if (!info.chave) {
    // Tabela pequena, inteira numa parte só (lida de 1000 em 1000).
    const linhas: unknown[] = [];
    for (let inicio = 0; ; inicio += tamanhoParteBackup) {
      let consulta = admin.from(info.nome).select("*");
      for (const coluna of info.ordem) consulta = consulta.order(coluna);
      const { data, error } = await consulta.range(inicio, inicio + tamanhoParteBackup - 1);
      if (error) throw new Error("leitura");
      linhas.push(...data);
      if (data.length < tamanhoParteBackup) break;
    }
    return { tabela: info.nome, linhas, proximo: proximoPedido(info.nome, null, false) };
  }

  let consulta = admin.from(info.nome).select("*");
  if (pedido.aPartirDe) consulta = consulta.gt(info.chave, pedido.aPartirDe);
  const { data, error } = await consulta.order(info.chave).limit(tamanhoParteBackup);
  if (error) throw new Error("leitura");
  const ultima = data.length > 0 ? String((data[data.length - 1] as Record<string, unknown>)[info.chave]) : null;
  return { tabela: info.nome, linhas: data, proximo: proximoPedido(info.nome, ultima, data.length === tamanhoParteBackup) };
}

export async function POST(request: Request): Promise<Response> {
  const autorizacao = request.headers.get("authorization");
  const senha = autorizacao?.startsWith("Bearer ") ? autorizacao.slice(7) : null;
  if (!tokenConfere(senha, process.env.BACKUP_TOKEN ?? "")) {
    return new Response(null, { status: 401 });
  }

  let corpo: unknown;
  try {
    const texto = await request.text();
    corpo = texto.trim() ? JSON.parse(texto) : undefined;
  } catch {
    return new Response(null, { status: 400 });
  }
  const pedido = lerPedidoBackup(corpo);
  if (!pedido) return new Response(null, { status: 400 });

  try {
    return Response.json(await lerParte(pedido), { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("Backup falhou na tabela", pedido.tabela);
    return new Response(null, { status: 500 });
  }
}
