export type CodigoError = "formato_invalido" | "fuente_no_disponible" | "respuesta_invalida";

/** Error cuyo mensaje es seguro de mostrar al usuario: sin rutas ni trazas. */
export class ErrorVigia extends Error {
  constructor(
    readonly codigo: CodigoError,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorVigia";
  }
}
