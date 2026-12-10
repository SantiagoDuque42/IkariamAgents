import { readFileSync } from 'node:fs';
import { planOperations } from './plan-operativo.mjs';

try {
  const input = JSON.parse(readFileSync(process.argv[2] ?? 0, 'utf8'));
  process.stdout.write(JSON.stringify(planOperations(input), null, 2) + '\n');
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : 'Corte inválido') + '\n');
  process.exitCode = 1;
}
