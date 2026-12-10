# Ikariam para ChatGPT · 1.49.0

Código del cuartel de mando y módulos del plugin 1.49.0. Todos los módulos incorporan investigación, evidencia, validación y medición; ver [arquitectura de aprendizaje](../../docs/LEARNING.md).

- `app/`, `components/ikariam/`: interfaz, mapa, ciudades, otros jugadores y planificador.
- `lib/icariam/`: registro de cuenta, motor de cálculo y simulador terrestre y naval.
- `plugin-src/`: ORQUESTRADOR, SPY, DIPLOMAT, GENERAL, INVESTIGATOR, SHIPPER y WORLDLORD, MAYOR, contratos y control de ciclos.
- `data/`: conocimiento y catálogo de combate; los archivos de Atlas y WORLDLORD contienen ejemplos ficticios o vacíos para esta copia pública.
- `scripts/cierre_turno_atlas.mjs`: calcula el próximo turno a partir del cierre y los hitos de trabajo. Recibe JSON por entrada estándar y devuelve la programación propuesta, sin modificar tareas.
- `tests/`: pruebas del motor, servicio, combate y contratos operativos.

La aplicación mantiene su propia configuración y dependencias en esta carpeta; no cambia el flujo de extractores, Strategist ni Basileus de la raíz. Los contratos de ambos sistemas se conservan por separado; aún no se ha implementado un adaptador entre ellos. La publicación del plugin y del cuartel de mando usa sus flujos propios; guardar esta rama no despliega por sí solo la aplicación.

Los alias, identificadores y coordenadas de la cuenta se cargan desde su configuración privada. En SHIPPER, la orden incluye `jugador` y la inspección de puertos recibe `{ jugador }`. Los inventarios, diarios y conversaciones permanecen privados. `SOURCE_CHECKPOINT.json` identifica la versión del código de origen. Los generadores `data/build-skills.py` y `data/build-knowledge.py` son históricos; no ejecutarlos para regenerar el paquete v1.4.0.

Comprobaciones locales:

```sh
node scripts/check-icariam.mjs
python -m unittest discover -s tests -p '*_test.py'
```

Las pruebas del servicio usan `esbuild`; las de contratos necesitan el paquete Python `jsonschema`. Para compilar la interfaz se usan las dependencias de `package.json` y el procedimiento del resto de este documento.

## Desarrollo

Plantilla de origen: vinext (Next.js sobre Cloudflare Workers) con D1 y Drizzle. Node `>=22.13.0`.

| Comando | Uso |
| --- | --- |
| `npm run install:ci` | Instalación única con el lockfile |
| `npm run dev` | Servidor de desarrollo (vinext, puerto 5173) |
| `npm run build` | Artefacto desplegable en `dist/` |
| `npm start` | Worker construido en local, con D1 de `.wrangler/state` |
| `npm run db:generate` | Migraciones de Drizzle tras cambiar `db/schema.ts` |

Aplicar una migración a la D1 local tras `npm run build`:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_history_index.sql
```

`.sites-runtime/`, `.wrangler/` y `.vinext/` son estado local ignorado por Git.

## Identidad y alojamiento

El servidor MCP (`app/mcp/route.ts`) y el panel (`app/chatgpt-auth.ts`) identifican al usuario con la cabecera `oai-authenticated-user-id`. Solo es fiable detrás de OpenAI Sites, que la inyecta y gestiona `/signin-with-chatgpt`, `/signout-with-chatgpt` y `/callback`. **Si se aloja en otro sitio, cualquier cliente puede enviar esa cabecera**: poner antes una autenticación real (Cloudflare Access, token firmado) y eliminar las cabeceras `oai-*` entrantes.
