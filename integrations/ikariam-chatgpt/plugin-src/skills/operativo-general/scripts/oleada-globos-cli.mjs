import { readFileSync } from 'node:fs';
import { calcularVentanaGlobos, evaluarOleadaGlobos, prepararOleadasGlobos } from './oleada-globos.mjs';

const acciones = new Map([
  ['preparar', prepararOleadasGlobos],
  ['ventana', calcularVentanaGlobos],
  ['evaluar', evaluarOleadaGlobos],
]);
try {
  const accion = acciones.get(process.argv[2]);
  if (!accion) throw new Error('Elige preparar, ventana o evaluar y proporciona el JSON por la entrada estándar.');
  const entrada = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(accion(entrada), null, 2) + '\n');
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
}
