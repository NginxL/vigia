import assert from "node:assert/strict";
import { test } from "node:test";
import { escaparSoql } from "../src/core/index.js";

test("duplica comillas simples", () => assert.equal(escaparSoql("a'b"), "a''b"));
test("trata comodines y barras", () => assert.equal(escaparSoql("100%_\\"), "100\\%\\_\\\\"));
test("deja intacto lo normal", () => assert.equal(escaparSoql("2018RD"), "2018RD"));
test("rechaza caracteres de control", () => {
  assert.throws(() => escaparSoql("a\nb"));
  assert.throws(() => escaparSoql("a\u0000b"));
});
