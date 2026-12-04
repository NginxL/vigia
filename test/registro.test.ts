import assert from "node:assert/strict";
import { test } from "node:test";
import { analizarRegistro } from "../src/core/index.js";

const casos: Array<[string, unknown]> = [
  ["INVIMA 2018RD-0004850", { anio: 2018, tipo: "RD", consecutivo: "4850", renovacion: null }],
  ["2016DM-0015256", { anio: 2016, tipo: "DM", consecutivo: "15256", renovacion: null }],
  ["INVIMA2005V-001272 R1", { anio: 2005, tipo: "V", consecutivo: "1272", renovacion: 1 }],
  ["INVIMA2009DM-3622 -R1", { anio: 2009, tipo: "DM", consecutivo: "3622", renovacion: 1 }],
  ["INVIMA 2017DM- 002468-R2", { anio: 2017, tipo: "DM", consecutivo: "2468", renovacion: 2 }],
  ["  invima 2019ebc-0020491  ", { anio: 2019, tipo: "EBC", consecutivo: "20491", renovacion: null }],
  ["RIV2019-0000062", { anio: 2019, tipo: "RIV", consecutivo: "62", renovacion: null }],
  ["2019EBC-0003132-R1", { anio: 2019, tipo: "EBC", consecutivo: "3132", renovacion: 1 }],
  ["2021RD-0002020--R1", { anio: 2021, tipo: "RD", consecutivo: "2020", renovacion: 1 }],
  ["INVIMA2020DM4143-R2", { anio: 2020, tipo: "DM", consecutivo: "4143", renovacion: 2 }],
  ["INVIMA 2025DM-0013852*R1", { anio: 2025, tipo: "DM", consecutivo: "13852", renovacion: 1 }],
  ["INVIMA 2026RD-0007020*R1", { anio: 2026, tipo: "RD", consecutivo: "7020", renovacion: 1 }],
  ["INVIMA 2006DM0000140 R1", { anio: 2006, tipo: "DM", consecutivo: "140", renovacion: 1 }],
  ["2018DM\u20130017682", { anio: 2018, tipo: "DM", consecutivo: "17682", renovacion: null }],
  ["2018DM\u2014-17682\u2212R3", { anio: 2018, tipo: "DM", consecutivo: "17682", renovacion: 3 }],
];

for (const [entrada, esperado] of casos) {
  test(`analiza ${entrada}`, () => assert.deepEqual(analizarRegistro(entrada), esperado));
}

test("la misma pieza con distinto formato da las mismas partes", () => {
  assert.deepEqual(analizarRegistro("INVIMA 2018RD-0004850"), analizarRegistro("2018rd-4850"));
});

test("rechaza lo que no es un registro", () => {
  for (const malo of ["", "hola", "INVIMA V-004111", "2018RD", "INVIMA", "2018RD-", "2018RD-abc", "x".repeat(100), "2018RD-1' OR '1'='1", "2018RD-1\n2"]) {
    assert.equal(analizarRegistro(malo), null, malo);
  }
});
