// Copies numerical facts from the Mayor/Strategist monorepo. The source is never executed.
// Run from integrations/ikariam-chatgpt, or pass the absolute path to the source file.
// --check detects a stale snapshot without writing anything.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const args = process.argv.slice(2);
const source = resolve(args.find(arg => arg !== '--check') ?? '../../strategist/engine/costs.js');
const destination = new URL('../data/strategist-costs.json', import.meta.url);
const file = await readFile(source, 'utf8');
const match = /^export const COSTS\s*=\s*(\{[^]*\});\s*$/m.exec(file);
if (!match) throw new Error('Unsupported Strategist cost catalog');
const table = JSON.parse(match[1]);
for (const levels of Object.values(table)) {
  if (!Array.isArray(levels) || !levels.length || levels.some(row => !Array.isArray(row) || row.length !== 5
    || row.some(n => !Number.isSafeInteger(n) || n < 0))) throw new Error('Invalid cost catalog');
}
const result = JSON.stringify({source: 'IkariamAgents/strategist/engine/costs.js (IkaEasy, in-game Help)',
  sha256: createHash('sha256').update(file).digest('hex'), table}) + '\n';
if (args.includes('--check')) {
  if (result !== await readFile(destination, 'utf8')) throw new Error('Strategist cost snapshot has drifted');
} else await writeFile(destination, result);
