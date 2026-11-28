"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { validarBaixa } from "@/lib/baixa";
import type { EstadoFormulario } from "@/lib/formulario";
import { cancelarCobrancaAberta } from "@/lib/gerar-cobrancas";
import { valoresDo } from "@/lib/formulario";
import { hoje } from "@/lib/hoje";
import { supabaseAdmin, supabaseDaEquipe } from "@/lib/supabase";

const extensoes: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

// Registra a baixa manual: sobe a foto ao balde privado "comprovantes" e grava
// o pagamento. O banco confere tudo de novo (foto existente, data, quem
// registrou, uma baixa só por mensalidade), ver supabase/05-mensalidades.sql.
export async function registrarBaixa(
  mensalidadeId: string,
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  // Confere o login primeiro: uma Server Action pode ser chamada sem passar pela tela.
  const db = await supabaseDaEquipe();
  const enviada = formData.get("foto");
  const foto = enviada instanceof File && enviada.size > 0 ? enviada : null;
  const forma = String(formData.get("forma") ?? "");
  const pagoEm = String(formData.get("pagoEm") ?? "");
  const { erros, valor } = validarBaixa(
    { forma, valor: String(formData.get("valor") ?? ""), pagoEm, temFoto: !!foto, tamanhoFoto: foto?.size ?? 0 },
    await hoje(),
  );
  if (foto && !extensoes[foto.type]) erros.foto = "Envie a foto em JPEG, PNG ou WebP.";

  const valores = valoresDo(formData);
  delete valores.foto; // o arquivo não volta para a tela
  if (Object.keys(erros).length > 0 || !foto) return { erros, valores };

  const falha = (mensagem: string): EstadoFormulario => ({ erros: { geral: mensagem }, valores });

  // A foto leva o id do pagamento no nome: AAAA/MM/<id>.jpg (mês do pagamento).
  const id = crypto.randomUUID();
  const caminho = `${pagoEm.slice(0, 4)}/${pagoEm.slice(5, 7)}/${id}.${extensoes[foto.type]}`;
  const subida = await db.storage.from("comprovantes").upload(caminho, foto, { contentType: foto.type });
  if (subida.error) return falha(`Não foi possível enviar a foto: ${subida.error.message}`);

  // registrado_por o banco preenche com quem está logado.
  const gravada = await db
    .from("pagamentos")
    .insert({ id, mensalidade_id: mensalidadeId, forma, valor_recebido: valor, pago_em: pagoEm, comprovante: caminho });
  if (gravada.error) {
    // A foto já subiu e fica no balde sem pagamento (ninguém apaga foto);
    // é raro e não atrapalha nada. Ver web/README.md.
    if (gravada.error.code === "23505") return falha("Esta mensalidade já tem baixa.");
    return falha(`Não foi possível salvar: ${gravada.error.message}`);
  }

  // Paga no studio: a cobrança aberta no Asaas é cancelada, para ninguém pagar
  // duas vezes. Se o Asaas não responder, ela fica "cancelamento pendente" e é
  // tentada de novo depois. Nada disso desfaz a baixa, que já está gravada.
  try {
    await cancelarCobrancaAberta(supabaseAdmin(), mensalidadeId);
  } catch {
    console.error("Baixa gravada, mas a cobrança do Asaas não foi cancelada:", mensalidadeId);
  }

  revalidatePath("/", "layout");
  redirect("/mensalidades");
}
