/** Única función que prepara valores de texto para una consulta SoQL. */
export function escaparSoql(valor: string): string {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(valor)) throw new Error("Carácter no permitido en la consulta");
  return valor
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/'/g, "''");
}
