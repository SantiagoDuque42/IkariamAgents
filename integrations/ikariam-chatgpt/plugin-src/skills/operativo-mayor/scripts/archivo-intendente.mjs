import { confirmarArchivo } from './entregas.mjs';

const claveAviso = fila => fila[14];
const claveDetalle = fila => typeof fila[8] === 'string' && Number.isInteger(fila[9])
  ? `${fila[8]}:${fila[9]}` : null;
const primerDiaSheets = Date.UTC(1899, 11, 30);

function diaDeHoja(fecha, zona) {
  const reloj = new Intl.DateTimeFormat('en-GB', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(reloj.formatToParts(new Date(fecha)).map(({ type, value }) => [type, Number(value)]));
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - primerDiaSheets) / 86_400_000;
}

function escribir(sheetId, rowIndex, columnIndex, filas, formulas = false) {
  const valor = v => {
    if (v == null) return {};
    if (formulas) return { userEnteredValue: { formulaValue: v } };
    if (typeof v === 'number') return { userEnteredValue: { numberValue: v } };
    return { userEnteredValue: { stringValue: v } };
  };
  return { updateCells: {
    start: { sheetId, rowIndex, columnIndex },
    rows: filas.map(fila => ({ values: fila.map(valor) })),
    fields: 'userEnteredValue',
  } };
}

function insertar(sheetId, inicio, cantidad) {
  return { insertDimension: {
    range: { sheetId, dimension: 'ROWS', startIndex: inicio, endIndex: inicio + cantidad },
    inheritFromBefore: inicio > 1,
  } };
}

function formatoFecha(sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex, seconds = false) {
  return { repeatCell: {
    range: { sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex },
    cell: { userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: seconds ? 'dd/mm/yyyy hh:mm:ss' : 'dd/mm/yyyy hh:mm' } } },
    fields: 'userEnteredFormat.numberFormat',
  } };
}

function agruparEnOrden(sheetId, actuales, nuevas) {
  const grupos = new Map();
  for (const fila of nuevas) {
    const siguiente = actuales.findIndex((vieja, i) => i > 0 && vieja[0] < fila[0]);
    const inicio = siguiente >= 0 ? siguiente : actuales.length;
    if (!grupos.has(inicio)) grupos.set(inicio, []);
    grupos.get(inicio).push(fila);
  }
  // Insertar desde abajo mantiene los índices obtenidos de la misma lectura de la hoja.
  return [...grupos].sort(([a], [b]) => b - a).flatMap(([inicio, grupo]) => [
    insertar(sheetId, inicio, grupo.length), escribir(sheetId, inicio, 0, grupo),
    formatoFecha(sheetId, inicio, inicio + grupo.length, 0, 1),
  ]);
}

function indexar(filas, clave) {
  const indice = new Map(filas.map(fila => [clave(fila), fila]));
  if (indice.size !== filas.length || indice.has(null) || indice.has(undefined) || indice.has('')) {
    throw Error('La hoja contiene claves vacías o duplicadas.');
  }
  return indice;
}

export function planificarArchivo({ apertura, hoja, zona = 'Europe/Madrid' }) {
  const { log, detalle, importaciones, vista, ids } = hoja;
  const { lote, preparado } = apertura;
  if (!lote || !preparado) return { solicitudes: [], import_id: null, avisos: [], detalles: [] };
  if (log?.[0]?.[14] !== 'Clave del evento' || detalle?.[0]?.[8] !== 'Clave del evento'
    || importaciones?.[0]?.[0] !== 'ID de importación' || ![ids.log, ids.detalle, ids.importaciones].every(Number.isInteger)
    || (Number.isInteger(ids.vista) && !Array.isArray(vista))) {
    throw Error('Hace falta leer los rangos de las pestañas verificadas del Intendente.');
  }
  const eventos = indexar(log.slice(1), claveAviso);
  const desglose = indexar(detalle.slice(1), claveDetalle);
  const avisos = preparado.filas.filter(f => !eventos.has(claveAviso(f))).sort((a, b) => b[0] - a[0]);
  const detalles = preparado.detalles.filter(f => !desglose.has(claveDetalle(f))).sort((a, b) => b[0] - a[0]);
  const import_id = lote.id;
  const importada = importaciones.some(f => f[0] === import_id);
  if (!avisos.length && !detalles.length) {
    return { solicitudes: [], import_id: importada ? import_id : null, avisos, detalles };
  }
  if (importada) throw Error('La importación existe y faltan filas. Comprueba el identificador antes de escribir.');
  const hora = diaDeHoja(apertura.observada_en, zona);
  const tipo = apertura.estado === 'incremental' ? 'Revisión incremental del Intendente' : 'Lectura del Intendente';
  const estado = apertura.continuidad === 'pendiente' ? 'Archivado parcial' : 'Archivado';
  const observaciones = `Continuidad ${apertura.continuidad}. Lote ${lote.id}.`;
  const fila = [import_id, hora, hora, tipo, estado, apertura.paginas, apertura.contador,
    avisos.length, avisos.length, preparado.filas.length - avisos.length, detalles.length,
    preparado.filas[0]?.[0] ?? null, observaciones];
  const formulas = (vista ?? []).flatMap((f, r) => f.flatMap((v, c) =>
    typeof v === 'string' && v.startsWith('=') && /'Log de ciudades'!|'Detalle del log'!|Importaciones!/u.test(v)
      ? [escribir(ids.vista, r, c, [[v]], true)] : []));
  const solicitudes = [
    ...agruparEnOrden(ids.log, log, avisos), ...agruparEnOrden(ids.detalle, detalle, detalles),
    insertar(ids.importaciones, 1, 1), escribir(ids.importaciones, 1, 0, [fila]),
    formatoFecha(ids.importaciones, 1, 2, 1, 3, true), formatoFecha(ids.importaciones, 1, 2, 11, 12),
    ...formulas,
  ];
  return { solicitudes, import_id, avisos, detalles };
}

function coincide(fila, guardada) {
  return guardada && fila.every((v, i) => {
    const esperado = v === '' ? null : v ?? null;
    const real = guardada[i] === '' ? null : guardada[i] ?? null;
    return i === 0 && typeof esperado === 'number' && typeof real === 'number'
      ? Math.abs(esperado - real) < 1e-8 : esperado === real;
  });
}

export function comprobarArchivo({ apertura, plan, hoja }) {
  const log = indexar(hoja.log.slice(1), claveAviso);
  const detalle = indexar(hoja.detalle.slice(1), claveDetalle);
  const claves = confirmarArchivo({
    prepared: apertura.preparado, eventKeys: [...log.keys()], detailKeys: [...detalle.keys()],
  });
  const discrepancias = [
    ...plan.avisos.filter(f => !coincide(f, log.get(claveAviso(f)))).map(claveAviso),
    ...plan.detalles.filter(f => !coincide(f, detalle.get(claveDetalle(f)))).map(claveDetalle),
  ];
  const importacion = !plan.import_id || hoja.importaciones.some(f => f[0] === plan.import_id);
  return { ...claves, confirmed: claves.confirmed && !discrepancias.length && importacion, discrepancias, importacion };
}
