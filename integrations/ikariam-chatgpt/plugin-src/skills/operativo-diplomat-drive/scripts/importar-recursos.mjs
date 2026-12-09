import { readFileSync } from 'node:fs';
import { prepareDriveResourceReports } from './recursos-por-jugador.mjs';

if (process.argv[1]?.endsWith('importar-recursos.mjs')) {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(prepareDriveResourceReports(input)) + '\n');
}
