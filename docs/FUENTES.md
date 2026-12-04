# Fuentes de datos

Medido el 4 de diciembre de 2026. Las cifras cambian con cada actualización de la fuente.

| | datos.gov.co | Excel del INVIMA |
|---|---|---|
| Contenido | Dispositivos médicos y reactivos, en todos los estados | Dispositivos médicos y equipos biomédicos, solo vigentes |
| Acceso | API Socrata, conjunto [`y4qt-w6tk`](https://www.datos.gov.co/d/y4qt-w6tk) | Descarga desde [Base de datos DDMYOT](https://www.invima.gov.co/productos-vigilados/dispositivos-medicos/base-datos-ddmyot) |
| Fecha de los datos | 16 de noviembre de 2026 | 21 de noviembre de 2025, según el servidor |
| Registros `EBC` | 16 | 1.795 |
| Registros `DM` | 22.948 | 17.923 |
| Licencia | CC BY-SA 4.0 | No indicada en la página; por confirmar |
| Estado en Vigía | En uso | Pendiente |

`EBC` identifica los permisos de comercialización de equipos biomédicos de tecnología controlada ([Decreto 4725 de 2005](https://www.minsalud.gov.co/sites/rid/lists/bibliotecadigital/ride/de/dij/decreto-4725-de-2005.pdf)). Son los que faltan en datos.gov.co.

## Trampas de datos.gov.co

- Tiene 436.472 filas para 34.269 registros: cada registro se repite por producto, marca y rol. Un registro puede cubrir varios productos.
- La columna del producto se llama `prodcuto`, con el error de escritura.
- No hay columna de modelo.
- Los vacíos llegan como campo ausente o como el texto `"null"`.
- El número de registro no tiene formato único: `INVIMA 2018RD-0004850`, `2016DM-0015256`, `INVIMA2005V-001272 R1`, `INVIMA2009DM-3622 -R1`.
- Hay 113 registros en estado "Vigente" con fecha de vencimiento pasada.
- Las fechas van de 1900-01-01 a 3000-01-01; los extremos no son fechas reales.
- El nivel de riesgo aparece como `IIa` y como `IIA`.
- Hay caracteres dañados, por ejemplo `CD14 (M?P9)`.
- `nombre_rol` incluye personas naturales (apoderados y representantes legales). Vigía no las devuelve.

## Trampas del Excel

- Pesa 24 MB y la hoja principal llega al máximo de filas de Excel (1.048.576), así que puede estar incompleta.
- Las fechas son números de serie de Excel.
- Los nombres de columna difieren de los de datos.gov.co.
