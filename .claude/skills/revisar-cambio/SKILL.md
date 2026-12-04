---
name: revisar-cambio
description: "Revisa los cambios pendientes con un agente que no los escribió. Usar antes de cada commit."
argument-hint: "[archivos, opcional]"
context: fork
agent: revisor
---

# Revisar el cambio pendiente

Alcance: `$ARGUMENTS`. Si está vacío, todo lo pendiente: `git status --short`, `git diff HEAD` y los archivos nuevos sin seguimiento.

1. Corre `npm run verificar`. Si falla, es BLOQUEANTE.
2. Contra `CLAUDE.md`:
   - ¿Una respuesta vacía podría leerse como "no tiene registro"?
   - ¿Cada respuesta cita fuente y fecha de corte?
   - ¿Hay normas, cifras o enlaces sin verificar?
   - ¿`src/core/` importa algo de MCP?
   - ¿Entró algo privado, o un archivo fuera de su lugar?
3. Errores: formatos de registro poco comunes, campos con el texto `"null"`, fechas imposibles, respuesta lenta o caída de la fuente, resultados cortados por el límite.
4. Pruebas: ¿alguna falla si se quita el cambio? ¿Se debilitó alguna?
5. Si toca entrada, red, archivos, dependencias o CI, aplica `.claude/skills/seguridad/SKILL.md`.

Reporta con el formato del agente revisor.
