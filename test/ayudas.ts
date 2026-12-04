import type { Fetch } from "../src/core/index.js";

export type Ruta = (url: URL) => Response | Promise<Response>;

export function json(cuerpo: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" }, ...init });
}

/** fetch falso: nunca toca la red. `rutas` decide la respuesta según la URL. */
export function fetchFalso(rutas: { datos?: Ruta; metadatos?: Ruta }): Fetch & { llamadas: string[] } {
  const llamadas: string[] = [];
  const f = (async (url: string) => {
    llamadas.push(url);
    const u = new URL(url);
    if (u.pathname.startsWith("/api/views/")) {
      return rutas.metadatos ? rutas.metadatos(u) : json({ rowsUpdatedAt: 1794832189 });
    }
    return rutas.datos ? rutas.datos(u) : json([]);
  }) as Fetch & { llamadas: string[] };
  f.llamadas = llamadas;
  return f;
}

export function fila(extra: Record<string, string> = {}): Record<string, string> {
  return {
    expediente: "90000001",
    registro_sanitario: "INVIMA 2099DM-0001234",
    estado_registro: "Vigente",
    fecha_vencimiento: "2099-01-15T00:00:00.000",
    grupo: "MEDICO QUIRURGICOS",
    prodcuto: "EQUIPO DE EJEMPLO",
    marca: "MARCA UNO",
    nivel_riesgo: "IIA",
    titular: "EMPRESA DE EJEMPLO S.A.S.",
    pais_titular: "COLOMBIA",
    modalidad: "IMPORTAR Y VENDER",
    ...extra,
  };
}

export const HOY = () => new Date("2026-12-04T15:00:00Z");
