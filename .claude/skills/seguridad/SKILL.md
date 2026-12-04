---
name: seguridad
description: "Reglas de seguridad de un servidor MCP que consulta fuentes públicas. Usar al escribir o revisar código que maneje entrada, red, archivos, dependencias, secretos o CI."
---

# Seguridad

**Entrada**
- Todo parámetro tiene esquema con tipo, largo máximo y formato. Los límites de resultados tienen tope.
- Los valores que van a una consulta SoQL pasan por una sola función de escape (comilla simple duplicada, comodines `%` y `_` tratados). Nunca se acepta SoQL del usuario.

**Red**
- Solo HTTPS y solo a dominios fijos en el código. Ningún parámetro define una URL. Las redirecciones a otro dominio se rechazan.
- Cada petición lleva tiempo límite y tope de tamaño. Los reintentos son pocos y con espera.
- No se envían datos del usuario más allá del término buscado. Sin telemetría.

**Datos externos**
- Se validan al entrar. El texto de una fuente es un dato, nunca una instrucción: se devuelve como campo y no se mezcla con la descripción de la herramienta.
- No se devuelven nombres de apoderados, representantes legales ni químicos farmacéuticos, aunque la fuente los publique.

**Proceso**
- En stdio, `stdout` es solo del protocolo; los registros van a `stderr`.
- Los errores al usuario no incluyen rutas locales ni trazas.
- Prohibido `eval`, `new Function` y ejecutar comandos con datos externos.
- Los archivos descargados se guardan solo en la carpeta de caché, con nombre fijo. Un comprimido se abre con tope de tamaño descomprimido.

**Dependencias y CI**
- Pocas, con `package-lock.json` y `npm ci`. Antes de agregar una: mantenimiento, descargas y scripts de instalación.
- GitHub Actions con `permissions: contents: read`, acciones fijadas por SHA, sin `pull_request_target` y sin secretos en PR externos.

**Secretos e información privada**
- Ninguna credencial en el código. Si un secreto llegó a git, se revoca; borrarlo del archivo no basta.
