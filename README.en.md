# Vigía

Open MCP server to query public sanitary registrations from INVIMA (Colombia) from an AI assistant.

Language: [Español](README.md) | English

## What it is

A stdio MCP server with one tool, `buscar_registro`, that looks up a medical device or in-vitro reagent registration by its number (for example `INVIMA 2018RD-0004850`) in INVIMA's open data published on datos.gov.co and, for controlled-technology biomedical equipment (`EBC`), also in INVIMA's official Excel file. It returns status, expiry date, products, brands and holder, and always cites the source and the data cut-off date. Tool names and responses are in Spanish.

## What it is not

- It is not an official INVIMA product and is not affiliated with the agency.
- It does not give regulatory advice. For decisions that depend on a registration, confirm in the [official lookup](https://www.invima.gov.co/consulta-registros-sanitarios).
- A registration that does not show up may still exist: the source is not complete.

## Status

Early version (0.0.0). One tool only, and not yet published on npm: install it from source.

## Install from source

Requires Node 20 or later.

```sh
git clone https://github.com/hiperjov60/vigia.git
cd vigia
npm ci
npm run build
claude mcp add vigia -- node /path/to/project/dist/mcp/servidor.js
```

Replace `/path/to/project` with where this code lives. For other MCP clients the command is `node dist/mcp/servidor.js` (stdio transport).

## Data coverage and limits

- Source: dataset [`y4qt-w6tk`](https://www.datos.gov.co/d/y4qt-w6tk) on datos.gov.co. It holds medical devices and reagents in all statuses.
- Controlled-technology biomedical equipment (`EBC`) is almost absent from datos.gov.co. For those numbers Vigía also queries [INVIMA's official Excel file](https://www.invima.gov.co/productos-vigilados/dispositivos-medicos/base-datos-ddmyot), at the same time as datos.gov.co. Other types never touch it.
- The Excel only holds valid registrations and those under renewal: an `EBC` missing from it does not mean it is expired or unregistered. Each result names its source; for the Excel, the file's publication date and the latest issue date it contains. If a registration appears in both sources, both are shown, with a warning if they differ.
- If one source does not answer, the other one is used and the response says which was not queried; that is not "not found".
- Lookup is by registration number only. The source has no model column, so searching by model is not possible.
- Status and expiry date can contradict each other (some records say "Vigente" with a past date). Vigía shows both with a warning.
- Placeholder dates in the source (year 1900 or 3000) are returned empty, with a warning.
- Vigía does not return names of attorneys or legal representatives.
- Download and cache: the first `EBC` query downloads the Excel (about 24 MB, only from `www.invima.gov.co`), stores a JSON with the `EBC` records (about 0.7 MB) and deletes everything else; it takes a few seconds and uses about 370 MB of memory while reading. It is then revalidated every 7 days. If INVIMA does not answer, the local copy is used and the response warns with its date. datos.gov.co is not cached.
- The cache lives in `~/Library/Caches/vigia-mcp` (macOS), `$XDG_CACHE_HOME/vigia-mcp` or `~/.cache/vigia-mcp` (Linux) and `%LOCALAPPDATA%\vigia-mcp` (Windows), readable only by the user. To clear it, delete that folder; it is recreated on demand. The Excel is read on your machine and is not redistributed.
- Measured details are in [docs/FUENTES.md](docs/FUENTES.md) (Spanish).

## Licenses

- Code: [MIT](LICENSE).
- Data: INVIMA, published on datos.gov.co under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The code license does not change the data license.
- INVIMA's Excel file states no license on its page: Vigía does not redistribute it, it only reads it on the user's machine.
