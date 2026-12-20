import assert from "node:assert/strict";
import { test } from "node:test";
import { filtroParaUrl, lerFiltroLogs, limitesDoPeriodo, nomeArquivoLogs, padraoBusca } from "./logs-filtro.ts";

const vazio = { de: null, ate: null, quem: null, area: null, busca: null };

test("lê filtros válidos e ignora inválidos", () => {
  assert.deepEqual(lerFiltroLogs({ de: "2026-12-01", ate: "2026-13-40", quem: "Isa", area: "xyz", busca: "  Ana  " }),
    { de: "2026-12-01", ate: null, quem: "Isa", area: null, busca: "Ana" });
  assert.deepEqual(lerFiltroLogs({}), vazio);
});

test("data que não existe no calendário é ignorada", () => {
  assert.equal(lerFiltroLogs({ de: "2026-02-30" }).de, null);
  assert.equal(lerFiltroLogs({ de: "26-12-01" }).de, null);
});

test("parâmetro repetido na URL usa o primeiro; texto longo é cortado em 100", () => {
  assert.equal(lerFiltroLogs({ quem: ["Isa", "Outra"] }).quem, "Isa");
  assert.equal(lerFiltroLogs({ busca: "a".repeat(150) }).busca?.length, 100);
  assert.equal(lerFiltroLogs({ busca: "   " }).busca, null);
});

test("áreas conhecidas são aceitas", () => {
  assert.equal(lerFiltroLogs({ area: "acessos" }).area, "acessos");
  assert.equal(lerFiltroLogs({ area: "cobrancas" }).area, "cobrancas");
});

test("'Até' inclui o dia inteiro em Brasília", () => {
  assert.deepEqual(limitesDoPeriodo({ ...vazio, de: "2026-12-01", ate: "2026-12-31" }),
    { desde: "2026-12-01T00:00:00-03:00", antes: "2027-01-01T00:00:00-03:00" });
  assert.deepEqual(limitesDoPeriodo({ ...vazio, ate: "2028-02-28" }), { desde: null, antes: "2028-02-29T00:00:00-03:00" });
  assert.deepEqual(limitesDoPeriodo(vazio), { desde: null, antes: null });
});

test("busca trata % _ e \\ como texto", () => {
  assert.equal(padraoBusca("50%_a\\b"), "%50\\%\\_a\\\\b%");
});

test("filtro vira query string sem campos vazios", () => {
  assert.equal(filtroParaUrl({ ...vazio, de: "2026-12-01", area: "acessos", busca: "Ana Lu" }), "de=2026-12-01&area=acessos&busca=Ana+Lu");
  assert.equal(filtroParaUrl(vazio), "");
});

test("nome do arquivo segue o período", () => {
  assert.equal(nomeArquivoLogs({ ...vazio, de: "2026-12-01", ate: "2026-12-20" }), "isadance-logs-2026-12-01-a-2026-12-20.csv");
  assert.equal(nomeArquivoLogs({ ...vazio, de: "2026-12-01" }), "isadance-logs-2026-12-01-a-hoje.csv");
  assert.equal(nomeArquivoLogs({ ...vazio, ate: "2026-12-20" }), "isadance-logs-inicio-a-2026-12-20.csv");
  assert.equal(nomeArquivoLogs(vazio), "isadance-logs-tudo.csv");
});
