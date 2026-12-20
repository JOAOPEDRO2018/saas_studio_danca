// CSV para o Excel brasileiro (Etapa 10b, download dos logs). Funções puras,
// testadas em csv.test.ts.
// - Separador ";" (o Excel em português usa a vírgula como decimal).
// - Quebra de linha "\r\n" e BOM do UTF-8 no começo do arquivo, para o Excel
//   abrir com os acentos certos ao dar dois cliques.

export const bomCsv = "﻿";

// Texto que começa com =, +, -, @, tab ou CR o Excel executa como fórmula
// (dá para esconder um link malicioso num nome digitado). O apóstrofo na
// frente faz o Excel mostrar o texto como texto.
const pareceFormula = /^[=+\-@\t\r]/;

// Uma célula: com aspas em volta quando tem ; aspas ou quebra de linha (aspas
// internas dobradas, como manda o formato CSV).
export function celulaCsv(valor: string): string {
  const seguro = pareceFormula.test(valor) ? `'${valor}` : valor;
  return /[;"\r\n]/.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro;
}

export function linhaCsv(celulas: string[]): string {
  return `${celulas.map(celulaCsv).join(";")}\r\n`;
}
