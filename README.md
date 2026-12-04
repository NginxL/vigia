# Vigía

Servidor MCP abierto para consultar registros sanitarios públicos del INVIMA (Colombia) desde un asistente de IA.

Idioma: español | [English](README.en.md)

## Qué es

Un servidor MCP por stdio con una herramienta, `buscar_registro`, que busca un registro sanitario de dispositivo médico o reactivo por su número (por ejemplo `INVIMA 2018RD-0004850`) en los datos abiertos del INVIMA publicados en datos.gov.co. Responde con estado, fecha de vencimiento, productos, marcas y titular, y siempre cita la fuente y la fecha de corte de los datos.

## Qué no es

- No es un producto oficial del INVIMA ni está afiliado a la entidad.
- No da asesoría regulatoria. Para decisiones que dependan de un registro, confirma en la [consulta oficial](https://www.invima.gov.co/consulta-registros-sanitarios).
- Que un registro no aparezca no significa que no exista: la fuente no está completa.

## Estado

Versión temprana (0.0.0). Tiene una sola herramienta y todavía no está publicado en npm: se instala desde el código.

## Instalación desde el código

Requiere Node 20 o superior.

```sh
git clone https://github.com/hiperjov60/vigia.git
cd vigia
npm ci
npm run build
claude mcp add vigia -- node /ruta/al/proyecto/dist/mcp/servidor.js
```

Cambia `/ruta/al/proyecto` por la ruta donde está este código. Para otros clientes MCP, el comando es `node dist/mcp/servidor.js` (transporte stdio).

## Cobertura y límites de los datos

- Fuente: conjunto [`y4qt-w6tk`](https://www.datos.gov.co/d/y4qt-w6tk) de datos.gov.co. Incluye dispositivos médicos y reactivos en todos los estados.
- Casi no incluye equipos biomédicos de tecnología controlada (`EBC`); esos están en el Excel oficial del INVIMA, que Vigía aún no usa.
- Se busca solo por número de registro. La fuente no tiene columna de modelo, así que no se puede buscar por modelo.
- Estado y fecha de vencimiento pueden contradecirse (hay registros "Vigente" con fecha pasada). Vigía muestra ambos con una advertencia.
- Las fechas de relleno de la fuente (año 1900 o 3000) se entregan como vacías, con advertencia.
- Vigía no devuelve nombres de apoderados ni representantes legales.
- No hay caché: cada consulta va a la fuente. Los detalles medidos están en [docs/FUENTES.md](docs/FUENTES.md).

## Licencias

- Código: [MIT](LICENSE).
- Datos: INVIMA, publicados en datos.gov.co bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). La licencia del código no cambia la de los datos.
