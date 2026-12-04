import { createInflateRaw } from "node:zlib";
import { ErrorVigia } from "./errores.js";

const FIRMA_EOCD = 0x06054b50;
const FIRMA_DIRECTORIO = 0x02014b50;
const FIRMA_LOCAL = 0x04034b50;
const MAX_ENTRADAS = 1000;

function invalido(): ErrorVigia {
  return new ErrorVigia("respuesta_invalida", "El archivo descargado no es un Excel válido.");
}

interface EntradaZip {
  metodo: number;
  tamComprimido: number;
  tamReal: number;
  offsetLocal: number;
}

export interface Presupuesto {
  usado: number;
  max: number;
}

export interface Zip {
  datos: Buffer;
  entradas: Map<string, EntradaZip>;
  finDatos: number;
}

/** Lee el directorio central de un ZIP validando firmas, desplazamientos y métodos. No admite ZIP64 ni cifrado. */
export function abrirZip(datos: Buffer): Zip {
  const n = datos.length;
  if (n < 22) throw invalido();
  let eocd = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 0xffff); i--) {
    if (datos.readUInt32LE(i) === FIRMA_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw invalido();
  const disco = datos.readUInt16LE(eocd + 4);
  const discoDir = datos.readUInt16LE(eocd + 6);
  const enDisco = datos.readUInt16LE(eocd + 8);
  const total = datos.readUInt16LE(eocd + 10);
  const tamDir = datos.readUInt32LE(eocd + 12);
  const offsetDir = datos.readUInt32LE(eocd + 16);
  if (disco !== 0 || discoDir !== 0 || enDisco !== total || total === 0xffff || tamDir === 0xffffffff || offsetDir === 0xffffffff) {
    throw invalido();
  }
  if (total > MAX_ENTRADAS || offsetDir + tamDir > eocd) throw invalido();

  const entradas = new Map<string, EntradaZip>();
  let p = offsetDir;
  const finDir = offsetDir + tamDir;
  for (let i = 0; i < total; i++) {
    if (p + 46 > finDir || datos.readUInt32LE(p) !== FIRMA_DIRECTORIO) throw invalido();
    const flags = datos.readUInt16LE(p + 8);
    const metodo = datos.readUInt16LE(p + 10);
    const tamComprimido = datos.readUInt32LE(p + 20);
    const tamReal = datos.readUInt32LE(p + 24);
    const lNombre = datos.readUInt16LE(p + 28);
    const lExtra = datos.readUInt16LE(p + 30);
    const lComentario = datos.readUInt16LE(p + 32);
    const offsetLocal = datos.readUInt32LE(p + 42);
    const siguiente = p + 46 + lNombre + lExtra + lComentario;
    if (siguiente > finDir) throw invalido();
    if (tamComprimido === 0xffffffff || tamReal === 0xffffffff || offsetLocal === 0xffffffff) throw invalido();
    const nombre = datos.toString("utf8", p + 46, p + 46 + lNombre);
    if (entradas.has(nombre)) throw invalido();
    // Se guardan todas; solo se pueden abrir las de método 0 o 8 y sin cifrar (se comprueba al abrir).
    entradas.set(nombre, { metodo: flags & 1 ? -1 : metodo, tamComprimido, tamReal, offsetLocal });
    p = siguiente;
  }
  return { datos, entradas, finDatos: offsetDir };
}

/** Devuelve, por trozos, el contenido de una entrada con tope por entrada y total (presupuesto compartido). */
export async function* leerEntrada(zip: Zip, nombre: string, topeEntrada: number, presupuesto: Presupuesto): AsyncGenerator<Buffer> {
  const e = zip.entradas.get(nombre);
  if (!e || (e.metodo !== 0 && e.metodo !== 8)) throw invalido();
  if (e.tamReal > topeEntrada) throw new ErrorVigia("respuesta_invalida", "El archivo descargado se descomprime a un tamaño excesivo.");
  const d = zip.datos;
  const o = e.offsetLocal;
  if (o + 30 > zip.finDatos || d.readUInt32LE(o) !== FIRMA_LOCAL) throw invalido();
  const inicio = o + 30 + d.readUInt16LE(o + 26) + d.readUInt16LE(o + 28);
  const fin = inicio + e.tamComprimido;
  if (fin > zip.finDatos) throw invalido();
  const crudo = d.subarray(inicio, fin);

  let entregado = 0;
  const contar = (trozo: Buffer): void => {
    entregado += trozo.length;
    presupuesto.usado += trozo.length;
    if (entregado > e.tamReal || entregado > topeEntrada || presupuesto.usado > presupuesto.max) {
      throw new ErrorVigia("respuesta_invalida", "El archivo descargado se descomprime a un tamaño excesivo.");
    }
  };

  if (e.metodo === 0) {
    if (e.tamComprimido !== e.tamReal) throw invalido();
    contar(crudo);
    yield crudo;
    return;
  }
  const inflador = createInflateRaw();
  try {
    inflador.end(crudo);
    for await (const trozo of inflador) {
      contar(trozo as Buffer);
      yield trozo as Buffer;
    }
  } catch (err) {
    if (err instanceof ErrorVigia) throw err;
    throw invalido();
  } finally {
    inflador.destroy();
  }
  if (entregado !== e.tamReal) throw invalido();
}
