import { deflateRawSync } from "node:zlib";

/** Serial de Excel de una fecha AAAA-MM-DD. */
export function serial(fecha: string): number {
  return (Date.parse(`${fecha}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

export const ENCABEZADOS = [
  "EXPEDIENTE", "REGISTRO_SANITARIO", "ESTADO_REGISTRO", "FECHA_VENCIMIENTO", "FECHA_EXPEDICION", "GRUPO", "PRODUCTO", "MARCA",
  "NIVEL_RIESGO", "TITULAR", "PAIS_TITULAR", "MODALIDAD", "NOMBRE_ROL", "ROL",
];

export type FilaXlsx = Record<string, string | number | undefined>;

export function filaEbc(extra: FilaXlsx = {}): FilaXlsx {
  return {
    EXPEDIENTE: 8000001,
    REGISTRO_SANITARIO: "INVIMA 2099EBC-0000123-R1",
    ESTADO_REGISTRO: "Vigente",
    FECHA_VENCIMIENTO: serial("2099-01-15"),
    FECHA_EXPEDICION: serial("2024-03-10"),
    GRUPO: "EQUIPOS BIOMÉDICOS",
    PRODUCTO: "MONITOR DE PACIENTE & ACCESORIOS <A>",
    MARCA: "MARCA UNO",
    NIVEL_RIESGO: "IIA",
    TITULAR: "INGENIERÍA MÉDICA ÑANDÚ S.A.S.",
    PAIS_TITULAR: "COLOMBIA",
    MODALIDAD: "IMPORTAR Y VENDER",
    NOMBRE_ROL: "PERSONA DE EJEMPLO PRIVADA",
    ROL: "APODERADO",
    ...extra,
  };
}

export function filaDm(extra: FilaXlsx = {}): FilaXlsx {
  return filaEbc({ EXPEDIENTE: 8000002, REGISTRO_SANITARIO: "INVIMA 2099DM-0001234", FECHA_EXPEDICION: serial("2025-10-01"), ...extra });
}

function letra(i: number): string {
  return String.fromCharCode(65 + i);
}

function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export interface OpcionesXlsx {
  encabezados?: string[];
  filas: FilaXlsx[];
  /** Filas vacías al final, como la hoja real. */
  vacias?: number;
}

export function xmlXlsx(o: OpcionesXlsx): { hoja: string; textos: string } {
  const encabezados = o.encabezados ?? ENCABEZADOS;
  const textos: string[] = [];
  const indice = new Map<string, number>();
  const cadena = (t: string): number => {
    let i = indice.get(t);
    if (i === undefined) {
      i = textos.length;
      textos.push(t);
      indice.set(t, i);
    }
    return i;
  };
  const filasXml: string[] = [];
  filasXml.push(
    `<row r="1">${encabezados.map((h, i) => `<c r="${letra(i)}1" t="s"><v>${cadena(h)}</v></c>`).join("")}</row>`,
  );
  o.filas.forEach((f, n) => {
    const r = n + 2;
    const celdas = encabezados.map((h, i) => {
      const v = f[h];
      if (v === undefined) return `<c r="${letra(i)}${r}"/>`;
      return typeof v === "number" ? `<c r="${letra(i)}${r}"><v>${v}</v></c>` : `<c r="${letra(i)}${r}" t="s"><v>${cadena(v)}</v></c>`;
    });
    filasXml.push(`<row r="${r}">${celdas.join("")}</row>`);
  });
  for (let k = 0; k < (o.vacias ?? 3); k++) filasXml.push(`<row r="${o.filas.length + 2 + k}" hidden="1"/>`);
  const hoja = `<?xml version="1.0" encoding="UTF-8"?><worksheet><cols><col min="1" max="1"/></cols><sheetData>${filasXml.join("")}</sheetData></worksheet>`;
  const si = textos.map((t) => `<si><t>${escapar(t)}</t></si>`).join("");
  return { hoja, textos: `<?xml version="1.0" encoding="UTF-8"?><sst count="${textos.length}" uniqueCount="${textos.length}">${si}</sst>` };
}

export interface EntradaZip {
  nombre: string;
  datos: Buffer;
  metodo?: 0 | 8 | number;
  /** Tamaño real declarado; por defecto el verdadero. */
  tamReal?: number;
}

/** ZIP mínimo para pruebas (sin CRC: el lector no lo usa). */
export function crearZip(entradas: EntradaZip[]): Buffer {
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let offset = 0;
  for (const e of entradas) {
    const metodo = e.metodo ?? 8;
    const comprimido = metodo === 8 ? deflateRawSync(e.datos) : e.datos;
    const nombre = Buffer.from(e.nombre, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(e.tamReal ?? e.datos.length, 22);
    local.writeUInt16LE(nombre.length, 26);
    locales.push(local, nombre, comprimido);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(metodo, 10);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(e.tamReal ?? e.datos.length, 24);
    central.writeUInt16LE(nombre.length, 28);
    central.writeUInt32LE(offset, 42);
    centrales.push(central, nombre);
    offset += 30 + nombre.length + comprimido.length;
  }
  const dir = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(entradas.length, 8);
  fin.writeUInt16LE(entradas.length, 10);
  fin.writeUInt32LE(dir.length, 12);
  fin.writeUInt32LE(offset, 16);
  return Buffer.concat([...locales, dir, fin]);
}

export function crearXlsx(o: OpcionesXlsx, cambios: { hoja?: Partial<EntradaZip>; textos?: Partial<EntradaZip> } = {}): Buffer {
  const { hoja, textos } = xmlXlsx(o);
  return crearZip([
    { nombre: "xl/worksheets/sheet1.xml", datos: Buffer.from(hoja), ...cambios.hoja },
    { nombre: "xl/sharedStrings.xml", datos: Buffer.from(textos), ...cambios.textos },
  ]);
}
