import { StringDecoder } from "node:string_decoder";
import { ErrorVigia } from "./errores.js";
import { abrirZip, leerEntrada, type Presupuesto, type Zip } from "./zip.js";
import { analizarRegistro } from "./registro.js";

const HOJA = "xl/worksheets/sheet1.xml";
const TEXTOS = "xl/sharedStrings.xml";
const MAX_TEXTO = 2000;
const MAX_PRODUCTOS_GUARDADOS = 50;
const MAX_MARCAS_GUARDADAS = 100;
const MAX_PENDIENTE = 4_000_000;
const MAX_ETIQUETA = 1000;
/** Holgados frente a lo real (1.795 registros EBC, 737 KB de JSON): superarlos es un error de la fuente. */
export const MAX_REGISTROS_EBC = 20_000;
const MAX_TEXTO_TOTAL = 20_000_000;
/** Texto que sale en los registros. Un mismo texto compartido cuenta cada vez que se repite. */
const MAX_TEXTO_SALIDA = 5_000_000;
const MAX_PRODUCTOS_ACUMULADOS = 500;
const MAX_MARCAS_ACUMULADAS = 100;

export interface RegistroExcel {
  expediente: string | null;
  registro: string;
  estado: string | null;
  fechaVencimiento: string | null;
  grupo: string | null;
  productos: string[];
  totalProductos: number;
  nivelRiesgo: string | null;
  marcas: string[];
  titular: string | null;
  paisTitular: string | null;
  modalidad: string | null;
  /** Nombres de campos que cambian entre las filas del mismo registro. */
  difieren: string[];
}

export interface ContenidoExcel {
  registros: RegistroExcel[];
  /** AAAA-MM-DD de la expedición más reciente de todo el archivo, o null. */
  expedicionMasReciente: string | null;
}

export interface TopesLectura {
  maxEntrada: number;
  maxTotal: number;
  /** Tiempo máximo de la lectura completa, en milisegundos (por defecto 30 s). */
  maxMs?: number;
}

// Encabezado de la hoja -> campo interno. Se buscan por nombre, nunca por letra de columna.
const COLUMNAS = {
  EXPEDIENTE: "expediente",
  REGISTRO_SANITARIO: "registro",
  ESTADO_REGISTRO: "estado",
  FECHA_VENCIMIENTO: "vencimiento",
  FECHA_EXPEDICION: "expedicion",
  GRUPO: "grupo",
  PRODUCTO: "producto",
  MARCA: "marca",
  NIVEL_RIESGO: "riesgo",
  TITULAR: "titular",
  PAIS_TITULAR: "pais",
  MODALIDAD: "modalidad",
} as const;
type Campo = (typeof COLUMNAS)[keyof typeof COLUMNAS];
const NOMBRES = new Set<string>(Object.keys(COLUMNAS));
const CAMPOS_ESCALARES: Campo[] = ["expediente", "estado", "vencimiento", "grupo", "riesgo", "titular", "pais", "modalidad"];

const ENTIDADES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

/** Decodifica las entidades XML y los escapes `_xHHHH_` de OOXML; lo desconocido queda tal cual. */
export function decodificarXml(s: string): string {
  const sinEntidades = s.replace(/&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|(lt|gt|quot|apos|amp));/g, (_m, hex?: string, dec?: string, nom?: string) => {
    if (nom) return ENTIDADES[nom] ?? "";
    const cp = hex ? parseInt(hex, 16) : Number(dec);
    return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "";
  });
  // Una sola pasada: `_x005F_x000D_` es el texto literal `_x000D_`, no un salto de línea.
  return sinEntidades.replace(/_x([0-9a-fA-F]{4})_/g, (_m, h: string) => {
    const cp = parseInt(h, 16);
    return cp >= 0xd800 && cp <= 0xdfff ? "" : String.fromCharCode(cp);
  });
}

/** Decodifica, quita controles y colapsa los espacios (incluidos los saltos de línea). */
function normalizar(t: string): string {
  return decodificarXml(t)
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim();
}

function fallo(mensaje: string): ErrorVigia {
  return new ErrorVigia("respuesta_invalida", mensaje);
}

const formatoInesperado = () => fallo("El Excel descargado tiene un formato inesperado.");

function nombreEtiqueta(etiqueta: string): string {
  let n = 0;
  while (n < etiqueta.length && etiqueta.charCodeAt(n) > 32 && etiqueta[n] !== "/") n++;
  return etiqueta.slice(0, n);
}

/** Texto de un <si> o <is>: recorrido lineal con indexOf; falla ante una etiqueta sin cerrar. */
function textoDeSi(si: string): string {
  let t = "";
  let i = 0;
  for (;;) {
    const a = si.indexOf("<", i);
    if (a < 0) break;
    const b = si.indexOf(">", a);
    if (b < 0 || b - a > MAX_ETIQUETA) throw formatoInesperado();
    const etiqueta = si.slice(a + 1, b);
    const nombre = nombreEtiqueta(etiqueta);
    const vacia = etiqueta.endsWith("/");
    if ((nombre === "rPh" || nombre === "t") && !vacia) {
      const cierre = `</${nombre}>`;
      const k = si.indexOf(cierre, b);
      if (k < 0) throw formatoInesperado();
      if (nombre === "t") t += si.slice(b + 1, k);
      i = k + cierre.length;
      continue;
    }
    i = b + 1;
  }
  return normalizar(t);
}

/** Valor del atributo `nombre` dentro del texto de una etiqueta, sin expresiones regulares. */
function atributo(etiqueta: string, nombre: string): string | null {
  const patron = ` ${nombre}="`;
  const k = ` ${etiqueta}`.indexOf(patron);
  if (k < 0) return null;
  const inicio = k + patron.length - 1;
  const fin = etiqueta.indexOf('"', inicio);
  return fin < 0 ? null : etiqueta.slice(inicio, fin);
}

async function* trozosTexto(zip: Zip, nombre: string, topes: TopesLectura, presupuesto: Presupuesto): AsyncGenerator<string> {
  const decodificador = new StringDecoder("utf8");
  for await (const trozo of leerEntrada(zip, nombre, topes.maxEntrada, presupuesto)) yield decodificador.write(trozo);
  yield decodificador.end();
}

/** Recorre las cadenas compartidas en orden, sin guardarlas todas. Lineal: cada <si> sin cierre falla de inmediato. */
async function recorrerTextos(
  zip: Zip,
  topes: TopesLectura,
  presupuesto: Presupuesto,
  reloj: () => void,
  alVer: (indice: number, texto: string) => void,
): Promise<void> {
  let buf = "";
  let indice = 0;
  for await (const trozo of trozosTexto(zip, TEXTOS, topes, presupuesto)) {
    reloj();
    buf += trozo;
    let pos = 0;
    for (;;) {
      const a = buf.indexOf("<si", pos);
      if (a < 0) {
        pos = Math.max(pos, buf.length - 2);
        break;
      }
      if (a + 3 >= buf.length) {
        pos = a;
        break;
      }
      const c = buf.charAt(a + 3);
      if (c !== ">" && c !== "/" && c !== " ") {
        pos = a + 3;
        continue;
      }
      const finEtiqueta = buf.indexOf(">", a);
      if (finEtiqueta < 0 || finEtiqueta - a > MAX_ETIQUETA) {
        if (finEtiqueta >= 0 || buf.length - a > MAX_ETIQUETA) throw formatoInesperado();
        pos = a;
        break;
      }
      if (buf.charAt(finEtiqueta - 1) === "/") {
        alVer(indice++, "");
        pos = finEtiqueta + 1;
        continue;
      }
      const cierre = buf.indexOf("</si>", finEtiqueta);
      const otro = buf.indexOf("<si", finEtiqueta);
      if (otro >= 0 && (cierre < 0 || otro < cierre)) throw formatoInesperado();
      if (cierre < 0) {
        if (buf.length - a > MAX_PENDIENTE) throw formatoInesperado();
        pos = a;
        break;
      }
      alVer(indice++, textoDeSi(buf.slice(finEtiqueta + 1, cierre)));
      pos = cierre + 5;
    }
    buf = buf.slice(pos);
  }
  const resto = buf.indexOf("<si");
  if (resto >= 0 && [">", "/", " "].includes(buf.charAt(resto + 3))) throw formatoInesperado();
}

/** Número de serie de Excel a AAAA-MM-DD; null si no es un serial razonable. */
export function serialAFecha(serial: string): string | null {
  if (!/^\d{1,7}(?:\.\d+)?$/.test(serial)) return null;
  const dias = Math.floor(Number(serial));
  if (dias < 1 || dias > 2_958_465) return null;
  return new Date(Date.UTC(1899, 11, 30) + dias * 86_400_000).toISOString().slice(0, 10);
}

// Valor crudo de una celda: "s" + índice de cadena compartida, o "l" + texto literal, o "n" + número.
type Crudo = string;

function crudoDeCelda(tipo: string | null, contenido: string | undefined): Crudo | null {
  if (contenido === undefined) return null;
  if (tipo === "inlineStr") return "l" + copiar(textoDeSi(contenido).slice(0, MAX_TEXTO));
  const a = contenido.indexOf("<v>");
  if (a < 0) return null;
  const b = contenido.indexOf("</v>", a);
  if (b < 0) return null;
  const v = contenido.slice(a + 3, b);
  // Lo que se guarda no puede apuntar al trozo grande del que se cortó (V8 comparte la memoria de los cortes).
  if (tipo === "s") return v.length <= 9 && /^\d+$/.test(v) ? "s" + String(Number(v)) : null;
  if (tipo === "str") return "l" + copiar(normalizar(v.slice(0, MAX_TEXTO * 2)).slice(0, MAX_TEXTO));
  const n = Number(v.slice(0, 40));
  return Number.isFinite(n) ? "n" + String(n) : null;
}

/** Copia independiente de un texto (rompe la referencia al trozo del que se cortó). */
function copiar(t: string): string {
  return Buffer.from(t, "utf8").toString("utf8");
}

function limpiar(t: string | undefined): string | null {
  if (t === undefined) return null;
  const x = t.trim();
  return x === "" ? null : x.slice(0, MAX_TEXTO);
}

interface Acumulado {
  campos: Map<string, Set<Crudo>>;
}

/** Referencia de celda `A12` -> letras y número de fila, sin expresiones regulares. */
function referencia(ref: string | null): { letra: string; fila: number } | null {
  if (ref === null || ref.length < 2 || ref.length > 10) return null;
  let i = 0;
  while (i < ref.length && ref.charCodeAt(i) >= 65 && ref.charCodeAt(i) <= 90) i++;
  if (i === 0 || i > 3) return null;
  const digitos = ref.slice(i);
  if (!/^\d{1,7}$/.test(digitos)) return null;
  return { letra: ref.slice(0, i), fila: Number(digitos) };
}

/**
 * Lee un xlsx en memoria y devuelve solo los registros de tipo EBC. Hace tres pasadas en streaming
 * (textos para ubicar encabezados y números EBC, hoja, textos para resolver lo necesario), así que
 * nunca guarda las ~90.000 cadenas ni las ~118.000 filas. Todo el análisis es lineal (indexOf) y
 * tiene tope de registros, de texto y de tiempo.
 */
export async function leerEbcDeXlsx(datos: Buffer, topes: TopesLectura): Promise<ContenidoExcel> {
  const zip = abrirZip(datos);
  if (!zip.entradas.has(HOJA) || !zip.entradas.has(TEXTOS)) throw fallo("El Excel descargado no tiene la estructura esperada.");
  const presupuesto: Presupuesto = { usado: 0, max: topes.maxTotal };
  const limite = Date.now() + (topes.maxMs ?? 30_000);
  const reloj = (): void => {
    if (Date.now() >= limite) throw fallo("La lectura del Excel del INVIMA tardó demasiado.");
  };
  const demasiados = () => fallo(`El Excel del INVIMA trae más de ${MAX_REGISTROS_EBC} registros EBC: no es lo esperado y no se usa.`);

  // Pasada 1: índices de los encabezados que importan y de las cadenas que son números EBC.
  const indiceEncabezado = new Map<number, string>();
  const indicesEbc = new Set<number>();
  await recorrerTextos(zip, topes, presupuesto, reloj, (i, t) => {
    if (NOMBRES.has(t)) {
      if (!indiceEncabezado.has(i)) indiceEncabezado.set(i, t);
    } else if (t.length <= 40 && analizarRegistro(t)?.tipo === "EBC") {
      if (indicesEbc.size >= MAX_REGISTROS_EBC) throw demasiados();
      indicesEbc.add(i);
    }
  });

  // Pasada 2: la hoja, celda por celda.
  const letraACampo = new Map<string, Campo>();
  let encabezadoListo = false;
  const acumulados = new Map<string, Acumulado>();
  let maxExpedicion = "";
  let textoTotal = 0;
  const esRegistroEbc = (c: Crudo | undefined): boolean =>
    c !== undefined && (c[0] === "s" ? indicesEbc.has(Number(c.slice(1))) : c[0] === "l" && analizarRegistro(c.slice(1))?.tipo === "EBC");
  const tieneCampo = (campo: Campo): boolean => [...letraACampo.values()].includes(campo);

  const cerrarFila = (numeroFila: number, celdasFila: Array<[string, Crudo]>): void => {
    if (numeroFila === 1) {
      for (const [letra, crudo] of celdasFila) {
        const nombre = crudo[0] === "s" ? indiceEncabezado.get(Number(crudo.slice(1))) : crudo[0] === "l" ? crudo.slice(1) : undefined;
        if (nombre !== undefined && nombre in COLUMNAS) {
          const campo = COLUMNAS[nombre as keyof typeof COLUMNAS];
          if (!tieneCampo(campo)) letraACampo.set(letra, campo);
        }
      }
      encabezadoListo = true;
      const faltan = Object.entries(COLUMNAS)
        .filter(([, campo]) => !tieneCampo(campo))
        .map(([nombre]) => nombre);
      if (faltan.length > 0) throw fallo(`El Excel del INVIMA cambió de formato: falta la columna ${faltan.join(", ")}.`);
      return;
    }
    if (!encabezadoListo) throw fallo("El Excel del INVIMA no tiene la fila de encabezados esperada.");
    const celdas = new Map<Campo, Crudo>();
    for (const [letra, crudo] of celdasFila) {
      const campo = letraACampo.get(letra);
      if (campo !== undefined) celdas.set(campo, crudo);
    }
    if (!celdas.has("registro")) return;
    const exp = celdas.get("expedicion");
    if (exp !== undefined && exp[0] === "n") {
      const f = serialAFecha(exp.slice(1));
      if (f !== null && f > maxExpedicion) maxExpedicion = f;
    }
    if (!esRegistroEbc(celdas.get("registro"))) return;
    const clave = `${celdas.get("expediente") ?? ""}|${celdas.get("registro")}`;
    let acc = acumulados.get(clave);
    if (!acc) {
      if (acumulados.size >= MAX_REGISTROS_EBC) throw demasiados();
      acc = { campos: new Map() };
      acumulados.set(clave, acc);
    }
    for (const campo of [...CAMPOS_ESCALARES, "registro", "producto", "marca"] as Campo[]) {
      const c = celdas.get(campo);
      if (c === undefined) continue;
      let conjunto = acc.campos.get(campo);
      if (!conjunto) acc.campos.set(campo, (conjunto = new Set()));
      const tope = campo === "producto" ? MAX_PRODUCTOS_ACUMULADOS : campo === "marca" ? MAX_MARCAS_ACUMULADAS : 8;
      if (conjunto.size >= tope || conjunto.has(c)) continue;
      conjunto.add(c);
      textoTotal += c.length;
      if (textoTotal > MAX_TEXTO_TOTAL) throw fallo("El Excel del INVIMA trae más texto del esperado: no se usa.");
    }
  };

  let filaActual = 0;
  let celdasFila: Array<[string, Crudo]> = [];
  const cerrarActual = (): void => {
    if (filaActual > 0) cerrarFila(filaActual, celdasFila);
    celdasFila = [];
  };
  let buf = "";
  let contador = 0;
  for await (const trozo of trozosTexto(zip, HOJA, topes, presupuesto)) {
    reloj();
    buf += trozo;
    let pos = 0;
    for (;;) {
      const a = buf.indexOf("<c ", pos);
      if (a < 0) {
        pos = Math.max(pos, buf.length - 2);
        break;
      }
      const finEtiqueta = buf.indexOf(">", a);
      if (finEtiqueta < 0 || finEtiqueta - a > MAX_ETIQUETA) {
        if (finEtiqueta >= 0 || buf.length - a > MAX_ETIQUETA) throw formatoInesperado();
        pos = a;
        break;
      }
      const etiqueta = buf.slice(a + 3, finEtiqueta);
      let contenido: string | undefined;
      let siguiente: number;
      if (etiqueta.endsWith("/")) {
        siguiente = finEtiqueta + 1;
      } else {
        const cierre = buf.indexOf("</c>", finEtiqueta);
        const otra = buf.indexOf("<c ", finEtiqueta);
        if (otra >= 0 && (cierre < 0 || otra < cierre)) throw formatoInesperado();
        if (cierre < 0) {
          if (buf.length - a > MAX_PENDIENTE) throw formatoInesperado();
          pos = a;
          break;
        }
        contenido = buf.slice(finEtiqueta + 1, cierre);
        siguiente = cierre + 4;
      }
      pos = siguiente;
      if ((++contador & 4095) === 0) reloj();
      const ref = referencia(atributo(etiqueta, "r"));
      if (ref === null) continue;
      if (ref.fila !== filaActual) {
        cerrarActual();
        filaActual = ref.fila;
      }
      const crudo = crudoDeCelda(atributo(etiqueta, "t"), contenido);
      if (crudo !== null) {
        if (celdasFila.length >= 1000) throw formatoInesperado();
        celdasFila.push([copiar(ref.letra), crudo]);
      }
    }
    buf = buf.slice(pos);
  }
  if (buf.indexOf("<c ") >= 0) throw formatoInesperado();
  cerrarActual();
  if (!encabezadoListo) throw fallo("El Excel del INVIMA no tiene la fila de encabezados esperada.");

  // Pasada 3: resolver solo las cadenas que se usan.
  const necesarios = new Set<number>();
  for (const acc of acumulados.values()) {
    for (const conjunto of acc.campos.values()) for (const c of conjunto) if (c[0] === "s") necesarios.add(Number(c.slice(1)));
  }
  const textos = new Map<number, string>();
  let textoResuelto = 0;
  if (necesarios.size > 0) {
    await recorrerTextos(zip, topes, presupuesto, reloj, (i, t) => {
      if (!necesarios.has(i)) return;
      const corto = t.slice(0, MAX_TEXTO);
      textoResuelto += corto.length;
      if (textoResuelto > MAX_TEXTO_TOTAL) throw fallo("El Excel del INVIMA trae más texto del esperado: no se usa.");
      textos.set(i, corto);
    });
  }
  const resolver = (c: Crudo): string | null => (c[0] === "s" ? limpiar(textos.get(Number(c.slice(1)))) : limpiar(c.slice(1)));
  const resolverFecha = (c: Crudo): string | null => {
    if (c[0] === "n") return serialAFecha(c.slice(1));
    const t = resolver(c);
    return t !== null && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
  };

  const registros: RegistroExcel[] = [];
  let textoSalida = 0;
  for (const acc of acumulados.values()) {
    const valores = (campo: Campo, f: (c: Crudo) => string | null = resolver): string[] =>
      [...new Set([...(acc.campos.get(campo) ?? [])].map(f).filter((x): x is string => x !== null))];
    const primero = (campo: Campo, f?: (c: Crudo) => string | null): string | null => valores(campo, f)[0] ?? null;
    const registro = primero("registro");
    if (registro === null) continue;
    const difieren: string[] = [];
    const etiquetas: Record<string, string> = {
      estado: "estado",
      vencimiento: "fecha de vencimiento",
      grupo: "grupo",
      riesgo: "nivel de riesgo",
      titular: "titular",
      pais: "país del titular",
      modalidad: "modalidad",
    };
    for (const [campo, etiqueta] of Object.entries(etiquetas)) {
      const crudos = acc.campos.get(campo as Campo);
      const distintos = new Set([...(crudos ?? [])].map((c) => (campo === "vencimiento" ? resolverFecha(c) : resolver(c))));
      if (distintos.size > 1) difieren.push(etiqueta);
    }
    const productos = valores("producto");
    const nuevo: RegistroExcel = {
      expediente: primero("expediente"),
      registro,
      estado: primero("estado"),
      fechaVencimiento: primero("vencimiento", resolverFecha),
      grupo: primero("grupo"),
      productos: productos.slice(0, MAX_PRODUCTOS_GUARDADOS),
      totalProductos: productos.length,
      nivelRiesgo: primero("riesgo"),
      marcas: valores("marca").slice(0, MAX_MARCAS_GUARDADAS),
      titular: primero("titular"),
      paisTitular: primero("pais"),
      modalidad: primero("modalidad"),
      difieren,
    };
    for (const v of Object.values(nuevo).flat()) if (typeof v === "string") textoSalida += v.length;
    if (textoSalida > MAX_TEXTO_SALIDA) throw fallo("El Excel del INVIMA trae más texto del esperado: no se usa.");
    registros.push(nuevo);
  }
  return { registros, expedicionMasReciente: maxExpedicion === "" ? null : maxExpedicion };
}
