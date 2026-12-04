import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { chmod, mkdir, open, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ErrorVigia } from "./errores.js";
import { fechaBogota } from "./fechas.js";
import type { Fetch } from "./cliente.js";
import { leerEbcDeXlsx, MAX_REGISTROS_EBC, type ContenidoExcel } from "./xlsx.js";

export const DOMINIO_INVIMA = "www.invima.gov.co";
export const URL_ARCHIVO_EXCEL =
  "https://www.invima.gov.co/invima_website/static/attachments/dispositivos_base_datos_ddmyot/registrossanitariosvigentes_dispositivosmedicosyequiposbiom_C3_A9dicos_a.xlsx";
export const URL_PAGINA_EXCEL = "https://www.invima.gov.co/productos-vigilados/dispositivos-medicos/base-datos-ddmyot";

const VERSION_FORMATO = 2;
const ARCHIVO_CACHE = "excel-ebc.json";
const DIAS_REVALIDACION = 7;
const MAX_CACHE_BYTES = 20_000_000;
const MAX_REDIRECCIONES = 3;

export interface OpcionesExcel {
  fetch?: Fetch;
  /** Carpeta donde queda la caché; por defecto la del usuario según el sistema, más `vigia-mcp`. */
  carpetaCache?: string;
  tiempoLimiteExcelMs?: number;
  maxBytesExcel?: number;
  maxDescomprimidoEntrada?: number;
  maxDescomprimidoTotal?: number;
  /** Tiempo máximo para leer el Excel ya descargado. */
  maxLecturaMs?: number;
}

const texto = z.string().max(2000);
const fechaIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instante = z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);

const RegistroExcelEsquema = z.object({
  expediente: texto.nullable(),
  registro: texto,
  estado: texto.nullable(),
  fechaVencimiento: fechaIso.nullable(),
  grupo: texto.nullable(),
  productos: z.array(texto).max(50),
  totalProductos: z.number().int().min(0).max(1_000_000),
  nivelRiesgo: texto.nullable(),
  marcas: z.array(texto).max(100),
  titular: texto.nullable(),
  paisTitular: texto.nullable(),
  modalidad: texto.nullable(),
  difieren: z.array(texto).max(20),
});

const CacheEsquema = z.object({
  version: z.literal(VERSION_FORMATO),
  descargadoEn: instante,
  revalidadoEn: instante,
  etag: z.string().max(300).nullable(),
  lastModified: z.string().max(100).nullable(),
  publicadoEn: fechaIso.nullable(),
  expedicionMasReciente: fechaIso.nullable(),
  registros: z.array(RegistroExcelEsquema).max(MAX_REGISTROS_EBC),
});
export type CacheExcel = z.infer<typeof CacheEsquema>;

export interface DatosExcel {
  cache: CacheExcel | null;
  advertencias: string[];
}

/** Carpeta de caché del usuario según el sistema, más `vigia-mcp`. */
export function carpetaCachePorDefecto(): string {
  const env = process.env;
  if (process.platform === "darwin") return join(homedir(), "Library", "Caches", "vigia-mcp");
  if (process.platform === "win32") return join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "vigia-mcp");
  return join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "vigia-mcp");
}

async function leerCache(archivo: string): Promise<CacheExcel | null> {
  let gestor;
  try {
    // O_NONBLOCK: una FIFO no cuelga la apertura; O_NOFOLLOW: no se sigue un enlace simbólico.
    gestor = await open(archivo, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
    const info = await gestor.stat();
    if (!info.isFile() || info.size > MAX_CACHE_BYTES) return null;
    const analizado = CacheEsquema.safeParse(JSON.parse(await gestor.readFile("utf8")));
    return analizado.success ? analizado.data : null;
  } catch {
    return null;
  } finally {
    await gestor?.close().catch(() => undefined);
  }
}

async function escribirCache(carpeta: string, archivo: string, cache: CacheExcel): Promise<void> {
  const temporal = `${archivo}.${randomBytes(8).toString("hex")}.tmp`;
  let creado = false;
  try {
    await mkdir(carpeta, { recursive: true, mode: 0o700 });
    // "wx": nunca se escribe sobre un archivo que ya exista (ni se sigue un enlace puesto de antemano).
    const gestor = await open(temporal, "wx", 0o600);
    creado = true;
    try {
      await gestor.writeFile(JSON.stringify(cache));
      await gestor.chmod(0o600);
    } finally {
      await gestor.close();
    }
    await rename(temporal, archivo);
    await chmod(archivo, 0o600).catch(() => undefined);
  } catch {
    // Sin caché la consulta sigue funcionando; la próxima vez se vuelve a descargar.
    if (creado) await unlink(temporal).catch(() => undefined);
  }
}

type Descarga = { tipo: "nuevo"; datos: Buffer; etag: string | null; lastModified: string | null } | { tipo: "sin_cambios" };

async function leerLimitado(respuesta: Response, maxBytes: number): Promise<Buffer> {
  const demasiado = () => new ErrorVigia("respuesta_invalida", "El archivo del INVIMA es demasiado grande.");
  const declarado = Number(respuesta.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > maxBytes) throw demasiado();
  if (!respuesta.body) return Buffer.alloc(0);
  const lector = respuesta.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await lector.cancel().catch(() => undefined);
      throw demasiado();
    }
    partes.push(value);
  }
  return Buffer.concat(partes);
}

async function descargar(opciones: OpcionesExcel, previa: CacheExcel | null): Promise<Descarga> {
  const hacerFetch = opciones.fetch ?? fetch;
  const maxBytes = opciones.maxBytesExcel ?? 60_000_000;
  const headers: Record<string, string> = {
    accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
  if (previa?.etag) headers["if-none-match"] = previa.etag;
  else if (previa?.lastModified) headers["if-modified-since"] = previa.lastModified;
  const senal = AbortSignal.timeout(opciones.tiempoLimiteExcelMs ?? 60_000);
  try {
    let url = new URL(URL_ARCHIVO_EXCEL);
    for (let i = 0; i <= MAX_REDIRECCIONES; i++) {
      if (url.protocol !== "https:" || url.hostname !== DOMINIO_INVIMA) {
        throw new ErrorVigia("fuente_no_disponible", "El INVIMA redirigió a un dominio no permitido.");
      }
      const r = await hacerFetch(url.toString(), { redirect: "manual", signal: senal, headers });
      if (r.status === 304 && previa) {
        await r.body?.cancel().catch(() => undefined);
        return { tipo: "sin_cambios" };
      }
      if (r.status >= 300 && r.status < 400) {
        const destino = r.headers.get("location");
        await r.body?.cancel().catch(() => undefined);
        if (!destino) throw new ErrorVigia("fuente_no_disponible", "El INVIMA respondió con una redirección inválida.");
        url = new URL(destino, url);
        continue;
      }
      if (!r.ok) {
        await r.body?.cancel().catch(() => undefined);
        throw new ErrorVigia("fuente_no_disponible", `El INVIMA respondió con el estado HTTP ${r.status}.`);
      }
      const etag = r.headers.get("etag");
      const lastModified = r.headers.get("last-modified");
      const datos = await leerLimitado(r, maxBytes);
      return { tipo: "nuevo", datos, etag: etag && etag.length <= 300 ? etag : null, lastModified: lastModified && lastModified.length <= 100 ? lastModified : null };
    }
    throw new ErrorVigia("fuente_no_disponible", "El INVIMA redirigió demasiadas veces.");
  } catch (e) {
    if (e instanceof ErrorVigia) throw e;
    throw new ErrorVigia("fuente_no_disponible", "No se pudo descargar el Excel del INVIMA (sin conexión o tiempo agotado).");
  }
}

function fechaPublicacion(lastModified: string | null): string | null {
  if (lastModified === null) return null;
  const d = new Date(lastModified);
  return Number.isNaN(d.getTime()) ? null : fechaBogota(d);
}

async function actualizar(carpeta: string, archivo: string, opciones: OpcionesExcel, previa: CacheExcel | null, ahora: Date): Promise<CacheExcel> {
  const d = await descargar(opciones, previa);
  const marca = ahora.toISOString();
  if (d.tipo === "sin_cambios") {
    const renovada = { ...previa!, revalidadoEn: marca };
    await escribirCache(carpeta, archivo, renovada);
    return renovada;
  }
  let contenido: ContenidoExcel;
  try {
    contenido = await leerEbcDeXlsx(d.datos, {
      maxEntrada: opciones.maxDescomprimidoEntrada ?? 300_000_000,
      maxTotal: opciones.maxDescomprimidoTotal ?? 400_000_000,
      maxMs: opciones.maxLecturaMs,
    });
  } catch (e) {
    if (e instanceof ErrorVigia) throw e;
    throw new ErrorVigia("respuesta_invalida", "No se pudo leer el Excel del INVIMA.");
  }
  const nueva: CacheExcel = {
    version: VERSION_FORMATO,
    descargadoEn: marca,
    revalidadoEn: marca,
    etag: d.etag,
    lastModified: d.lastModified,
    publicadoEn: fechaPublicacion(d.lastModified),
    expedicionMasReciente: contenido.expedicionMasReciente,
    registros: contenido.registros,
  };
  await escribirCache(carpeta, archivo, nueva);
  return nueva;
}

async function obtener(opciones: OpcionesExcel, ahora: Date): Promise<DatosExcel> {
  const carpeta = opciones.carpetaCache ?? carpetaCachePorDefecto();
  const archivo = join(carpeta, ARCHIVO_CACHE);
  const copia = await leerCache(archivo);
  if (copia) {
    const edadMs = ahora.getTime() - new Date(copia.revalidadoEn).getTime();
    if (edadMs >= 0 && edadMs < DIAS_REVALIDACION * 86_400_000) return { cache: copia, advertencias: [] };
  }
  try {
    return { cache: await actualizar(carpeta, archivo, opciones, copia, ahora), advertencias: [] };
  } catch (e) {
    const motivo = e instanceof ErrorVigia ? e.message : "No se pudo consultar el Excel del INVIMA.";
    if (copia) {
      return {
        cache: copia,
        advertencias: [
          `No se pudo actualizar el Excel del INVIMA. ${motivo} Se usa la copia local descargada el ${fechaBogota(new Date(copia.descargadoEn))}` +
            `${copia.publicadoEn ? `, publicada el ${copia.publicadoEn}` : ""}; puede estar desactualizada.`,
        ],
      };
    }
    return {
      cache: null,
      advertencias: [`No se pudo consultar el Excel del INVIMA. ${motivo} Esa fuente no se consultó: el resultado no dice nada sobre ella.`],
    };
  }
}

const enCurso = new Map<string, Promise<DatosExcel>>();

/** Datos de los EBC del Excel del INVIMA, con caché local. Nunca lanza: un fallo se devuelve como advertencia. */
export function obtenerDatosExcel(opciones: OpcionesExcel = {}, ahora: Date = new Date()): Promise<DatosExcel> {
  const clave = opciones.carpetaCache ?? carpetaCachePorDefecto();
  const previa = enCurso.get(clave);
  if (previa) return previa;
  const p = obtener(opciones, ahora)
    .catch(
      (): DatosExcel => ({ cache: null, advertencias: ["No se pudo consultar el Excel del INVIMA. Esa fuente no se consultó: el resultado no dice nada sobre ella."] }),
    )
    .finally(() => enCurso.delete(clave));
  enCurso.set(clave, p);
  return p;
}
