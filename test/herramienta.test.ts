import assert from "node:assert/strict";
import { test } from "node:test";
import { ejecutar, esquemaEntrada, URL_CONSULTA_OFICIAL } from "../src/mcp/herramienta.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchFalso, fila, HOY, json } from "./ayudas.js";
import { crearXlsx, filaEbc } from "./xlsx-ayudas.js";

test("el esquema es estricto y con largo máximo", () => {
  assert.equal(esquemaEntrada.safeParse({ numero: "2099DM-1234" }).success, true);
  assert.equal(esquemaEntrada.safeParse({ numero: "2099DM-1234", extra: 1 }).success, false);
  assert.equal(esquemaEntrada.safeParse({ numero: "x".repeat(41) }).success, false);
  assert.equal(esquemaEntrada.safeParse({ numero: 5 }).success, false);
});

test("sin resultados: dice que no se encontró en esa fuente y remite a la consulta oficial", async () => {
  const r = await ejecutar({ numero: "2099DM-1234" }, { fetch: fetchFalso({}), hoy: HOY });
  assert.equal(r.esError, false);
  assert.match(r.texto, /en esta fuente/);
  assert.match(r.texto, /no significa que el producto no tenga registro/);
  assert.ok(r.texto.includes(URL_CONSULTA_OFICIAL));
  assert.match(r.texto, /Fecha de corte de los datos: 2026-11-16/);
  assert.doesNotMatch(r.texto, /equipos biom/);
  assert.match(r.texto, /puede cambiar al renovarse/);
  assert.doesNotMatch(r.texto, /mismo registro/);
});

test("sin resultados de tipo EBC: dice que se buscó en las dos fuentes y que el Excel solo trae vigentes", async (t) => {
  const c = await mkdtemp(join(tmpdir(), "vigia-prueba-"));
  t.after(() => rm(c, { recursive: true, force: true }));
  const excel = () => new Response(new Uint8Array(crearXlsx({ filas: [filaEbc()] })), { headers: { "last-modified": "Fri, 21 Nov 2025 15:00:00 GMT" } });
  const r = await ejecutar({ numero: "2099EBC-9999" }, { fetch: fetchFalso({ excel }), hoy: HOY, carpetaCache: c });
  assert.equal(r.esError, false);
  assert.match(r.texto, /en estas fuentes/);
  assert.match(r.texto, /Excel oficial del INVIMA/);
  assert.match(r.texto, /solo trae registros vigentes y en trámite de renovación/);
  assert.match(r.texto, /no significa que esté vencido ni que no tenga registro/);
  assert.match(r.texto, /Fecha de publicación del archivo: 2025-11-21/);
  assert.match(r.texto, /expedición más reciente que contiene: 2024-03-10/);
  assert.doesNotMatch(r.texto, /casi no incluye/);
});

test("sin resultados de tipo EBC y con el Excel caído: dice que no se buscó allí", async (t) => {
  const c = await mkdtemp(join(tmpdir(), "vigia-prueba-"));
  t.after(() => rm(c, { recursive: true, force: true }));
  const r = await ejecutar({ numero: "2099EBC-9999" }, { fetch: fetchFalso({}), hoy: HOY, carpetaCache: c });
  assert.equal(r.esError, false);
  assert.match(r.texto, /en esta fuente \(datos abiertos/);
  assert.match(r.texto, /No se pudo consultar: Excel oficial del INVIMA/);
  assert.match(r.texto, /no se buscó allí/);
  assert.match(r.texto, /Fuente no consultada/);
  assert.ok(r.texto.includes(URL_CONSULTA_OFICIAL));
});

test("con resultado muestra fuente, fecha de corte y advertencias", async () => {
  const f = fetchFalso({ datos: () => json([fila({ fecha_vencimiento: "2020-05-01T00:00:00.000" })]) });
  const r = await ejecutar({ numero: "2099DM-1234" }, { fetch: f, hoy: HOY });
  assert.match(r.texto, /datos\.gov\.co/);
  assert.match(r.texto, /2026-11-16/);
  assert.match(r.texto, /EQUIPO DE EJEMPLO/);
  assert.match(r.texto, /ya pasó/);
});

test("entrada maliciosa o inválida da error sin trazas ni rutas", async () => {
  for (const entrada of [{}, { numero: "'; DROP TABLE x;--" }, { numero: "../../etc/passwd" }, null, "texto"]) {
    const r = await ejecutar(entrada, { fetch: fetchFalso({}) });
    assert.equal(r.esError, true);
    assert.doesNotMatch(r.texto, /\bat \w|\/Users\/|node_modules|\.ts:/);
  }
});

test("fuente caída: error controlado con enlace oficial", async () => {
  const f = fetchFalso({ datos: () => new Response("x", { status: 500 }) });
  const r = await ejecutar({ numero: "2099DM-1234" }, { fetch: f });
  assert.equal(r.esError, true);
  assert.ok(r.texto.includes(URL_CONSULTA_OFICIAL));
});

test("formato no reconocido remite a la consulta oficial y dice que los registros sin año no se soportan", async () => {
  const r = await ejecutar({ numero: "INVIMA V-004111" }, { fetch: fetchFalso({}) });
  assert.equal(r.esError, true);
  assert.ok(r.texto.includes(URL_CONSULTA_OFICIAL));
  assert.match(r.texto, /sin año/);
});
