import { consultarSoql, obtenerFechaCorte, type FilaDatos, type OpcionesCliente, URL_CONJUNTO } from "./cliente.js";
import { ErrorVigia } from "./errores.js";
import { fechaBogota, normalizarFecha } from "./fechas.js";
import { analizarRegistro, igualesPartes, type PartesRegistro } from "./registro.js";
import { escaparSoql } from "./soql.js";

const URL_CONSULTA_OFICIAL = "https://www.invima.gov.co/consulta-registros-sanitarios";

export const LIMITE_FILAS = 1000;
export const MAX_PRODUCTOS = 50;

export interface ResultadoRegistro {
  expediente: string | null;
  registro: string | null;
  partes: PartesRegistro;
  estado: string | null;
  fechaVencimiento: string | null;
  grupo: string | null;
  productos: string[];
  nivelRiesgo: string | null;
  marcas: string[];
  titular: string | null;
  paisTitular: string | null;
  modalidad: string | null;
  advertencias: string[];
}

export interface RespuestaBusqueda {
  consulta: { numero: string; partes: PartesRegistro };
  resultados: ResultadoRegistro[];
  advertencias: string[];
  fuente: { nombre: string; url: string; fechaCorte: string | null };
}

export interface OpcionesBusqueda extends OpcionesCliente {
  hoy?: () => Date;
}

const COLUMNAS =
  "expediente, registro_sanitario, estado_registro, fecha_vencimiento, grupo, prodcuto, marca, nivel_riesgo, titular, pais_titular, modalidad";

function valor(v: string | undefined): string | null {
  if (v === undefined) return null;
  const t = v.trim();
  return t === "" || t.toLowerCase() === "null" ? null : t;
}

const RIESGOS: Record<string, string> = { I: "I", II: "II", IIA: "IIa", IIB: "IIb", III: "III" };

function construirConsultaCandidatos(p: PartesRegistro): string {
  const anio = escaparSoql(String(p.anio));
  const tipo = escaparSoql(p.tipo);
  const consecutivo = escaparSoql(p.consecutivo);
  return (
    `select distinct registro_sanitario where registro_sanitario like '%${anio}%' ` +
    `and upper(registro_sanitario) like '%${tipo}%' and registro_sanitario like '%${consecutivo}%' ` +
    `order by registro_sanitario limit ${LIMITE_FILAS}`
  );
}

function construirConsultaDetalle(registros: string[]): string {
  const lista = registros.map((r) => `'${escaparSoql(r)}'`).join(", ");
  return `select distinct ${COLUMNAS} where registro_sanitario in (${lista}) order by registro_sanitario limit ${LIMITE_FILAS}`;
}

function esVigente(estado: string | null): boolean | null {
  if (estado === null) return null;
  return estado.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase() === "vigente";
}

function enTramiteDeRenovacion(estado: string | null): boolean {
  if (estado === null) return false;
  return estado.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().startsWith("en tramite renov");
}

const MAX_OTRAS_RENOVACIONES = 10;

export async function buscarRegistro(numero: string, opciones: OpcionesBusqueda = {}): Promise<RespuestaBusqueda> {
  const partes = analizarRegistro(numero);
  if (!partes) {
    throw new ErrorVigia(
      "formato_invalido",
      "No reconozco ese formato de registro. Ejemplos: INVIMA 2018RD-0004850, 2016DM-0015256, INVIMA2005V-001272 R1. " +
        "Los registros sin año (por ejemplo INVIMA V-004111) no están soportados por ahora. " +
        `Puedes consultarlo en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
    );
  }
  const hoy = fechaBogota((opciones.hoy ?? (() => new Date()))());
  const [candidatos, fechaCorte] = await Promise.all([
    consultarSoql(construirConsultaCandidatos(partes), opciones),
    obtenerFechaCorte(opciones),
  ]);

  const advertencias: string[] = [];
  if (fechaCorte === null) {
    advertencias.push("No se pudo obtener la fecha de corte de los datos.");
  }
  if (candidatos.length >= LIMITE_FILAS) {
    advertencias.push(
      `Se alcanzó el límite de ${LIMITE_FILAS} números candidatos; pueden faltar registros. Escribe el número completo, con año y tipo.`,
    );
  }

  const exactos: string[] = [];
  const otrasRenovaciones: string[] = [];
  let sinAnalizar = 0;
  for (const c of candidatos) {
    const reg = valor(c.registro_sanitario);
    const p = reg ? analizarRegistro(reg) : null;
    if (!reg || !p) {
      sinAnalizar++;
      continue;
    }
    if (!igualesPartes(p, partes, partes.renovacion === null)) {
      if (igualesPartes(p, partes, true) && !otrasRenovaciones.includes(reg)) otrasRenovaciones.push(reg);
      continue;
    }
    try {
      escaparSoql(reg);
      if (!exactos.includes(reg)) exactos.push(reg);
    } catch {
      sinAnalizar++;
    }
  }
  if (sinAnalizar > 0) {
    advertencias.push(
      `${sinAnalizar} número(s) candidato(s) de la fuente tenían un formato no reconocido y se omitieron; podrían corresponder a lo buscado.`,
    );
  }

  if (otrasRenovaciones.length > 0) {
    const mostrados = otrasRenovaciones.slice(0, MAX_OTRAS_RENOVACIONES);
    const resto = otrasRenovaciones.length - mostrados.length;
    advertencias.push(
      `La fuente tiene registros con el mismo año, tipo y consecutivo pero otra renovación: ${mostrados.join(", ")}${resto > 0 ? ` y ${resto} más` : ""}. ` +
        `No se afirma que sean el mismo registro que ${numero.trim()}; confirma en la consulta oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
    );
  }

  let filas: FilaDatos[] = [];
  if (exactos.length > 0) {
    filas = await consultarSoql(construirConsultaDetalle(exactos), opciones);
    if (filas.length >= LIMITE_FILAS) {
      advertencias.push(
        `Se alcanzó el límite de ${LIMITE_FILAS} filas al reunir productos y marcas; pueden faltar productos o marcas de algún registro.`,
      );
    }
  }

  const grupos = new Map<string, FilaDatos[]>();
  for (const fila of filas) {
    const reg = valor(fila.registro_sanitario);
    if (!reg) continue;
    const p = analizarRegistro(reg);
    if (!p || !igualesPartes(p, partes, partes.renovacion === null)) continue;
    const clave = `${valor(fila.expediente) ?? ""}|${reg}`;
    const lista = grupos.get(clave);
    if (lista) lista.push(fila);
    else grupos.set(clave, [fila]);
  }

  const resultados: ResultadoRegistro[] = [];
  for (const lista of grupos.values()) {
    const primera = lista[0];
    if (!primera) continue;
    const reg = valor(primera.registro_sanitario);
    const partesFila = reg ? analizarRegistro(reg) : null;
    if (!partesFila) continue;
    const adv: string[] = [];
    const distintos: Array<[string, (f: FilaDatos) => string | null]> = [
      ["estado", (f) => valor(f.estado_registro)],
      ["fecha de vencimiento", (f) => valor(f.fecha_vencimiento)],
      ["grupo", (f) => valor(f.grupo)],
      ["nivel de riesgo", (f) => valor(f.nivel_riesgo)],
      ["titular", (f) => valor(f.titular)],
      ["país del titular", (f) => valor(f.pais_titular)],
      ["modalidad", (f) => valor(f.modalidad)],
    ];
    const difieren = distintos.filter(([, leer]) => new Set(lista.map(leer)).size > 1).map(([nombre]) => nombre);
    if (difieren.length > 0) {
      adv.push(`Las filas de este registro difieren en: ${difieren.join(", ")}. Se muestra el valor de la primera fila.`);
    }
    const estado = valor(primera.estado_registro);
    const fecha = normalizarFecha(valor(primera.fecha_vencimiento));
    if (fecha.centinela) adv.push("La fecha de vencimiento de la fuente es un valor de relleno, no una fecha real; se omite.");
    if (fecha.invalida) adv.push("La fecha de vencimiento de la fuente tiene un formato no reconocido; se omite.");
    const vigente = esVigente(estado);
    if (vigente === true && fecha.fecha !== null && fecha.fecha < hoy) {
      adv.push(
        `El estado dice "Vigente" pero la fecha de vencimiento (${fecha.fecha}) ya pasó. El estado manda para saber si está vigente; confirma en la consulta oficial del INVIMA.`,
      );
    }
    if (vigente === false && fecha.fecha !== null && fecha.fecha >= hoy) {
      adv.push(
        `El estado es "${estado}" aunque la fecha de vencimiento (${fecha.fecha}) es futura. La fecha sola no indica vigencia: el estado manda.`,
      );
    }
    if (enTramiteDeRenovacion(estado) && fecha.fecha !== null && fecha.fecha < hoy) {
      adv.push(
        `La fecha de vencimiento (${fecha.fecha}) ya pasó y la fuente muestra el estado "${estado}". No se afirma si está vigente o vencido; consulta la fuente oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
      );
    }
    const riesgo = valor(primera.nivel_riesgo);
    const productos = [...new Set(lista.map((f) => valor(f.prodcuto)).filter((m): m is string => m !== null))];
    if (productos.length > MAX_PRODUCTOS) {
      adv.push(`Este registro tiene ${productos.length} productos; se muestran los primeros ${MAX_PRODUCTOS}.`);
      productos.length = MAX_PRODUCTOS;
    }
    const marcas = [...new Set(lista.map((f) => valor(f.marca)).filter((m): m is string => m !== null))];
    resultados.push({
      expediente: valor(primera.expediente),
      registro: reg,
      partes: partesFila,
      estado,
      fechaVencimiento: fecha.fecha,
      grupo: valor(primera.grupo),
      productos,
      nivelRiesgo: riesgo === null ? null : (RIESGOS[riesgo.toUpperCase()] ?? riesgo),
      marcas,
      titular: valor(primera.titular),
      paisTitular: valor(primera.pais_titular),
      modalidad: valor(primera.modalidad),
      advertencias: adv,
    });
  }

  return {
    consulta: { numero, partes },
    resultados,
    advertencias,
    fuente: {
      nombre: "INVIMA, registros sanitarios de dispositivos médicos y otras tecnologías, vía datos.gov.co (CC BY-SA 4.0)",
      url: URL_CONJUNTO,
      fechaCorte,
    },
  };
}
