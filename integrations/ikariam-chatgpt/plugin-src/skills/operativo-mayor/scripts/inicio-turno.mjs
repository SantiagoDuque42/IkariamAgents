import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cotejarMovimientos } from './cotejo-movimientos.mjs';
import { prepararFilasNoticias } from './filas-noticias-ciudad.mjs';
import { distinguirParcelas, leerNoticiasCiudad, parcelasArchivadas } from './noticias-ciudad.mjs';
import { comprobarArchivo, planificarArchivo } from './archivo-intendente.mjs';

const estadosLectura = new Set(['incremental', 'completo', 'prefijo_verificado']);

export async function leerInicioTurno(tab, { ficha, cityNews = {}, logArchivado = [], maxPaginas = 6 }) {
  const archivo = cityNews.archive_progress;
  const corte = archivo?.catch_up?.corte ?? archivo?.ventana_archivada ?? cityNews.coverage;
  return leerNoticiasCiudad(tab, {
    cuenta: ficha.cuenta, mundo: ficha.mundo, servidor: ficha.servidor, corte,
    iconosVerificados: cityNews.iconos_verificados, maxPaginas, logArchivado,
  });
}

export async function leerInicioTurnoConCorte(tab, {
  ciudad, anterior, modo, knownBuildings, knownPositions, requerirInventario, ...opciones
}) {
  const { ficha } = opciones;
  let compacta = null;
  if (ciudad) {
    try {
      const { leerCiudadCompacta } = await import('./lectura-compacta.mjs');
      compacta = await leerCiudadCompacta(tab, { ficha, ciudad, anterior, modo, knownBuildings, knownPositions, requerirInventario });
    } catch {
      compacta = { estado: 'lector_no_disponible', corte: null,
        diagnostico: { etapa: 'inicio_turno', motivo: 'error_lector_compacto' } };
    }
  }

  let lectura;
  try {
    lectura = await leerInicioTurno(tab, opciones);
  } catch {
    lectura = { cuenta: ficha.cuenta, mundo: ficha.mundo, servidor: ficha.servidor,
      estado: 'lector_no_disponible', motivo: 'error_lector_intendente' };
  }
  return { lectura, compacta };
}

export function prepararApertura({ lectura, ficha, cycle_id: ciclo, observada_en: observada,
  ciudadesPropias, registros = [], asignados = {}, logArchivado = [] }) {
  if (!ficha.account_id || !ciclo || lectura.cuenta !== ficha.cuenta || lectura.mundo !== ficha.mundo
    || lectura.servidor !== ficha.servidor || !/(?:Z|[+-]\d{2}:\d{2})$/u.test(observada ?? '')
    || !Number.isFinite(Date.parse(observada))) {
    throw Error('Se requiere la identidad exacta y la hora fechada de la lectura del turno.');
  }
  const base = {
    estado: lectura.estado, continuidad: lectura.continuidad ?? 'pendiente', observada_en: observada,
    contador: lectura.contador ?? null, paginas: lectura.paginas?.length ?? 0,
    cursor_candidato: null, lote: null,
  };
  if (!estadosLectura.has(lectura.estado)) return { ...base, motivo: lectura.motivo ?? lectura.estado };
  const { filas, pendientes } = distinguirParcelas(lectura.filas, parcelasArchivadas(logArchivado));
  if (pendientes.length || new Set(filas.map(f => f.clave)).size !== filas.length) {
    return { ...base, estado: 'requiere_conciliacion', motivo: 'Hay claves de avisos sin distinguir.', colisiones: pendientes };
  }
  const rectificadas = new Map(lectura.filas.map((f, i) => [f.clave, filas[i].clave]));
  const cursor = lectura.cursor_candidato && {
    newest_keys: lectura.cursor_candidato.newest_keys.map(clave => rectificadas.get(clave) ?? clave),
    oldest_key: rectificadas.get(lectura.cursor_candidato.oldest_key) ?? lectura.cursor_candidato.oldest_key,
  };
  const preparado = prepararFilasNoticias({ ...lectura, filas }, ciudadesPropias);
  const cotejo = cotejarMovimientos({ filas, ficha, ciudadesPropias, registros, asignados });
  const claves = filas.map(f => f.clave);
  const huella = createHash('sha256').update(JSON.stringify([ficha.account_id, ciclo, claves])).digest('hex').slice(0, 20);
  const lote = filas.length ? {
    id: 'ops-mayor-inicio-' + huella, account_id: ficha.account_id, world: ficha.mundo, kind: 'city_news',
    data: { ciclo, observada_en: observada, claves, lectura: lectura.estado, continuidad: base.continuidad },
  } : null;
  return { ...base, lote, cursor_candidato: cursor, preparado, cotejo,
    primero: filas[0]?.fecha ?? null, ultimo: filas.at(-1)?.fecha ?? null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const acciones = { preparar: prepararApertura, archivar: planificarArchivo, verificar: comprobarArchivo };
  const accion = acciones[process.argv[2]];
  if (!accion) throw Error('Indica preparar, archivar o verificar.');
  const entrada = JSON.parse(readFileSync(process.argv[3] && process.argv[3] !== '-' ? process.argv[3] : 0, 'utf8'));
  console.log(JSON.stringify(accion(entrada), null, 2));
}
