# Vigía

Open MCP server to query public sanitary registrations from INVIMA (Colombia) from an AI assistant.

Language: [Español](README.md) | English

## What it is

A stdio MCP server with one tool, `buscar_registro`, that looks up a medical device or in-vitro reagent registration by its number (for example `INVIMA 2018RD-0004850`) in INVIMA's open data published on datos.gov.co. It returns status, expiry date, products, brands and holder, and always cites the source and the data cut-off date. Tool names and responses are in Spanish.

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
- It almost never includes controlled-technology biomedical equipment (`EBC`); those are in INVIMA's official Excel file, which Vigía does not use yet.
- Lookup is by registration number only. The source has no model column, so searching by model is not possible.
- Status and expiry date can contradict each other (some records say "Vigente" with a past date). Vigía shows both with a warning.
- Placeholder dates in the source (year 1900 or 3000) are returned empty, with a warning.
- Vigía does not return names of attorneys or legal representatives.
- There is no cache: every query goes to the source. Measured details are in [docs/FUENTES.md](docs/FUENTES.md) (Spanish).

## Licenses

- Code: [MIT](LICENSE).
- Data: INVIMA, published on datos.gov.co under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The code license does not change the data license.
