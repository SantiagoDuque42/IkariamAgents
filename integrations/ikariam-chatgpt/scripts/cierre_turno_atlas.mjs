import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MINUTO = 60_000;
const SEGUNDO = 1_000;
const DESCANSO_MINIMO = 90 * MINUTO;
const DESCANSO_MAXIMO = 120 * MINUTO;
const ZONA = 'Europe/Madrid';
const HITOS = new Set(['hueco_cola', 'entrega_materiales', 'vuelta_mercantes']);

function leerInstante(valor, campo) {
  const conZona = typeof valor === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/u.test(valor);
  const instante = conZona ? Date.parse(valor) : NaN;
  if (!Number.isFinite(instante)) {
    throw new TypeError(campo + ' debe ser una fecha ISO 8601 con zona horaria');
  }

  return instante;
}

function generarEvento(instante) {
  const utc = instante.toISOString().replaceAll('-', '').replaceAll(':', '').replace('.000', '');
  return ['BEGIN:VEVENT', 'DTSTART:' + utc, 'END:VEVENT'].join('\n');
}

// Recibe únicamente el cierre y los hitos ya obtenidos por el turno.
// Devuelve la siguiente hora y los argumentos del programador autorizado.
export function planificarSiguienteTurno({ turno_id, cerrado_en, automation_id, hitos = [] }) {
  if (!turno_id || !automation_id) {
    throw new TypeError('Se necesitan el identificador de turno y el de su tarea existente');
  }

  const cierre = leerInstante(cerrado_en, 'cerrado_en');
  const temprano = Math.ceil((cierre + DESCANSO_MINIMO) / SEGUNDO) * SEGUNDO;
  const tarde = Math.floor((cierre + DESCANSO_MAXIMO) / SEGUNDO) * SEGUNDO;
  let elegido = tarde;
  let hitoElegido = null;

  for (const hito of hitos) {
    if (!HITOS.has(hito.tipo) || hito.habilita_trabajo !== true) continue;

    const previsto = leerInstante(hito.en, 'hito.en');
    if (previsto < cierre || previsto > tarde) continue;

    const propuesta = Math.max(temprano, Math.ceil(previsto / SEGUNDO) * SEGUNDO);
    if (!hitoElegido || propuesta < elegido ||
        (propuesta === elegido && previsto < hitoElegido.instante)) {
      elegido = propuesta;
      hitoElegido = { ...hito, instante: previsto };
    }
  }

  const proximo = new Date(elegido);
  return {
    turno_id,
    proximo_turno: proximo.toISOString(),
    descanso_minutos: (elegido - cierre) / MINUTO,
    motivo: hitoElegido?.tipo ?? 'revision_periodica',
    hito_en: hitoElegido?.en ?? null,
    programacion: {
      jawbone_id: automation_id,
      is_enabled: true,
      default_timezone: ZONA,
      timing_mode: 'exact_schedule',
      schedule: generarEvento(proximo)
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const entrada = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(planificarSiguienteTurno(entrada), null, 2) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
