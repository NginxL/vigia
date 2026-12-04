---
name: nueva-herramienta
description: "Pasos para crear o cambiar una herramienta MCP de Vigía: contrato, core, registro, pruebas y documentación. Usar cuando se agregue o modifique una herramienta."
argument-hint: "[nombre de la herramienta]"
---

# Nueva herramienta MCP

1. **Justifícala.** Escribe la pregunta real que responde. Si una herramienta existente la responde con un parámetro más, no crees otra.
2. **Lógica en `src/core/`**, sin dependencias de MCP y con la red inyectable para probarla.
3. **Registro en `src/mcp/`.** Nombre en `snake_case` y en español. La descripción dice cuándo usarla, cuándo no y qué no cubre. Se marca como de solo lectura.
4. **Respuesta:** resultado, fuente con enlace, fecha de corte y advertencias. Acotada: si se cortó, dice cuántos faltan o cómo afinar la búsqueda.
5. **Pruebas sin red:** caso normal, sin resultados, formato raro, fuente caída y entrada maliciosa.
6. **Comprobación real:** una consulta contra la fuente, anotada en el cierre.
7. **README** en español e inglés, en el mismo cambio.
