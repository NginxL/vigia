# Contribuir

Gracias por querer ayudar. No hace falta ser programador experto: si trabajas con equipos biomédicos, tu ojo para los datos vale mucho.

## Formas de ayudar

- Reportar un registro cuyo resultado se vea raro (formato del número, estado, fechas). Incluye el número y qué esperabas; no pegues datos privados.
- Aportar formatos de número de registro que no se reconozcan.
- Corregir o ampliar la documentación en `docs/`.
- Proponer una herramienta nueva: abre antes una conversación y cuenta qué pregunta real responde.

## Preparar el entorno

Requiere Node 20 o superior.

```sh
npm ci
npm run ganchos    # instala las revisiones de git en .git/hooks (opcional, recomendado)
npm run verificar  # privacidad, tipos, compilación y pruebas
```

## Reglas del proyecto

- Todo lo que entra a git es público, también el historial. No incluyas credenciales, datos de clientes, inventarios, nombres de personas, correos ni rutas locales. `npm run privacidad` lo revisa.
- Un resultado vacío nunca debe leerse como "no tiene registro".
- Cada respuesta cita su fuente y la fecha de corte.
- Las pruebas no usan la red y llevan datos de ejemplo inventados.
- Un tema por cambio. El código, los nombres y los comentarios van en español.
- Los ganchos se copian a `.git/hooks` y no leen nada del árbol de trabajo. Vuelve a correr `npm run ganchos` cuando cambien `tools/ganchos/` o `tools/privacidad.mjs`. No uses `core.hooksPath` hacia una carpeta del repositorio.
- Los ganchos usan el correo noreply de GitHub; configúralo con `git config user.email`.
