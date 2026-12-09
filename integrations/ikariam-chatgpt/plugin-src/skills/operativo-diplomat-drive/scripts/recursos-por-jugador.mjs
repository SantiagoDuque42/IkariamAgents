export const reportPrefix = 'diplomat-recursos-hoja-';
export const controlId = reportPrefix + 'v1';
export const resources = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];

const materials = new Map([
  ['madera', 'wood'], ['vino', 'wine'], ['mármol', 'marble'], ['marmol', 'marble'],
  ['cristal', 'crystal'], ['azufre', 'sulfur'],
]);

function value(raw) {
  return typeof raw === 'string' ? raw.trim().normalize('NFC') : '';
}

function cityId(raw) {
  const id = typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw) : value(raw);
  return /^\d{1,20}$/.test(id) ? id : null;
}

function amount(raw) {
  const integer = /^[0-9]+$|^[0-9]{1,3}(?:[.\s][0-9]{3})+$/u.test(value(raw));
  const count = typeof raw === 'number' ? raw : integer ? Number(raw.replace(/[.\s]/gu, '')) : null;
  return Number.isSafeInteger(count) && count > 0 && count <= 1e12 ? count : null;
}

function dateFormatter(timeZone) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', hourCycle: 'h23',
  });
}

function toInstant(raw, formatter) {
  const stamp = value(raw);
  const parts = /^(\d{2})[./](\d{2})[./](\d{4})\s+(\d{1,2}):(\d{2})$/.exec(stamp);
  if (!parts) return /(?:Z|[+-]\d{2}:\d{2})$/.test(stamp) && Number.isFinite(Date.parse(stamp))
    ? new Date(stamp).toISOString() : null;
  const [, day, month, year, hour, minute] = parts;
  const wallTime = year + '-' + month + '-' + day + ' ' + hour.padStart(2, '0') + ':' + minute;
  const utc = Date.UTC(+year, +month - 1, +day, +hour, +minute);
  // Sample both sides of the local hour so the autumn clock change is detected.
  const offsets = new Set([-12, 12].map(hours => {
    const at = utc + hours * 3_600_000;
    return Date.parse(formatter.format(at).replace(' ', 'T') + ':00Z') - at;
  }));
  const candidates = [...offsets].map(offset => utc - offset).filter(at => formatter.format(at) === wallTime);
  return candidates.length === 1 ? new Date(candidates[0]).toISOString() : null;
}

function materialCargo(lines) {
  const cargo = {};
  const seen = new Set();
  for (const [label, raw] of lines) {
    const key = materials.get(value(label).toLowerCase());
    if (!key) continue;
    const count = amount(raw);
    if (count != null && !seen.has(key)) cargo[key] = count;
    else delete cargo[key];
    seen.add(key);
  }
  return cargo;
}

function route(description) {
  const heading = value(description).split('\n')[0].replace(/\s+/gu, ' ');
  const outgoing = /^Tu flota mercante de (.+?) ha llegado a (.+?) y ha traído los siguientes bienes\s*:/iu.exec(heading);
  if (outgoing) return { direction: 'outgoing', ownName: outgoing[1], otherName: outgoing[2] };
  const incoming = /^Tu flota mercante proveniente de (.+?) regresa a tu ciudad (.+?) y descarga(?:\b|\s*[:.])/iu.exec(heading)
    ?? /^(?:La|Una) flota mercante (?:procedente )?de (.+?) ha llegado a (.+?) y ha traído los siguientes bienes\s*:/iu.exec(heading);
  return incoming ? { direction: 'incoming', ownName: incoming[2], otherName: incoming[1] } : null;
}

function movement(row, own, formatter) {
  const { key, date, path, cargo } = row;
  if (!/^[a-f0-9]{20}$/.test(key) || !path || Object.keys(cargo).length === 0) return null;
  const at = toInstant(date, formatter);
  if (!at) return null;
  const from = path.direction === 'outgoing';
  const ownId = from ? row.originId : row.destinationId;
  const otherId = from ? row.destinationId : row.originId;
  if (!ownId || !own.has(ownId) || (otherId ? own.has(otherId) : [...own.values()].includes(path.otherName))) return null;
  return { key, at, direction: path.direction, ownId, ownName: path.ownName,
    otherId, otherName: path.otherName, cargo };
}

function endpoint(ids, fallback) {
  const known = new Set(ids.filter(Boolean));
  return known.size === 1 ? [...known][0] : known.size ? null : fallback;
}

function ownCities(cities) {
  return new Map(cities.map(city => [String(city.id), value(city.name)]));
}

export function readGameResourceMovements(filas, cities, timeZone) {
  const own = ownCities(cities);
  const formatter = dateFormatter(timeZone);
  return filas.flatMap(row => {
    if (!Array.isArray(row?.categorias) || !row.categorias.includes('Mercancías')) return [];
    const path = route(row.asunto);
    if (!path) return [];
    const from = path.direction === 'outgoing';
    const links = Array.isArray(row.enlaces) ? row.enlaces : [];
    const nameFor = name => endpoint(
      links.filter(link => value(link.texto) === name).map(link => cityId(link.ciudad_id)),
      value(row.lugar) === name ? cityId(row.ciudad_id) : null,
    );
    const origin = from ? path.ownName : path.otherName;
    const destination = from ? path.otherName : path.ownName;
    const [first, second] = links;
    const ordered = first && second && value(first.texto) === origin && value(second.texto) === destination
      && cityId(first.ciudad_id) && cityId(second.ciudad_id);
    const originId = ordered ? cityId(first.ciudad_id) : nameFor(origin);
    const destinationId = ordered ? cityId(second.ciudad_id) : nameFor(destination);
    const cargo = materialCargo(Array.isArray(row.imagenes)
      ? row.imagenes.map(image => [image.etiqueta, image.cantidad_visible]) : []);
    const event = movement({ key: value(row.clave), date: row.fecha, path, originId, destinationId, cargo }, own, formatter);
    return event ? [event] : [];
  });
}

function detailIndex(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const key = value(row[8]);
    if (!key || row[1] !== 'Llegada' || row[14] !== 'Mercancías') continue;
    const entries = grouped.get(key) ?? new Map();
    const index = String(row[9]);
    const detail = [row[2], row[3], row[4], cityId(row[10]), cityId(row[11])];
    if (!entries.has(index)) entries.set(index, detail);
    else if (JSON.stringify(entries.get(index)) !== JSON.stringify(detail)) entries.set(index, null);
    grouped.set(key, entries);
  }
  return grouped;
}

export function prepareDriveResourceReports({ accountId, world, sheetId, modifiedAt, cities, logRows, detailRows, timeZone }) {
  if (!/^[\w-]{12,128}$/.test(sheetId) || !Number.isFinite(Date.parse(modifiedAt))
    || logRows[0]?.[14] !== 'Clave del evento' || detailRows[0]?.[8] !== 'Clave del evento') {
    throw new TypeError('Comprueba la hoja registrada, su revisión y las cabeceras del Intendente.');
  }
  const formatter = dateFormatter(timeZone);
  const own = ownCities(cities);
  const details = detailIndex(detailRows.slice(1));
  const events = new Map();
  let first = null;
  let last = null;
  for (const row of logRows.slice(1)) {
    const at = toInstant(row[0], formatter);
    if (at && (!first || at < first)) first = at;
    if (at && (!last || at > last)) last = at;
    if (row[2] !== 'Mercancías') continue;
    const path = route(row[3]);
    if (!path) continue;
    const [, place, , , origin, destination, material, total, , , breakdown, , placeId, , key] = row;
    const from = path.direction === 'outgoing';
    if (value(origin) !== (from ? path.ownName : path.otherName)
      || value(destination) !== (from ? path.otherName : path.ownName)) continue;
    const group = [...(details.get(key)?.values() ?? [])];
    if (group.some(detail => !detail)) continue;
    const originId = endpoint(group.map(detail => detail[3]), place === origin ? cityId(placeId) : null);
    const destinationId = endpoint(group.map(detail => detail[4]), place === destination ? cityId(placeId) : null);
    const archiveLines = value(breakdown).split('\n').map(line => line.split(/:\s*/u, 2));
    const hasBreakdown = archiveLines.some(([label, count]) => materials.has(value(label).toLowerCase()) && amount(count) != null);
    const lines = group.length ? group.filter(detail => detail[0] === 'Material').map(detail => detail.slice(1, 3))
      : hasBreakdown ? archiveLines : [[material, total]];
    const event = movement({ key, date: row[0], path, originId, destinationId, cargo: materialCargo(lines) }, own, formatter);
    if (!event) continue;
    if (!events.has(key)) events.set(key, event);
    else if (JSON.stringify(events.get(key)) !== JSON.stringify(event)) events.set(key, null);
  }
  const format = (entryId, title, payload) => ({
    account_id: accountId, kind: 'report', entry_id: entryId, data: {
      title, status: 'done', source: 'Registro MAYOR · Log de ciudades y Detalle del log',
      observed_at: modifiedAt, content: JSON.stringify({ accountId, world, sheetId, ...payload }),
    },
  });
  const days = new Map();
  for (const event of events.values()) {
    if (!event) continue;
    const day = event.at.slice(0, 10);
    const rows = days.get(day) ?? [];
    rows.push(event);
    days.set(day, rows);
  }
  const records = [];
  for (const [day, rows] of days) {
    rows.sort((a, b) => a.key.localeCompare(b.key));
    for (let index = 0; index < rows.length; index += 30) {
      records.push(format(reportPrefix + day + '-' + index / 30, 'Movimientos de recursos del archivo MAYOR',
        { type: 'diplomacy_resource_events', events: rows.slice(index, index + 30) }));
    }
  }
  return { records, control: format(controlId, 'Última revisión del archivo de intercambios',
    { type: 'diplomacy_resource_coverage', first, last, rows: logRows.length - 1,
      parts: records.map(record => record.entry_id), events: [...days.values()].reduce((count, rows) => count + rows.length, 0) }) };
}
