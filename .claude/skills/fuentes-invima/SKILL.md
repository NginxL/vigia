---
name: fuentes-invima
description: "Qué trae cada fuente de datos del INVIMA, sus trampas y cómo consultarla. Usar al consultar, normalizar o interpretar registros sanitarios de dispositivos médicos y equipos biomédicos."
---

# Fuentes del INVIMA

Los hechos medidos, con fecha, están en `docs/FUENTES.md`. Léelo antes de escribir una consulta.

- **Dos fuentes complementarias.** datos.gov.co tiene dispositivos (`DM`) y reactivos, pero casi ningún equipo de tecnología controlada (`EBC`). Esos están en el Excel oficial del INVIMA.
- **No hay columna de modelo.** No prometas búsqueda por modelo.
- **Una fila no es un registro.** Cada registro se repite por producto, marca y rol: agrupa antes de contar o limitar.
- **Compara el número por sus partes** (año, tipo, consecutivo sin ceros, renovación), no como texto.
- **La vigencia tiene dos señales:** `estado_registro` y `fecha_vencimiento`. Pueden contradecirse.

Si la fuente contradice el documento, se vuelve a medir y se corrige el documento en el mismo cambio.
