# Ikariam Operations 2.0

This integration contains the MCP server, dashboard and a synthetic dataset for local testing. The Mayor and Spymaster bookmarklets at repository root can feed the ledger through `import_observations`. A Mayor city is matched by game ID, with a unique legacy name and island match as fallback. Spy reports retain their original event date and source. Both formats support resumable pages and compare-and-swap writes.

Open or resume a turn with `open_turn`, then follow `get_turn_context.next_step`. Arbitration chooses a feasible set of actions and records shared reserves. Preflight checks dependencies, freshness and authorization. Record an attempt before dispatch or delivery of the manual instructions. Reconcile an uncertain result before retrying. A receipt updates the action and its reserve atomically. Start in manual mode and configure world-specific rules in the account ledger.

## Local verification

From this directory, install Node.js 22.13 or newer, npm, Python 3 and Python’s `jsonschema` package. Then run the following commands.

```sh
npm ci
node scripts/sync-strategist-costs.mjs --check
node scripts/check-icariam.mjs
python3 -m unittest discover -s tests -p '*_test.py'
npm run build
```

From repository root, `npm test` covers the extractors and the versioned schemas. Building the integration does not deploy it. Its sample ledger, map and operation inputs are fictitious.

## Independent hosting

The standalone Worker requires a Cloudflare Access application. Configure `IKARIAM_ACCESS_ISSUER` as the team origin and `IKARIAM_ACCESS_AUDIENCE` as the application audience. Bind D1 as `DB` and apply the SQL migrations in `drizzle/` in filename order. The Worker verifies the signed identity for this issuer and audience. Register a project under your own account if deploying through Sites.
