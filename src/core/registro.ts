export interface PartesRegistro {
  anio: number;
  tipo: string;
  consecutivo: string;
  renovacion: number | null;
}

const GUIONES_UNICODE = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;
const RENOVACION = String.raw`(?:[\s*-]*R\s*-?\s*(\d{1,3}))?`;
const CON_PREFIJO_DE_ANIO = new RegExp(String.raw`^(?:INVIMA\s*)?(\d{4})\s*([A-Z]{1,4})\s*-*\s*(\d{1,10})${RENOVACION}$`);
const CON_TIPO_ANTES = new RegExp(String.raw`^(?:INVIMA\s*)?([A-Z]{1,4})\s*(\d{4})\s*-+\s*(\d{1,10})${RENOVACION}$`);

export function analizarRegistro(texto: string): PartesRegistro | null {
  const limpio = texto.replace(GUIONES_UNICODE, "-").trim().toUpperCase();
  if (limpio.length === 0 || limpio.length > 40) return null;
  let anio: string | undefined;
  let tipo: string | undefined;
  let consecutivo: string | undefined;
  let renovacion: string | undefined;
  const a = CON_PREFIJO_DE_ANIO.exec(limpio);
  if (a) {
    [, anio, tipo, consecutivo, renovacion] = a;
  } else {
    const b = CON_TIPO_ANTES.exec(limpio);
    if (!b) return null;
    [, tipo, anio, consecutivo, renovacion] = b;
  }
  if (!anio || !tipo || !consecutivo) return null;
  return {
    anio: Number(anio),
    tipo,
    consecutivo: consecutivo.replace(/^0+(?=\d)/, ""),
    renovacion: renovacion === undefined ? null : Number(renovacion),
  };
}

export function igualesPartes(a: PartesRegistro, b: PartesRegistro, ignorarRenovacion: boolean): boolean {
  return (
    a.anio === b.anio &&
    a.tipo === b.tipo &&
    a.consecutivo === b.consecutivo &&
    (ignorarRenovacion || a.renovacion === b.renovacion)
  );
}
