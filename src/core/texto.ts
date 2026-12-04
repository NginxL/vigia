/**
 * Prepara un texto externo para citarlo en una frase: sin controles ni saltos de línea, con los
 * espacios colapsados y recortado. Es la única función para esto; así un valor de la fuente no
 * puede escapar de su línea ni verse como una instrucción.
 */
export function citar(valor: string | null | undefined, max = 60): string {
  if (valor === null || valor === undefined) return "sin dato";
  const limpio = valor.replace(/[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, " ").trim();
  if (limpio === "") return "sin dato";
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

/** Igual que `citar`, pero para campos de datos: conserva el vacío como null. */
export function campo(valor: string | null | undefined, max = 300): string | null {
  const t = citar(valor, max);
  return t === "sin dato" && (valor === null || valor === undefined || valor.trim() === "") ? null : t;
}
