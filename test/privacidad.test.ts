import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(RAIZ, "tools", "privacidad.mjs");
const INSTALADOR = join(RAIZ, "tools", "instalar-ganchos.mjs");
const temporales: string[] = [];
after(() => temporales.forEach((d) => rmSync(d, { recursive: true, force: true })));

// Los ejemplos se arman por partes para que este archivo no dispare la barrera.
const CLAVE_AWS = "AK" + "IA" + "ABCDEFGHIJKLMNOP";
const TOKEN_GH = "gh" + "p_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
const TERMINO = "zorro" + "limon";
const CORREO_REAL = "persona" + "@" + "empresa-real.io";
const RUTA_LOCAL = "/" + "Users" + "/" + "alguien" + "/proyecto";
const CLAVE_PEM = "-----BEGIN " + "RSA PRIVATE KEY-----";

function git(dir: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
}

function instalar(dir: string) {
  return spawnSync("node", [INSTALADOR], { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
}

function repo(opciones: { terminos?: boolean | string; correo?: string; nombre?: string } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "vigia-prueba-"));
  temporales.push(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", opciones.nombre ?? "Prueba");
  git(dir, "config", "user.email", opciones.correo ?? "1+prueba@users.noreply.github.com");
  git(dir, "config", "commit.gpgsign", "false");
  writeFileSync(join(dir, ".gitignore"), ".env\n.env.*\nprivado/\n");
  if (opciones.terminos) {
    mkdirSync(join(dir, "privado"));
    writeFileSync(join(dir, "privado", "terminos.txt"), typeof opciones.terminos === "string" ? `${opciones.terminos}\n` : `# comentario\n\n${TERMINO}\n`);
  }
  return dir;
}

function escribir(dir: string, ruta: string, contenido: string) {
  mkdirSync(dirname(join(dir, ruta)), { recursive: true });
  writeFileSync(join(dir, ruta), contenido);
}

function correr(dir: string, ...args: string[]) {
  return correrConEntrada(dir, "", ...args);
}

function correrConEntrada(dir: string, entrada: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: "utf8", input: entrada });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

function confirmar(dir: string, mensaje = "cambio de prueba") {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", mensaje);
}

test("repo limpio: pasa y no dice que revisó nada que no revisó", () => {
  const dir = repo();
  escribir(dir, "a.txt", "hola mundo\ncontacto: nombre@example.com\nver /home/runner/work\n");
  const r = correr(dir);
  assert.equal(r.codigo, 0);
  assert.match(r.salida, /sin problemas en 2 archivo/);
});

test("detecta secretos, rutas locales y correos, y no imprime el valor", () => {
  const dir = repo();
  escribir(dir, "c.txt", `a\nclave=${CLAVE_AWS}\n`);
  escribir(dir, "d.txt", `${TOKEN_GH}\n`);
  escribir(dir, "e.txt", `ruta ${RUTA_LOCAL}\n`);
  escribir(dir, "f.txt", `escríbeme a ${CORREO_REAL}\n`);
  escribir(dir, "g.pem.txt", `${CLAVE_PEM}\n`);
  escribir(dir, "h.txt", 'const pass' + 'word = "' + "abc123def456ghi789" + '";\n');
  const r = correr(dir);
  assert.equal(r.codigo, 1);
  for (const esperado of ["c.txt:2: secreto", "d.txt:1: secreto", "e.txt:1: ruta local", "f.txt:1: correo", "g.pem.txt:1: secreto", "h.txt:1: secreto"]) {
    assert.ok(r.salida.includes(esperado), esperado);
  }
  for (const valor of [CLAVE_AWS, TOKEN_GH, RUTA_LOCAL, CORREO_REAL, "abc123def456ghi789"]) {
    assert.ok(!r.salida.includes(valor), "no debe imprimir valores");
  }
});

test("no marca falsos positivos comunes", () => {
  const dir = repo();
  escribir(
    dir,
    "ok.md",
    [
      "password = process.env.CLAVE",
      'token: "<tu-token>"',
      "git clone https://user:pass@example.com/x.git",
      "const token = z.string();",
      "Co-Authored-By: Claude <noreply@anthropic.com>",
      "1234+usuario@users.noreply.github.com",
      "ruta /home/runner/work y C:" + "\\Users\\" + "Public",
    ].join("\n") + "\n",
  );
  const r = correr(dir);
  // Una ruta de Windows con usuario sí se marca, a propósito.
  assert.equal(r.codigo, 1);
  assert.deepEqual(r.salida.split("\n").filter((l) => l.startsWith("ok.md")), ["ok.md:7: ruta local con usuario"]);
});

test("rutas prohibidas, también si se agregaron forzadas", () => {
  const dir = repo();
  escribir(dir, ".env", "A=1\n");
  escribir(dir, "privado/notas.txt", "nada\n");
  escribir(dir, "datos.csv", "a,b\n");
  git(dir, "add", "-f", ".env", "privado/notas.txt", "datos.csv");
  const preparado = correr(dir, "--preparado");
  assert.equal(preparado.codigo, 1);
  for (const r of [".env", "privado/notas.txt", "datos.csv"]) assert.ok(preparado.salida.includes(`${r}: ruta prohibida`), r);
  confirmar(dir);
  assert.equal(correr(dir).codigo, 1);
  assert.equal(correr(dir, "--historial").codigo, 1);
});

test("archivo de más de 1 MB", () => {
  const dir = repo();
  escribir(dir, "grande.txt", "a".repeat(1024 * 1024 + 1));
  const r = correr(dir);
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /grande\.txt: archivo de más de 1 MB/);
});

test("términos privados: sin distinguir mayúsculas, con límite de palabra y no dentro de hashes", () => {
  const dir = repo({ terminos: true });
  escribir(dir, "a.txt", `hola ${TERMINO.toUpperCase()} adiós\n`);
  escribir(dir, "b.txt", `x${TERMINO}y y ${TERMINO}s\n`);
  escribir(dir, "c.txt", `sha512-${"Ab1".repeat(10)}/${TERMINO}/${"Zy9".repeat(10)}==\n`);
  const r = correr(dir);
  assert.equal(r.codigo, 1);
  assert.ok(r.salida.includes("a.txt:1: término privado"));
  assert.ok(!r.salida.includes("b.txt"));
  assert.ok(!r.salida.includes("c.txt"));
  assert.ok(!r.salida.toLowerCase().includes(TERMINO));
});

test("sin privado/terminos.txt avisa en una línea", () => {
  const dir = repo();
  escribir(dir, "a.txt", "x\n");
  const r = correr(dir);
  assert.equal(r.codigo, 0);
  assert.equal(r.salida.split("\n").filter((l) => l.includes("terminos.txt")).length, 1);
});

test("package-lock.json se excluye de términos y correos, no de secretos", () => {
  const dir = repo({ terminos: true });
  escribir(dir, "package-lock.json", `{"a": "${TERMINO} ${CORREO_REAL}"}\n`);
  assert.equal(correr(dir).codigo, 0);
  escribir(dir, "package-lock.json", `{"a": "${CLAVE_AWS}"}\n`);
  assert.equal(correr(dir).codigo, 1);
});

test("--preparado revisa el contenido del índice, no el del disco", () => {
  const dir = repo();
  escribir(dir, "a.txt", `${CLAVE_AWS}\n`);
  git(dir, "add", "a.txt");
  escribir(dir, "a.txt", "limpio\n");
  assert.equal(correr(dir).codigo, 0);
  const r = correr(dir, "--preparado");
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /a\.txt:1: secreto/);
});

test("--historial encuentra un secreto que se agregó y luego se borró", () => {
  const dir = repo();
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir, "primero");
  escribir(dir, "a.txt", `${CLAVE_AWS}\n`);
  confirmar(dir, "agrega");
  escribir(dir, "a.txt", "limpio\n");
  confirmar(dir, "borra");
  assert.equal(correr(dir).codigo, 0);
  const r = correr(dir, "--historial");
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /historial:a\.txt@[0-9a-f]{7}:1: secreto/);
  assert.ok(!r.salida.includes(CLAVE_AWS));
});

test("--historial revisa mensajes de commit", () => {
  const dir = repo();
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir, `arregla ${RUTA_LOCAL}`);
  const r = correr(dir, "--historial");
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /commit [0-9a-f]{7}:1: ruta local/);
});

test("--historial revisa correos de autor; --sin-autores los omite", () => {
  const dir = repo({ correo: CORREO_REAL });
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir);
  const r = correr(dir, "--historial");
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /correo de autor/);
  assert.ok(!r.salida.includes(CORREO_REAL));
  const s = correr(dir, "--historial", "--sin-autores");
  assert.equal(s.codigo, 0);
  assert.match(s.salida, /--sin-autores/);
});

test("--historial limpio con autor noreply pasa", () => {
  const dir = repo();
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir);
  assert.equal(correr(dir, "--historial").codigo, 0);
});

test("gancho pre-commit: bloquea correo no noreply y contenido con secretos", () => {
  const malo = repo({ correo: CORREO_REAL });
  instalar(malo);
  escribir(malo, "a.txt", "uno\n");
  git(malo, "add", "-A");
  assert.throws(() => git(malo, "commit", "-q", "-m", "x"));

  const dir = repo();
  instalar(dir);
  escribir(dir, "a.txt", `${CLAVE_AWS}\n`);
  git(dir, "add", "a.txt");
  assert.throws(() => git(dir, "commit", "-q", "-m", "x"));
  escribir(dir, "a.txt", "limpio\n");
  git(dir, "add", "a.txt");
  git(dir, "commit", "-q", "-m", "ok");
});

test("término privado en el nombre o la ruta del archivo; se reporta con el término tapado", () => {
  const dir = repo({ terminos: true });
  escribir(dir, `docs/${TERMINO}-notas.txt`, "nada\n");
  const r = correr(dir);
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /término privado en la ruta/);
  assert.ok(!r.salida.toLowerCase().includes(TERMINO));
  confirmar(dir);
  const h = correr(dir, "--historial");
  assert.equal(h.codigo, 1);
  assert.ok(!h.salida.toLowerCase().includes(TERMINO));
});

test("término que acaba en dígito salta aunque sigan más dígitos", () => {
  const dir = repo({ terminos: `${TERMINO}12` });
  escribir(dir, "a.txt", `codigo ${TERMINO}123\n`);
  assert.match(correr(dir).salida, /a\.txt:1: término privado/);
});

test("un término dentro de una cadena larga sin espacios que no es un hash de integridad sí salta", () => {
  const dir = repo({ terminos: true });
  escribir(dir, "a.txt", `${"abcd-".repeat(10)}${TERMINO}${"-efgh".repeat(10)}\n`);
  assert.match(correr(dir).salida, /a\.txt:1: término privado/);
});

test("--sin-autores no falla por correos en Signed-off-by y Co-authored-by; el resto de mensajes sí se revisa", () => {
  const dir = repo();
  escribir(dir, "a.txt", "uno\n");
  const ajeno = "otra" + "@" + "empresa-real.io";
  confirmar(dir, `cambio\n\nSigned-off-by: Otra <${ajeno}>\nCo-authored-by: Otra <${ajeno}>\nSoporte: support@github.com`);
  assert.equal(correr(dir, "--historial", "--sin-autores").codigo, 0);
  assert.equal(correr(dir, "--historial").codigo, 1);
  escribir(dir, "b.txt", "dos\n");
  confirmar(dir, `escribe a ${ajeno}`);
  assert.match(correr(dir, "--historial", "--sin-autores").salida, /commit [0-9a-f]{7}:1: correo/);
});

test("nombres de autor, ramas y etiquetas se revisan contra los términos (autores se omiten con --sin-autores)", () => {
  const dir = repo({ terminos: true, nombre: `Ana ${TERMINO}` });
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir);
  const r = correr(dir, "--historial");
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /nombre de autor/);
  assert.ok(!r.salida.toLowerCase().includes(TERMINO));
  assert.equal(correr(dir, "--historial", "--sin-autores").codigo, 0);
  git(dir, "branch", `rama-${TERMINO}`);
  const b = correr(dir, "--historial", "--sin-autores");
  assert.equal(b.codigo, 1);
  assert.match(b.salida, /nombre de rama o etiqueta/);
  assert.ok(!b.salida.toLowerCase().includes(TERMINO));
  git(dir, "branch", "-D", `rama-${TERMINO}`);
  git(dir, "tag", "-a", `v-${TERMINO}`, "-m", "etiqueta");
  assert.equal(correr(dir, "--historial", "--sin-autores").codigo, 1);
});

test("formatos binarios de oficina y bases de datos están prohibidos", () => {
  const dir = repo();
  for (const ext of ["docx", "doc", "xls", "pdf", "pptx", "sqlite", "db"]) escribir(dir, `x.${ext}`, "x");
  const r = correr(dir);
  for (const ext of ["docx", "doc", "pdf", "pptx", "sqlite", "db"]) assert.ok(r.salida.includes(`x.${ext}: ruta prohibida`), ext);
});

test("decodifica UTF-16 y encuentra el secreto", () => {
  const dir = repo();
  writeFileSync(join(dir, "u.txt"), Buffer.from(`\ufeffclave=${CLAVE_AWS}\n`, "utf16le"));
  const r = correr(dir);
  assert.equal(r.codigo, 1);
  assert.match(r.salida, /u\.txt:1: secreto/);
});

test("líneas largas: el secreto después del carácter 20.000 se detecta y no hay costo cuadrático", () => {
  const dir = repo();
  escribir(dir, "larga.txt", `${"a".repeat(30000)} ${CLAVE_AWS}\n`);
  escribir(dir, "pesada.txt", `${"a@".repeat(200000)}\n`);
  escribir(dir, "pesada2.txt", `${"a".repeat(900000)}\n`);
  const t = Date.now();
  const r = correr(dir);
  assert.ok(Date.now() - t < 10_000, "demasiado lento");
  assert.match(r.salida, /larga\.txt:1: secreto/);
});

test("detecta contraseñas al estilo PHP", () => {
  const dir = repo();
  const valor = "hunter" + "2pass";
  escribir(dir, "a.php", `<?php\n$c = ['pass` + `word' => '${valor}'];\ndefine('DB_PASS` + `WORD', '${valor}');\n$db_p` + `ass = '${valor}';\n`);
  const r = correr(dir);
  for (const l of [2, 3, 4]) assert.ok(r.salida.includes(`a.php:${l}: secreto`), `línea ${l}`);
  assert.ok(!r.salida.includes(valor));
});

test("pre-push: solo se revisa lo alcanzable desde las referencias enviadas; los borrados se ignoran", () => {
  const dir = repo();
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir);
  const sha = git(dir, "rev-parse", "HEAD").trim();
  git(dir, "checkout", "-q", "-b", "ajena");
  escribir(dir, "s.txt", `${CLAVE_AWS}\n`);
  confirmar(dir, "ajeno");
  git(dir, "checkout", "-q", "main");
  const ceros = "0".repeat(40);
  const push = correrConEntrada(dir, `refs/heads/main ${sha} refs/heads/main ${ceros}\n`, "--historial", "--desde-stdin");
  assert.equal(push.codigo, 0);
  assert.equal(correr(dir, "--historial").codigo, 1);
  const borrado = correrConEntrada(dir, `(delete) ${ceros} refs/heads/vieja ${sha}\n`, "--historial", "--desde-stdin");
  assert.equal(borrado.codigo, 0);
  const ajena = git(dir, "rev-parse", "ajena").trim();
  assert.equal(correrConEntrada(dir, `refs/heads/ajena ${ajena} refs/heads/ajena ${ceros}\n`, "--historial", "--desde-stdin").codigo, 1);
});

const MARCA_MALA = "EJECUTADO";

test("instalar: una rama con .githooks y tools/privacidad.mjs maliciosos no ejecuta nada al cambiar de rama, commit ni push", () => {
  const dir = repo();
  const remoto = mkdtempSync(join(tmpdir(), "vigia-remoto-"));
  temporales.push(remoto);
  git(remoto, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origen", remoto);
  git(dir, "config", "core.hooksPath", ".githooks"); // estado antiguo
  mkdirSync(join(dir, "tools"));
  copyFileSync(SCRIPT, join(dir, "tools", "privacidad.mjs"));
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir);
  const r = instalar(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.throws(() => git(dir, "config", "--local", "--get", "core.hooksPath"));
  git(dir, "checkout", "-q", "-b", "pr");
  const mal = `#!/bin/sh\ntouch "${join(dir, MARCA_MALA)}"\n`;
  escribir(dir, ".githooks/post-checkout", mal);
  chmodSync(join(dir, ".githooks", "post-checkout"), 0o755);
  writeFileSync(join(dir, "tools", "privacidad.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(dir, MARCA_MALA))}, "x");\n`);
  confirmar(dir, "rama del PR");
  git(dir, "checkout", "-q", "main");
  git(dir, "checkout", "-q", "pr");
  git(dir, "push", "-q", "origen", "pr");
  assert.ok(!existsSync(join(dir, MARCA_MALA)), "se ejecutó código de la rama");
});

test("instalar: no pisa un gancho ajeno, reinstalar los propios funciona y se detiene con otro core.hooksPath", () => {
  const dir = repo();
  const ganchos = join(dir, ".git", "hooks");
  writeFileSync(join(ganchos, "pre-push"), "#!/bin/sh\nexit 0\n");
  const r = instalar(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pre-push/);
  assert.ok(!existsSync(join(ganchos, "pre-commit")));
  rmSync(join(ganchos, "pre-push"));
  assert.equal(instalar(dir).status, 0);
  assert.equal(instalar(dir).status, 0);
  git(dir, "config", "core.hooksPath", "otra");
  const o = instalar(dir);
  assert.equal(o.status, 1);
  assert.match(o.stderr, /otra/);
  assert.equal(git(dir, "config", "--local", "--get", "core.hooksPath").trim(), "otra");
});

test("ganchos instalados bloquean si falta la copia de privacidad.mjs", () => {
  const dir = repo();
  instalar(dir);
  rmSync(join(dir, ".git", "hooks", "privacidad.mjs"));
  escribir(dir, "a.txt", "uno\n");
  git(dir, "add", "-A");
  assert.throws(() => git(dir, "commit", "-q", "-m", "x"));
});

function confirmarComo(dir: string, mensaje: string, autor: string, committer: string) {
  git(dir, "add", "-A");
  execFileSync("git", ["commit", "-q", "-n", "-m", mensaje], {
    cwd: dir,
    env: {
      ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_AUTHOR_EMAIL: autor, GIT_AUTHOR_NAME: "Otra",
      GIT_COMMITTER_EMAIL: committer, GIT_COMMITTER_NAME: "Otra",
    },
  });
}

function pushConGanchos(dir: string) {
  return spawnSync("git", ["push", "-q", "origen", "main"], {
    cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
}

test("pre-push: commit ajeno con correo normal no bloquea; commit propio nuevo con correo privado sí", () => {
  const dir = repo();
  instalar(dir);
  const remoto = mkdtempSync(join(tmpdir(), "vigia-remoto-"));
  temporales.push(remoto);
  git(remoto, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origen", remoto);
  escribir(dir, "a.txt", "uno\n");
  confirmar(dir);
  // Externo: autor con correo normal y committer de GitHub (como una integración desde la web).
  escribir(dir, "b.txt", "dos\n");
  confirmarComo(dir, `externo\n\nCo-authored-by: Otra <${CORREO_REAL}>`, CORREO_REAL, "noreply@github.com");
  const ok = pushConGanchos(dir);
  assert.equal(ok.status, 0, ok.stderr);
  // Propio: committer es el usuario configurado y el autor tiene correo privado.
  escribir(dir, "c.txt", "tres\n");
  confirmarComo(dir, "propio", CORREO_REAL, "1+prueba@users.noreply.github.com");
  const mal = pushConGanchos(dir);
  assert.notEqual(mal.status, 0);
  assert.match(mal.stderr, /correo de autor/);
});

test("pre-push: un commit propio nuevo con committer privado sigue bloqueándose", () => {
  const dir = repo();
  instalar(dir);
  const remoto = mkdtempSync(join(tmpdir(), "vigia-remoto-"));
  temporales.push(remoto);
  git(remoto, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origen", remoto);
  escribir(dir, "a.txt", "uno\n");
  confirmarComo(dir, "propio", CORREO_REAL, CORREO_REAL);
  assert.notEqual(pushConGanchos(dir).status, 0);
});
