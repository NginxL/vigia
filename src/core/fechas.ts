const FORMATO_BOGOTA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** AAAA-MM-DD según la hora de Colombia. */
export function fechaBogota(instante: Date): string {
  return FORMATO_BOGOTA.format(instante);
}

/** Convierte la fecha de la fuente a AAAA-MM-DD; null si es vacía, rara o centinela (año <= 1900 o >= 3000). */
export function normalizarFecha(valor: string | null): { fecha: string | null; centinela: boolean; invalida: boolean } {
  if (valor === null) return { fecha: null, centinela: false, invalida: false };
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(valor);
  if (!m) return { fecha: null, centinela: false, invalida: true };
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return { fecha: null, centinela: false, invalida: true };
  if (anio <= 1900 || anio >= 3000) return { fecha: null, centinela: true, invalida: false };
  return { fecha: `${m[1]}-${m[2]}-${m[3]}`, centinela: false, invalida: false };
}
