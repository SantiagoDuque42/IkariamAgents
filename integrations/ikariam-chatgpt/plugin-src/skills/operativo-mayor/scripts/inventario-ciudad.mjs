const materialKeys = new Map([
  ['Madera', 'wood'], ['Vino', 'wine'], ['Mármol', 'marble'], ['Cristal', 'crystal'], ['Azufre', 'sulfur'],
]);
const buildingAliases = {
  area_de_pruebas_pirotecnicas: 'area_pirotecnica',
  cabana_del_guardabosques: 'cabana_guardabosques',
  residencia_del_gobernador: 'residencia_gobernador',
  oficina_del_arquitecto: 'oficina_arquitecto',
  muralla_de_la_ciudad: 'muralla',
  prensa_de_vino: 'prensa_vino',
  santuario_de_los_dioses: 'santuario_dioses',
  astillero_de_guerra: 'astillero_guerra',
  torre_del_alquimista: 'torre_alquimista',
  taller_de_invenciones: 'taller_invenciones',
  soplador_de_vidrio: 'soplador_vidrio',
};
const multiCopy = new Set(['deposito', 'puerto_comercial', 'almacen']);
const warehouseColumns = new Map([
  ['Asegurado contra robo', 'secured'], ['Inseguro', 'unsecured'],
  ['Total', 'stocks'], ['Capacidad', 'capacity'],
]);

function number(text) {
  const value = text?.trim();
  if (!value || !/^(?:\d+|\d{1,3}(?:[.\s]\d{3})+)$/u.test(value)) return null;
  const parsed = Number(value.replace(/[.\s]/gu, ''));
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function clock(screen) {
  const match = screen.match(/^\s*\d+ link (\d\d)\.(\d\d)\.(\d{4}) (\d{1,2}):(\d\d):(\d\d) (CET|CEST)\s*$/mu);
  if (!match) return null;
  const [, day, month, year, hour, minute, second, zone] = match;
  const iso = `${year}-${month}-${day}T${hour.padStart(2, '0')}:${minute}:${second}${zone === 'CET' ? '+01:00' : '+02:00'}`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function validateScreen(screen, suppliedUrl, alias, server, city) {
  const browserUrl = screen.match(/^Browser tab: .*?, URL: (\S+)\s*$/mu)?.[1];
  const url = new URL(suppliedUrl ?? browserUrl);
  if (url.origin !== `https://${server}.ikariam.gameforge.com`) throw Error('Servidor distinto del registrado.');
  const lines = screen.split('\n');
  const top = lines.findIndex(line => /\bcontainer topnaviResources\s*$/u.test(line));
  const profile = (top < 0 ? lines : lines.slice(0, top)).filter(line => {
    const link = line.match(/\blink Description: (.+?), Value: (?:https:\/\/)?([^/]+)(\/\S*)/u);
    return link?.[1] === alias && link[2] === url.hostname && (link[3] === '/' || link[3].includes('view=optionsAccount'));
  });
  const place = `[${city.x}:${city.y}] ${city.name}`;
  const selector = lines.findIndex(line => /\bcontainer changeCityForm\s*$/u.test(line));
  const hall = lines.find(line => line.includes('ID: js_CityPosition0Link'));
  const ids = [url.searchParams.get('cityId'), url.searchParams.get('currentCityId'), hall?.match(/[?&]cityId=(\d+)\b/u)?.[1]].filter(Boolean);
  const selectedLine = selector >= 0 ? lines[selector + 1]?.trim() : '';
  const fullName = selectedLine?.endsWith(`link ${place}`) || (selectedLine?.includes('link Description:')
    && selectedLine.split(/, (?:Value|ID):/u)[0].endsWith(`, Help: ${place}`));
  if (profile.length !== 1 || !fullName
    || !hall || !ids.length || ids.some(id => id !== String(city.id))) {
    throw Error('Cuenta, ciudad seleccionada y mapa no coinciden.');
  }
  const observedAt = clock(screen);
  if (!observedAt) throw Error('Falta el reloj visible del servidor.');
  return { lines, observedAt };
}

function readPlots(lines) {
  const entries = [];
  for (const line of lines) {
    const link = line.match(/\blink Description: (.+?), Value: .*?, ID: js_CityPosition(\d+)Link\b/u);
    if (link) entries.push({ position: Number(link[2]), label: link[1] });
  }
  return readPlotLabels(entries);
}

function readPlotLabels(entries) {
  const plots = new Map();
  const issues = [];
  for (const { position, label } of entries) {
    if (plots.has(position)) throw Error(`Parcela duplicada en la lectura: ${position}.`);
    const levelMatch = label.match(/^(.+?)\s+\((?:Nivel\s+)?(\d+)\)$/iu);
    if (levelMatch) {
      const name = levelMatch[1];
      const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/gu, '_').replace(/^_|_$/gu, '');
      const type = buildingAliases[slug] ?? slug;
      if (type) {
        plots.set(position, { position, type, name, level: Number(levelMatch[2]) });
        continue;
      }
    }
    if (!/^(?:Terreno libre|Parcela libre)$/iu.test(label)) issues.push(`Parcela ${position} sin nivel inequívoco: ${label}.`);
    plots.set(position, null);
  }
  return { plots, issues };
}

function mapBuildings(plots, full, knownBuildings, knownPositions, issues) {
  const buildings = {};
  const positions = {};
  const groups = new Map();
  for (const plot of plots.values()) {
    if (!plot) continue;
    if (!groups.has(plot.type)) groups.set(plot.type, []);
    groups.get(plot.type).push(plot);
  }
  for (const [type, group] of groups) {
    const related = Object.keys(knownBuildings).filter(key => key === type || new RegExp(`^${type}_\\d+$`, 'u').test(key));
    const assigned = new Set();
    for (const plot of group.sort((a, b) => a.position - b.position)) {
      const matches = related.filter(key => knownPositions[key] === plot.position);
      let key = matches.length === 1 ? matches[0] : null;
      if (!key && matches.length === 0 && !multiCopy.has(type) && group.length === 1 && related.length <= 1
        && (related.length === 0 || knownPositions[related[0]] == null)) key = related[0] ?? type;
      const allKnownCopiesLocated = related.every(candidate => Number.isInteger(knownPositions[candidate]));
      const missingKnownCopy = related.some(candidate => plots.get(knownPositions[candidate])?.type !== type);
      if (!key && matches.length === 0 && full && allKnownCopiesLocated && !missingKnownCopy) {
        const used = new Set([...Object.keys(knownBuildings), ...Object.keys(buildings)]);
        let copy = 1;
        while (used.has(`${type}_${copy}`)) copy++;
        key = `${type}_${copy}`;
      }
      if (!key || assigned.has(key)) {
        issues.push(`${plot.name} en parcela ${plot.position}: copia pendiente de conciliar.`);
        continue;
      }
      buildings[key] = plot.level;
      positions[key] = plot.position;
      assigned.add(key);
    }
  }
  for (const [key, position] of Object.entries(knownPositions)) {
    if (Object.hasOwn(knownBuildings, key) && plots.has(position) && !Object.hasOwn(positions, key)) {
      issues.push(`Parcela ${position}: revisar la posición histórica de ${key}.`);
    }
  }
  return { buildings, positions };
}

function readResourceBar(lines) {
  const start = lines.findIndex(line => /\bID: js_GlobalMenu_maxActionPoints\s*$/u.test(line));
  const end = lines.findIndex(line => /\bcontainer changeCityForm\s*$/u.test(line));
  if (start < 0 || end <= start) return {};
  const numbers = lines.slice(start + 1, end).filter(line => /\btext [\d.\s]+$/u.test(line))
    .map(line => number(line.match(/\btext (.+)$/u)?.[1]));
  if (numbers.length !== materialKeys.size + 1 || numbers.some(value => value === null)) return {};
  return Object.fromEntries([...materialKeys.values()].map((key, index) => [key, numbers[index + 1]]));
}

function readStorage(lines) {
  const fields = { stocks: {}, capacity: {}, protected: {} };
  const start = lines.findIndex(line => /\bheading Visión general de mercancías de la ciudad\b/u.test(line));
  const end = lines.findIndex((line, index) => index > start && /\btable warehouseList\s*$/u.test(line));
  if (start < 0 || end <= start) return fields;
  const table = lines.slice(start, end);
  const headers = table.filter(line => warehouseColumns.has(line.match(/\btext (.+)$/u)?.[1]))
    .map(line => warehouseColumns.get(line.match(/\btext (.+)$/u)[1]));
  const cells = table.filter(line => /\bcell\s*$/u.test(line)).length;
  if (headers.length !== 4 || new Set(headers).size !== 4 || cells !== 8) return fields;
  const reads = Object.fromEntries(headers.map(header => [header, {}]));
  let column = -5;
  for (let index = 0; index < table.length; index++) {
    const line = table[index];
    if (/\bcell\s*$/u.test(line)) column++;
    if (column < 0 || column >= headers.length) continue;
    const material = materialKeys.get(line.match(/\bimage (.+)$/u)?.[1]);
    if (!material) continue;
    const amount = number(table[index + 2]?.match(/\btext (.+)$/u)?.[1]);
    if (amount === null) continue;
    reads[headers[column]][material] = amount;
  }
  for (const material of materialKeys.values()) {
    const { secured, unsecured, stocks, capacity } = reads;
    if (stocks[material] !== undefined) fields.stocks[material] = stocks[material];
    if (capacity[material] !== undefined) fields.capacity[material] = capacity[material];
    // With no insecure goods, the secured amount can be stock rather than the protection limit.
    if (secured[material] !== undefined && unsecured[material] > 0
      && secured[material] + unsecured[material] === stocks[material]) fields.protected[material] = secured[material];
  }
  return fields;
}

function inventarioObservado({
  main, storage, bar, stores = { stocks: {}, capacity: {}, protected: {} }, accountId, world, city, plots, issues,
  knownBuildings = {}, knownPositions = {},
}) {
  const full = Array.from({ length: 25 }, (_, position) => position).every(position => plots.has(position)) && issues.length === 0;
  const { buildings, positions } = mapBuildings(plots, full, knownBuildings, knownPositions, issues);
  const complete = full && issues.length === 0;
  const stocks = { ...bar, ...stores.stocks };
  const coverage = `${complete ? 'Inventario completo' : 'Inventario parcial'}: ${plots.size} parcelas y ${Object.keys(buildings).length} edificios conciliados. Depósito: ${Object.keys(stores.capacity).length} capacidades y ${Object.keys(stores.protected).length} umbrales de protección.`;
  const entity = `city:${city.id}`;
  const data = { sources: [], fields: [], errors: issues, coverage };
  const sources = [main, storage].filter(Boolean);
  for (const [index, screen] of sources.entries()) {
    const view = index === 0 ? 'ciudad' : 'deposito';
    const timeKey = screen.observedAt.replace(/\D/gu, '');
    data.sources.push({ id: `mayor-${view}-${city.id}-${timeKey}`, kind: 'capture',
      ref: `Ikariam · ${city.name} [${city.x}:${city.y}] · ${index === 0 ? 'Vista de ciudad' : 'Visión general de mercancías'} · ${screen.observedAt}` });
  }
  const emit = (path, values, fromStorage = false) => {
    const index = fromStorage ? 1 : 0;
    for (const [key, value] of Object.entries(values)) {
      data.fields.push({ entity, path: `${path}.${key}`, value, observed_at: sources[index].observedAt,
        source_id: data.sources[index].id, quality: 'observed' });
    }
  };
  emit('buildings', buildings);
  emit('building_positions', positions);
  emit('stocks', Object.fromEntries(Object.entries(bar).filter(([key]) => !Object.hasOwn(stores.stocks, key))));
  emit('stocks', stores.stocks, true);
  emit('capacity', stores.capacity, true);
  emit('protected', stores.protected, true);
  const id = `mayor-inventario-${city.id}-${main.observedAt.replace(/\D/gu, '')}`;
  return {
    buildings, positions, stocks, capacity: stores.capacity, protected: stores.protected,
    coverage, complete, observed_at: main.observedAt, storage_observed_at: storage?.observedAt ?? null,
    observation_batch: { schema_version: '1.0.0', kind: 'observation_batch', id, account_id: accountId, world,
      created_at: new Date().toISOString(), producer: 'operativo-mayor', data },
  };
}

export function leerInventarioCiudad({
  cityScreen, storageScreen, cityUrl, storageUrl, accountId, alias, world, server, city,
  knownBuildings = {}, knownPositions = {},
}) {
  if (!accountId || !alias || !world || !/^s\d+-[a-z]{2,3}$/u.test(server) || !/^\d+$/u.test(String(city?.id))) {
    throw TypeError('Indica la cuenta, el mundo, el servidor y la ciudad propia verificados.');
  }
  const main = validateScreen(cityScreen, cityUrl, alias, server, city);
  const storage = storageScreen ? validateScreen(storageScreen, storageUrl, alias, server, city) : null;
  return inventarioObservado({
    main, storage, bar: readResourceBar(main.lines),
    stores: storage ? readStorage(storage.lines) : undefined,
    ...readPlots(main.lines), accountId, world, city, knownBuildings, knownPositions,
  });
}

export function normalizarInventarioDOM({
  labels, stocks, observedAt, accountId, world, city, knownBuildings, knownPositions,
}) {
  return inventarioObservado({
    main: { observedAt }, bar: stocks, ...readPlotLabels(labels),
    accountId, world, city, knownBuildings, knownPositions,
  });
}
