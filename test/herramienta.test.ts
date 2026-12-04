import assert from "node:assert/strict";
import { test } from "node:test";
import { ejecutar, esquemaEntrada, URL_CONSULTA_OFICIAL } from "../src/mcp/herramienta.js";
import { fetchFalso, fila, HOY, json } from "./ayudas.js";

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

test("sin resultados de tipo EBC aclara que la fuente casi no los incluye", async () => {
  const r = await ejecutar({ numero: "2099EBC-1234" }, { fetch: fetchFalso({}), hoy: HOY });
  assert.match(r.texto, /EBC/);
  assert.match(r.texto, /casi no incluye/);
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
