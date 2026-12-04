import { z } from "zod";
import { buscarRegistro, ErrorVigia, type OpcionesBusqueda, type RespuestaBusqueda } from "../core/index.js";

export const NOMBRE = "buscar_registro";

export const DESCRIPCION =
  "Busca un registro sanitario de dispositivo médico o reactivo por su número (por ejemplo INVIMA 2018RD-0004850) " +
  "en el conjunto público del INVIMA publicado en datos.gov.co. Devuelve estado, fecha de vencimiento, productos, marcas y titular (un registro puede cubrir varios productos). " +
  "No busca por nombre ni por modelo. No incluye casi ningún equipo biomédico de tecnología controlada (EBC). " +
  "Que no aparezca no significa que no tenga registro: confirma en la consulta oficial del INVIMA.";

export const esquemaEntrada = z.strictObject({
  numero: z.string().min(5).max(40).describe("Número de registro sanitario, con o sin 'INVIMA' y con o sin renovación (R1, R2)."),
});

export const URL_CONSULTA_OFICIAL = "https://www.invima.gov.co/consulta-registros-sanitarios";

export interface Respuesta {
  texto: string;
  esError: boolean;
}

function sinResultados(r: RespuestaBusqueda): string {
  const lineas = [
    `No se encontró el registro "${r.consulta.numero}" en esta fuente (datos abiertos del INVIMA en datos.gov.co).`,
    "Eso no significa que el producto no tenga registro: la fuente no está completa.",
    "Además, el número de un registro puede cambiar al renovarse; si tienes un número anterior, confirma el actual en la consulta oficial.",
    `Confirma en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
  ];
  if (r.consulta.partes.tipo === "EBC") {
    lineas.push("Esta fuente casi no incluye equipos biomédicos de tecnología controlada (EBC).");
  }
  return lineas.join("\n");
}

export function formatear(r: RespuestaBusqueda): string {
  const cabecera = [
    r.resultados.length === 0 ? sinResultados(r) : `Resultados: ${r.resultados.length}.`,
    `Fuente: ${r.fuente.nombre}. ${r.fuente.url}`,
    `Fecha de corte de los datos: ${r.fuente.fechaCorte ?? "desconocida"}.`,
  ];
  if (r.advertencias.length > 0) cabecera.push(...r.advertencias.map((a) => `Advertencia: ${a}`));
  if (r.resultados.length === 0) return cabecera.join("\n");
  // Los textos de la fuente van como datos JSON, nunca como instrucciones.
  return `${cabecera.join("\n")}\n\nDatos (JSON, texto de la fuente sin verificar):\n${JSON.stringify(r.resultados, null, 2)}`;
}

export async function ejecutar(entrada: unknown, opciones: OpcionesBusqueda = {}): Promise<Respuesta> {
  const analizada = esquemaEntrada.safeParse(entrada);
  if (!analizada.success) {
    return { texto: "Entrada inválida: se espera { numero: texto de 5 a 40 caracteres }.", esError: true };
  }
  try {
    return { texto: formatear(await buscarRegistro(analizada.data.numero, opciones)), esError: false };
  } catch (e) {
    if (e instanceof ErrorVigia) {
      const extra = e.codigo === "formato_invalido" ? "" : ` Intenta de nuevo o consulta ${URL_CONSULTA_OFICIAL}`;
      return { texto: `${e.message}${extra}`, esError: true };
    }
    console.error("Error inesperado en buscar_registro");
    return { texto: `Error inesperado. Consulta ${URL_CONSULTA_OFICIAL}`, esError: true };
  }
}
