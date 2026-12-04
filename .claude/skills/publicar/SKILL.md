---
name: publicar
description: "Lista de control antes de subir a GitHub, hacer público el repositorio o publicar en npm."
disable-model-invocation: true
argument-hint: "[github | publico | npm]"
---

# Publicar: $ARGUMENTS

Muestra el resultado de cada paso y no sigas si uno falla.

**Siempre**
1. `git status` limpio y `npm run verificar` en verde.
2. `npm run privacidad -- --historial`: revisa todo el historial y los autores.
3. Muestra la lista de archivos que van a salir y espera el sí del dueño.

**Hacer público el repositorio**, además:
4. `auditor-seguridad` responde SE PUEDE PUBLICAR.
5. En GitHub: alertas de secretos, Dependabot, reporte privado de vulnerabilidades y protección de `main`.
6. Recuerda al dueño que lo público puede quedar copiado aunque después se borre.

**npm**, además:
7. `npm pack --dry-run`: solo `dist/`, README, LICENSE y `package.json`.
8. Quitar `"private": true`, con la versión y los cambios acordados. El dueño ejecuta `npm publish`.
