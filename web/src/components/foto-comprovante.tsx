"use client";

import { useEffect, useState } from "react";

// Campo da foto do comprovante. Ao escolher a foto (ou tirar na hora, no
// celular), ela é reduzida aqui mesmo no aparelho: JPEG com no máximo 1600 px
// no lado maior. Uma foto de celular de 4 a 12 MB vira uns 200 a 300 KB, cabe
// no limite do balde (2 MB) e sobe rápido. Isso também converte o HEIC do
// iPhone, que nem todo navegador mostra, em JPEG.
const ladoMaximo = 1600;

async function reduzirFoto(arquivo: File): Promise<Blob> {
  const imagem = await createImageBitmap(arquivo); // já respeita a rotação da foto
  const escala = Math.min(1, ladoMaximo / Math.max(imagem.width, imagem.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(imagem.width * escala);
  canvas.height = Math.round(imagem.height * escala);
  canvas.getContext("2d")!.drawImage(imagem, 0, 0, canvas.width, canvas.height);
  imagem.close();
  return new Promise((pronto, falhou) =>
    canvas.toBlob((blob) => (blob ? pronto(blob) : falhou(new Error("toBlob"))), "image/jpeg", 0.8),
  );
}

function tamanhoLegivel(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function FotoComprovante({ erro, dica }: { erro?: string; dica: string }) {
  const [previa, setPrevia] = useState<{ url: string; tamanho: number } | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [reduzindo, setReduzindo] = useState(false);

  // Libera a memória da prévia anterior.
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa.url); }, [previa]);

  async function aoEscolher(evento: React.ChangeEvent<HTMLInputElement>) {
    const input = evento.currentTarget;
    const arquivo = input.files?.[0];
    setFalha(null);
    setPrevia(null);
    if (!arquivo) return;
    setReduzindo(true);
    try {
      const reduzida = await reduzirFoto(arquivo);
      // Troca o arquivo do campo pelo reduzido: é ele que o formulário envia.
      const lista = new DataTransfer();
      lista.items.add(new File([reduzida], "comprovante.jpg", { type: "image/jpeg" }));
      input.files = lista.files;
      setPrevia({ url: URL.createObjectURL(reduzida), tamanho: reduzida.size });
    } catch {
      input.value = "";
      setFalha("Não foi possível ler esta foto. Tire outra ou envie um print.");
    } finally {
      setReduzindo(false);
    }
  }

  const mensagem = falha ?? erro;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="foto" className="text-sm font-semibold">Foto do comprovante</label>
      <p className="text-sm text-texto-medio">{dica}</p>
      <input id="foto" name="foto" type="file" accept="image/*" onChange={aoEscolher}
        aria-invalid={!!mensagem} data-reduzindo={reduzindo || undefined}
        className="text-sm file:mr-3 file:h-10 file:rounded-lg file:border-0 file:bg-marca-clara file:px-4 file:font-semibold file:text-marca" />
      {reduzindo && <p className="text-sm text-texto-fraco">Preparando a foto…</p>}
      {previa && (
        <figure className="mt-2 flex items-end gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- prévia local (blob:), não passa pelo otimizador */}
          <img src={previa.url} alt="Prévia do comprovante" className="max-h-48 rounded-lg border border-borda" />
          <figcaption className="text-xs text-texto-fraco">{tamanhoLegivel(previa.tamanho)}</figcaption>
        </figure>
      )}
      {mensagem && <p id="foto-erro" className="text-sm text-rose-700">{mensagem}</p>}
    </div>
  );
}
