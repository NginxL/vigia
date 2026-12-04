#!/usr/bin/env node
// Instala los ganchos de git copiándolos a la carpeta de ganchos por defecto dentro de .git.
// No usa core.hooksPath hacia una carpeta versionada: una rama podría traer ganchos propios.
// Sin dependencias. Reinstalar cuando cambien tools/ganchos/ o tools/privacidad.mjs.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const MARCA = "vigia-gancho";
const GANCHOS = ["pre-commit", "pre-push"];

function git(...argumentos) {
  return execFileSync("git", argumentos, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}
function parar(mensaje) {
  console.error(`No se instalaron los ganchos: ${mensaje}`);
  process.exit(1);
}

let comun;
try {
  comun = resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"));
} catch {
  parar("esto no es un repositorio git.");
}
const destino = join(comun, "hooks");

let hooksPath = null;
try {
  hooksPath = git("config", "--local", "--get", "core.hooksPath");
} catch {
  /* sin valor local */
}
if (hooksPath !== null && hooksPath !== ".githooks") {
  parar(`core.hooksPath local vale "${hooksPath}", no .githooks. Revísalo y quítalo a mano si no lo necesitas (git config --local --unset core.hooksPath).`);
}

for (const nombre of GANCHOS) {
  const f = join(destino, nombre);
  if (existsSync(f) && !readFileSync(f, "utf8").includes(MARCA)) {
    parar(`ya existe un gancho ${nombre} que no es de Vigía en ${destino}. Muévelo o intégralo a mano.`);
  }
}

mkdirSync(destino, { recursive: true });
for (const nombre of GANCHOS) {
  const f = join(destino, nombre);
  copyFileSync(join(AQUI, "ganchos", nombre), f);
  chmodSync(f, 0o755);
}
copyFileSync(join(AQUI, "privacidad.mjs"), join(destino, "privacidad.mjs"));

// Solo después de copiar: quitar el valor antiguo para que git use la carpeta por defecto.
if (hooksPath === ".githooks") git("config", "--local", "--unset", "core.hooksPath");

let efectivo = null;
try {
  efectivo = git("config", "--get", "core.hooksPath");
} catch {
  /* ninguno */
}
console.log(`Ganchos instalados en ${destino}. Reinstálalos (npm run ganchos) cuando cambien tools/ganchos/ o tools/privacidad.mjs.`);
if (efectivo !== null) {
  console.error(`Aviso: core.hooksPath vale "${efectivo}" en otra configuración (global o de sistema); git no usará los ganchos instalados.`);
}
