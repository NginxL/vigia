#!/usr/bin/env node
// Barrera contra publicar información privada. Sin dependencias.
// Uso: node tools/privacidad.mjs [--preparado | --historial [--sin-autores] [--desde-stdin]]
// --desde-stdin: lee las referencias que git pasa a pre-push y revisa solo lo alcanzable desde ellas.
// Nunca imprime el valor encontrado: solo ubicación y tipo de problema.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

const MAX_BYTES = 1024 * 1024;
const MAX_BUFFER = 1 << 30;

const args = new Set(process.argv.slice(2));
const modo = args.has("--historial") ? "historial" : args.has("--preparado") ? "preparado" : "normal";
const sinAutores = args.has("--sin-autores");
const desdeStdin = args.has("--desde-stdin");
for (const a of args) {
  if (!["--historial", "--preparado", "--sin-autores", "--desde-stdin"].includes(a)) {
    console.error(`Opción desconocida: ${a}`);
    process.exit(2);
  }
}

function git(argumentos, opciones = {}) {
  return execFileSync("git", argumentos, { maxBuffer: MAX_BUFFER, stdio: ["ignore", "pipe", "ignore"], ...opciones });
}

function hayRepo() {
  try {
    return git(["rev-parse", "--is-inside-work-tree"]).toString().trim() === "true";
  } catch {
    return false;
  }
}

// ---------- reglas ----------

const EXTENSIONES_PROHIBIDAS = [
  ".sql", ".cnf", ".pem", ".key", ".xlsx", ".csv", ".zip",
  ".docx", ".doc", ".xls", ".pdf", ".pptx", ".sqlite", ".db",
];

function rutaProhibida(ruta) {
  const partes = ruta.split("/");
  const nombre = (partes[partes.length - 1] ?? "").toLowerCase();
  if (partes.slice(0, -1).some((p) => p.toLowerCase() === "privado") || nombre === "privado") return true;
  if (nombre.startsWith(".env")) return true;
  if (nombre === "claude.local.md" || nombre === "settings.local.json") return true;
  return EXTENSIONES_PROHIBIDAS.some((e) => nombre.endsWith(e));
}

const re = (...trozos) => new RegExp(trozos.join(""));
const SECRETOS = [
  ["clave privada", re("-----BEGIN ", "(?:[A-Z]+ )*", "PRIVATE KEY-----")],
  ["clave de AWS", re("\\b(?:AKIA|ASIA)", "[0-9A-Z]{16}\\b")],
  ["token de GitHub", re("\\bgh[pousr]", "_[A-Za-z0-9]{36,}")],
  ["token de GitHub", re("\\bgithub", "_pat_[A-Za-z0-9_]{22,}")],
  ["clave de Anthropic", re("\\bsk", "-ant-[A-Za-z0-9_-]{20,}")],
  ["clave de OpenAI", re("\\bsk", "-(?:proj-)?[A-Za-z0-9_-]{32,}")],
  ["clave de Google", re("\\bAI", "za[0-9A-Za-z_-]{35}")],
  ["token de Slack", re("\\bxox", "[baprs]-[A-Za-z0-9-]{10,}")],
  ["token de npm", re("\\bnpm", "_[A-Za-z0-9]{36}\\b")],
  ["JWT", re("\\bey", "J[A-Za-z0-9_-]{10,}\\.ey", "J[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}")],
];

const PALABRA_SECRETA = String.raw`(?:password|passwd|pwd|secret|token|api[_-]?key|clave|(?<![A-Za-z])pass)`;
const ASIGNACION_CON_COMILLAS = new RegExp(PALABRA_SECRETA + String.raw`["']?\s*[:=]\s*(["'`+"`"+String.raw`])([^"'`+"`"+String.raw`\s]{12,})\1`, "i");
const ASIGNACION_SIN_COMILLAS = new RegExp(PALABRA_SECRETA + String.raw`\s*[:=]\s*([A-Za-z0-9_\-+/=.]{20,})\s*$`, "i");
// PHP y similares: 'password' => '...', define('DB_PASSWORD', '...'), $db_pass = '...'
const ASIGNACION_FLECHA = new RegExp(PALABRA_SECRETA + String.raw`["']?\s*=>\s*(["'])([^"'\s]{8,})\1`, "i");
const DEFINE_SECRETO = new RegExp(String.raw`define\s*\(\s*(["'])[A-Za-z0-9_]*` + PALABRA_SECRETA + String.raw`[A-Za-z0-9_]*\1\s*,\s*(["'])([^"'\s]{8,})\2`, "i");
const VARIABLE_SECRETA = new RegExp(String.raw`\$[A-Za-z0-9_]*` + PALABRA_SECRETA + String.raw`[A-Za-z0-9_]*\s*=\s*(["'])([^"'\s]{8,})\1`, "i");
const MARCA_DE_EJEMPLO = /(\$\{|\$\(|<[^>]*>|process\.env|xxxx|\*\*\*|example|ejemplo|changeme|your[_-]|tu[_-]|placeholder|undefined|\.\.\.|required\||\$[A-Za-z_]+$)/i;
const PLACEHOLDER_URL = /^(user|usuario|pass|password|clave|xxx+|\*+|<.*>|\$\{.*\})$/i;

const CORREO_DOMINIO = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const CORREOS_PERMITIDOS = new Set(["noreply@anthropic.com", "noreply@github.com", "git@github.com", "support@github.com"]);
const DOMINIOS_DE_EJEMPLO = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;

/** Correos de una línea buscando cada '@' en tiempo lineal (sin retroceso sobre líneas enormes). */
function correosDe(linea) {
  const correos = [];
  let i = linea.indexOf("@");
  while (i >= 0) {
    let ini = i;
    while (ini > 0 && i - ini < 64 && /[A-Za-z0-9._%+-]/.test(linea[ini - 1])) ini--;
    const dominio = CORREO_DOMINIO.exec(linea.slice(i + 1, i + 256));
    if (ini < i && dominio) correos.push(linea.slice(ini, i + 1 + dominio[0].length));
    i = linea.indexOf("@", i + 1);
  }
  return correos;
}

function urlConClave(linea) {
  let i = linea.indexOf("://");
  while (i > 0) {
    if (/[A-Za-z]/.test(linea[i - 1])) {
      const m = /^([^\s/:@'"<>]+):([^\s/@'"<>]+)@/.exec(linea.slice(i + 3, i + 403));
      if (m && !PLACEHOLDER_URL.test(m[2]) && !MARCA_DE_EJEMPLO.test(m[2])) return true;
    }
    i = linea.indexOf("://", i + 3);
  }
  return false;
}

function correoPermitido(correo) {
  const c = correo.toLowerCase();
  if (CORREOS_PERMITIDOS.has(c)) return true;
  const dominio = c.slice(c.lastIndexOf("@") + 1);
  if (dominio === "users.noreply.github.com") return true;
  return DOMINIOS_DE_EJEMPLO.test(dominio);
}

const RUTAS_LOCALES = [
  /\/Users\/([A-Za-z0-9._-]+)/g,
  /(?<![A-Za-z0-9_])\/home\/([A-Za-z0-9._-]+)/g,
  /[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)([A-Za-z0-9._ -]+)/gi,
];
const USUARIOS_PERMITIDOS = new Set(["runner"]);

function quitarMarcas(texto) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "");
}

function cargarTerminos() {
  let raiz = process.cwd();
  try {
    raiz = git(["rev-parse", "--show-toplevel"]).toString().trim();
  } catch {
    /* sin repo: se usa el directorio actual */
  }
  const archivo = join(raiz, "privado", "terminos.txt");
  if (!existsSync(archivo)) return { terminos: [], hay: false };
  const lineas = readFileSync(archivo, "utf8").split(/\r?\n/);
  const terminos = lineas
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"))
    .map((t) => {
      const forma = quitarMarcas(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      // Si el término acaba en dígito no se exige límite final: "abc12" también salta en "abc123".
      const fin = /\d$/.test(t) ? "" : "(?![\\p{L}\\p{N}])";
      return new RegExp(`(?<![\\p{L}\\p{N}])${forma}${fin}`, "giu");
    });
  return { terminos, hay: true };
}

const { terminos: TERMINOS, hay: HAY_TERMINOS } = cargarTerminos();

// Solo se excluyen hashes de integridad reales (sha512-..., etc.), no cualquier cadena larga.
const HASH_DE_INTEGRIDAD = /\b(?:sha(?:1|224|256|384|512)|md5)-[A-Za-z0-9+/=]+/gi;

function coincideTermino(linea) {
  return rangosDeTerminos(linea).length > 0;
}

/** Rangos [ini, fin) de coincidencias con términos privados, fuera de hashes de integridad. */
function rangosDeTerminos(texto, excluirHashes = true) {
  if (TERMINOS.length === 0) return [];
  const limpia = quitarMarcas(texto);
  const hashes = excluirHashes ? [...limpia.matchAll(HASH_DE_INTEGRIDAD)].map((m) => [m.index, m.index + m[0].length]) : [];
  const rangos = [];
  for (const t of TERMINOS) {
    t.lastIndex = 0;
    for (const m of limpia.matchAll(t)) {
      if (!hashes.some(([a, b]) => m.index >= a && m.index < b)) rangos.push([m.index, m.index + m[0].length]);
    }
  }
  return rangos;
}

/** Texto con los términos privados tapados, seguro de imprimir (rutas, nombres de ramas). */
function tapar(texto) {
  const limpia = quitarMarcas(texto);
  let salida = limpia;
  for (const [a, b] of rangosDeTerminos(texto, false).sort((x, y) => y[0] - x[0])) {
    salida = `${salida.slice(0, a)}***${salida.slice(b)}`;
  }
  return salida;
}

function tieneTermino(texto) {
  return rangosDeTerminos(texto, false).length > 0;
}

/** UTF-16 (con BOM o por su patrón de ceros) se decodifica; devuelve null si es binario. */
function aTexto(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString("utf16le");
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return Buffer.from(buffer.subarray(2)).swap16().toString("utf16le");
  }
  const muestra = buffer.subarray(0, 8192);
  if (muestra.length >= 8 && muestra.includes(0)) {
    let pares = 0;
    let impares = 0;
    for (let i = 0; i < muestra.length; i++) if (muestra[i] === 0) (i % 2 === 0 ? pares++ : impares++);
    const mitad = muestra.length / 2;
    if (impares > mitad * 0.3 && pares < mitad * 0.05) return buffer.toString("utf16le");
    if (pares > mitad * 0.3 && impares < mitad * 0.05) return Buffer.from(buffer).swap16().toString("utf16le");
    return null;
  }
  return buffer.toString("utf8");
}

/** Devuelve [{linea, tipo}] para un texto. `omitir` desactiva términos y correos (package-lock.json). */
function revisarTexto(texto, omitir = false, opciones = {}) {
  const hallazgos = [];
  const lineas = texto.split(/\r?\n/);
  lineas.forEach((linea, i) => {
    const n = i + 1;
    for (const [tipo, patron] of SECRETOS) {
      if (patron.test(linea)) hallazgos.push({ linea: n, tipo: `secreto (${tipo})` });
    }
    if (urlConClave(linea)) hallazgos.push({ linea: n, tipo: "secreto (URL con usuario y clave)" });
    const a = ASIGNACION_CON_COMILLAS.exec(linea) ?? ASIGNACION_SIN_COMILLAS.exec(linea);
    const valor = a ? (a[2] ?? a[1] ?? "") : "";
    let asignacion = a && valor.length >= 12 && /\d/.test(valor) && !MARCA_DE_EJEMPLO.test(valor);
    for (const [patron, posicion] of [[ASIGNACION_FLECHA, 2], [DEFINE_SECRETO, 3], [VARIABLE_SECRETA, 2]]) {
      const m = patron.exec(linea);
      if (m && !MARCA_DE_EJEMPLO.test(m[posicion] ?? "")) asignacion = true;
    }
    if (asignacion) hallazgos.push({ linea: n, tipo: "secreto (asignación literal)" });
    for (const patron of RUTAS_LOCALES) {
      patron.lastIndex = 0;
      for (const m of linea.matchAll(patron)) {
        if (!USUARIOS_PERMITIDOS.has((m[1] ?? "").trim().toLowerCase())) {
          hallazgos.push({ linea: n, tipo: "ruta local con usuario" });
        }
      }
    }
    if (!omitir) {
      const esTrailer = opciones.omitirCorreosEnTrailers && /^\s*(signed-off-by|co-authored-by):/i.test(linea);
      if (!esTrailer) {
        for (const c of correosDe(linea)) {
          if (!correoPermitido(c)) hallazgos.push({ linea: n, tipo: "correo" });
        }
      }
      if (coincideTermino(linea)) hallazgos.push({ linea: n, tipo: "término privado" });
    }
  });
  const vistos = new Set();
  return hallazgos.filter((h) => {
    const k = `${h.linea}|${h.tipo}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

// ---------- recolección ----------

const problemas = [];
let revisados = 0;
let binarios = 0;

function reportar(donde, linea, tipo) {
  problemas.push(linea ? `${donde}:${linea}: ${tipo}` : `${donde}: ${tipo}`);
}

function revisarArchivo(ruta, contenido, etiqueta = ruta) {
  revisados++;
  const visible = tieneTermino(etiqueta) ? tapar(etiqueta) : etiqueta;
  if (rutaProhibida(ruta)) reportar(visible, 0, "ruta prohibida");
  if (tieneTermino(ruta)) reportar(visible, 0, "término privado en la ruta");
  if (contenido.length > MAX_BYTES) {
    reportar(visible, 0, "archivo de más de 1 MB");
    return;
  }
  const texto = aTexto(contenido);
  if (texto === null) {
    binarios++;
    return;
  }
  const omitir = ruta.split("/").pop() === "package-lock.json";
  for (const h of revisarTexto(texto, omitir)) reportar(visible, h.linea, h.tipo);
}

function listarNul(buffer) {
  return buffer.toString("utf8").split("\0").filter(Boolean);
}

function archivosNormal() {
  if (hayRepo()) {
    const rutas = new Set([
      ...listarNul(git(["ls-files", "-z"])),
      ...listarNul(git(["ls-files", "-z", "--others", "--exclude-standard"])),
    ]);
    return { rutas: [...rutas], nota: null };
  }
  // Sin repositorio: se usan las reglas de .gitignore con un repositorio vacío temporal fuera del proyecto.
  let temporal;
  try {
    temporal = mkdtempSync(join(tmpdir(), "vigia-gitdir-"));
    execFileSync("git", ["init", "--bare", "-q", temporal], { stdio: "ignore" });
    const salida = execFileSync(
      "git",
      [`--git-dir=${temporal}`, `--work-tree=${process.cwd()}`, "ls-files", "-z", "--others", "--exclude-standard"],
      { maxBuffer: MAX_BUFFER, stdio: ["ignore", "pipe", "ignore"] },
    );
    return { rutas: listarNul(salida), nota: "no hay repositorio git; se revisaron los archivos no ignorados por .gitignore" };
  } catch {
    const rutas = [];
    const omitir = new Set(["node_modules", "dist", ".git", "privado", "coverage", "datos"]);
    const recorrer = (dir, prefijo) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (omitir.has(e.name)) continue;
        if (e.isDirectory()) recorrer(join(dir, e.name), `${prefijo}${e.name}/`);
        else if (e.isFile()) rutas.push(`${prefijo}${e.name}`);
      }
    };
    recorrer(process.cwd(), "");
    return {
      rutas,
      nota: "no hay git; se revisó el directorio omitiendo node_modules, dist, privado y datos, sin leer .gitignore",
    };
  } finally {
    if (temporal) rmSync(temporal, { recursive: true, force: true });
  }
}

function modoNormal() {
  const { rutas, nota } = archivosNormal();
  for (const ruta of rutas) {
    try {
      const abs = ruta.split("/").join(sep);
      const st = lstatSync(abs);
      if (!st.isFile()) continue;
      revisarArchivo(ruta, readFileSync(abs));
    } catch {
      /* borrado en disco pero listado: no hay nada que revisar */
    }
  }
  return nota;
}

function modoPreparado() {
  if (!hayRepo()) {
    console.error("Error: --preparado necesita un repositorio git.");
    process.exit(2);
  }
  const rutas = listarNul(git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]));
  for (const ruta of rutas) {
    try {
      revisarArchivo(ruta, git(["cat-file", "blob", `:${ruta}`]));
    } catch {
      if (rutaProhibida(ruta)) reportar(tieneTermino(ruta) ? tapar(ruta) : ruta, 0, "ruta prohibida");
    }
  }
  return null;
}

function revisarMensaje(donde, texto, omitirTrailers = sinAutores) {
  for (const h of revisarTexto(texto, false, { omitirCorreosEnTrailers: omitirTrailers })) reportar(donde, h.linea, h.tipo);
}

const CERO = /^0+$/;

/** Referencias que git pasa a pre-push por stdin: "<ref local> <sha local> <ref remota> <sha remota>". */
function leerReferenciasDeStdin() {
  let texto = "";
  try {
    texto = readFileSync(0, "utf8");
  } catch {
    /* sin stdin */
  }
  const refs = [];
  for (const linea of texto.split("\n")) {
    const [local, shaLocal, remota] = linea.trim().split(/\s+/);
    if (!local || !shaLocal || !/^[0-9a-f]{40,64}$/.test(shaLocal) || CERO.test(shaLocal)) continue; // borrados: nada que revisar
    refs.push({ local, shaLocal, remota: remota ?? "" });
  }
  return refs;
}

function revisarNombreDeRef(nombre, donde) {
  if (tieneTermino(nombre)) reportar(donde, 0, "término privado en el nombre de rama o etiqueta");
}

function modoHistorial() {
  if (!hayRepo()) {
    console.error("Error: --historial necesita un repositorio git.");
    process.exit(2);
  }
  let puntas = ["--all"];
  let alcance = null;
  if (desdeStdin) {
    const refs = leerReferenciasDeStdin();
    if (refs.length === 0) return "pre-push sin referencias nuevas que revisar";
    puntas = [...new Set(refs.map((r) => r.shaLocal))];
    alcance = `solo lo alcanzable desde ${refs.length} referencia(s) enviada(s)`;
    for (const r of refs) {
      revisarNombreDeRef(r.local, "rama o etiqueta enviada");
      revisarNombreDeRef(r.remota, "rama o etiqueta remota");
    }
  } else {
    try {
      git(["rev-parse", "--verify", "-q", "HEAD"]);
    } catch {
      try {
        if (git(["for-each-ref", "--count=1"]).length === 0) return "el repositorio aún no tiene commits";
      } catch {
        return "el repositorio aún no tiene commits";
      }
    }
    for (const nombre of git(["for-each-ref", "--format=%(refname)"]).toString().split("\n")) {
      if (nombre) revisarNombreDeRef(nombre, "rama o etiqueta");
    }
  }

  const rutaDeOid = new Map();
  for (const linea of git(["rev-list", "--objects", ...puntas]).toString().split("\n")) {
    const i = linea.indexOf(" ");
    if (i > 0) rutaDeOid.set(linea.slice(0, i), linea.slice(i + 1));
    else if (linea) rutaDeOid.set(linea, "");
  }
  // Rutas en cualquier commit, aunque el archivo ya no exista.
  const rutasVistas = new Set(listarNul(git(["log", ...puntas, "--format=", "--name-only", "-z"])));
  for (const r of rutaDeOid.values()) if (r) rutasVistas.add(r);
  for (const r of rutasVistas) {
    const visible = tieneTermino(r) ? tapar(r) : r;
    if (rutaProhibida(r)) reportar(`historial:${visible}`, 0, "ruta prohibida");
    if (tieneTermino(r)) reportar(`historial:${visible}`, 0, "término privado en la ruta");
  }

  const oids = [...rutaDeOid.keys()];
  if (oids.length > 0) {
    const r = spawnSync("git", ["cat-file", "--batch"], { input: `${oids.join("\n")}\n`, maxBuffer: MAX_BUFFER });
    if (r.status !== 0) {
      console.error("Error: no se pudieron leer los objetos de git.");
      process.exit(2);
    }
    const salida = r.stdout;
    let pos = 0;
    while (pos < salida.length) {
      const fin = salida.indexOf(0x0a, pos);
      if (fin < 0) break;
      const [oid, tipo, tam] = salida.subarray(pos, fin).toString("ascii").split(" ");
      if (tipo === undefined || tam === undefined) {
        pos = fin + 1;
        continue;
      }
      const tamano = Number(tam);
      const ini = fin + 1;
      const cuerpo = salida.subarray(ini, ini + tamano);
      if (tipo === "blob") {
        const ruta = rutaDeOid.get(oid) || "(sin ruta)";
        const visible = tieneTermino(ruta) ? tapar(ruta) : ruta;
        const etiqueta = `historial:${visible}@${oid.slice(0, 7)}`;
        revisados++;
        if (tamano > MAX_BYTES) reportar(etiqueta, 0, "archivo de más de 1 MB");
        else {
          const texto = aTexto(cuerpo);
          if (texto === null) binarios++;
          else {
            const omitir = ruta.split("/").pop() === "package-lock.json";
            for (const h of revisarTexto(texto, omitir)) reportar(etiqueta, h.linea, h.tipo);
          }
        }
      } else if (tipo === "tag") {
        const texto = cuerpo.toString("utf8");
        const donde = `etiqueta ${oid.slice(0, 7)}`;
        const [cabecera, ...resto] = texto.split("\n\n");
        revisarMensaje(donde, resto.join("\n\n"));
        const tagger = /^tagger (.*) <([^>]*)>/m.exec(cabecera ?? "");
        if (tagger && !sinAutores) {
          if (tieneTermino(tagger[1] ?? "")) reportar(donde, 0, "término privado en el nombre de autor");
          if (tagger[2] && !correoPermitido(tagger[2])) reportar(donde, 0, "correo de autor");
        }
      }
      pos = ini + tamano + 1;
    }
  }

  // En pre-push, los datos de autor y los correos de Signed-off-by y Co-authored-by solo se exigen
  // en commits propios: nuevos (fuera de toda referencia remota) y con committer igual al usuario configurado.
  // El correo y nombre del committer se revisan siempre, así que un commit propio con correo privado no se escapa.
  let nuevos = null;
  let yo = "";
  if (desdeStdin) {
    nuevos = new Set(git(["rev-list", ...puntas, "--not", "--remotes"]).toString().split("\n").filter(Boolean));
    try {
      yo = (/<([^>]*)>/.exec(git(["var", "GIT_COMMITTER_IDENT"]).toString())?.[1] ?? "").toLowerCase();
    } catch {
      yo = "";
    }
  }
  const commits = git(["log", ...puntas, "--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B%x1e"]).toString().split("\x1e");
  for (const c of commits) {
    const [hash, nombreAutor, autor, nombreCommitter, committer, mensaje] = c.replace(/^\s+/, "").split("\x1f");
    if (!hash) continue;
    const donde = `commit ${hash.slice(0, 7)}`;
    const propio = nuevos === null || (nuevos.has(hash) && (yo === "" || (committer ?? "").toLowerCase() === yo));
    revisarMensaje(donde, mensaje ?? "", sinAutores || !propio);
    if (!sinAutores) {
      if (propio && autor && !correoPermitido(autor)) reportar(donde, 0, "correo de autor");
      if (committer && !correoPermitido(committer)) reportar(donde, 0, "correo de committer");
      if (propio && nombreAutor && tieneTermino(nombreAutor)) reportar(donde, 0, "término privado en el nombre de autor");
      if (nombreCommitter && tieneTermino(nombreCommitter)) reportar(donde, 0, "término privado en el nombre de committer");
    }
  }
  const notas = [alcance, sinAutores ? "no se revisaron correos ni nombres de autor y committer (--sin-autores)" : null];
  return notas.filter(Boolean).join("; ") || null;
}

// ---------- ejecución ----------

if (!HAY_TERMINOS) {
  console.log("Aviso: no existe privado/terminos.txt; no se revisan términos privados (en CI es normal).");
}

const nota = modo === "historial" ? modoHistorial() : modo === "preparado" ? modoPreparado() : modoNormal();

if (problemas.length > 0) {
  for (const p of problemas) console.error(p);
  console.error(`\nPrivacidad (${modo}): ${problemas.length} problema(s) en ${revisados} archivo(s). No se muestran los valores.`);
  process.exit(1);
}
const extra = [nota, binarios > 0 ? `${binarios} binario(s) sin revisar su contenido` : null].filter(Boolean);
console.log(`Privacidad (${modo}): sin problemas en ${revisados} archivo(s) revisados${extra.length ? `; ${extra.join("; ")}` : ""}.`);
