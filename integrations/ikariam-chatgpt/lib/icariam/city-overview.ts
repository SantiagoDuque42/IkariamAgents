import type { City, CityReference, JournalEntry, LedgerRecord, Resource } from './dashboard-types';
import { contentFields, fields } from './planning';

const copySuffix = /_(\d+)$/;

export function cityBuildingName(building: string, reference?: CityReference) {
  const copy = copySuffix.exec(building)?.[1];
  const base = building.replace(copySuffix, '');
  const labels: Record<string, string> = {
    almacen: 'Almacén',
    area_pirotecnica: 'Área de pruebas pirotécnicas',
    astillero_guerra: 'Astillero de guerra',
    cabana_guardabosques: 'Cabaña del Guardabosques',
    carpinteria: 'Carpintería',
    deposito: 'Depósito',
    oficina_arquitecto: 'Oficina del Arquitecto',
    optico: 'Óptico',
    prensa_vino: 'Prensa de vino',
    residencia_gobernador: 'Residencia del Gobernador',
    santuario: 'Santuario de los Dioses',
  };
  const fallback = base.replaceAll('_', ' ');
  const label = reference?.buildings[building]?.label ?? labels[base]
    ?? fallback.charAt(0).toUpperCase() + fallback.slice(1);
  return copy ? `${label} · ${copy}` : label;
}

function quantity(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function buildingLevels(city: City) {
  return Object.entries(city.buildings ?? {}).filter(([, level]) => Number.isInteger(level) && level > 0);
}

export function colonyBuildingMaxima(cities: readonly City[]) {
  const maxima = new Map<string, number>();
  for (const city of cities) {
    if (city.capital) continue;
    for (const [building, level] of buildingLevels(city)) {
      const type = building.replace(copySuffix, '');
      maxima.set(type, Math.max(maxima.get(type) ?? 0, level));
    }
  }
  return maxima;
}

export function cityBuildingProgress(city: City, maxima: ReadonlyMap<string, number>) {
  const rows = buildingLevels(city).map(([id, level]) => ({ id, level, target: maxima.get(id.replace(copySuffix, '')) ?? null }));
  const compared = rows.flatMap(({ level, target }) => target == null ? [] : [{ level, target }]);
  const progress = compared.reduce((sum, { level, target }) => sum + Math.min(level / target, 1), 0);
  return {
    percent: compared.length ? Math.floor(1000 * progress / compared.length) / 10 : null,
    compared: compared.length,
    atTarget: compared.filter(({ level, target }) => level >= target).length,
    rows,
  };
}

export function cityResources(city: City, resources: readonly Resource[]) {
  const rows = resources.map((id) => {
    const stock = quantity(city.stocks?.[id]);
    const safe = quantity(city.protected?.[id]);
    const capacity = quantity(city.capacity?.[id]);
    const covered = stock == null || safe == null ? null : stock >= safe;
    return { id, stock, safe, capacity, covered };
  });
  return { rows, covered: rows.filter((row) => row.covered === true).length,
    unknown: rows.filter((row) => row.covered == null).length };
}

function militarySection(entries: LedgerRecord<JournalEntry>[], city: LedgerRecord<City>, mode: 'tropas' | 'barcos') {
  const inventory = entries.find((entry) => entry.account_id === city.account_id
    && entry.kind === (mode === 'tropas' ? 'army' : 'fleet') && entry.record_id === `general-inventario-${mode}-v1`);
  const payload = contentFields(inventory?.data.content);
  if (payload.account_id != null && payload.account_id !== city.account_id) return null;
  const section = fields(fields(payload.secciones)[mode] ?? payload);
  if (!Array.isArray(section.ciudades)) return null;
  const stationed = section.ciudades.map(fields).find((row) => row.id === city.record_id);
  if (!stationed) return null;
  const counts = stationed.unidades;
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return null;
  const unitRows = Object.entries(counts);
  const units = unitRows.flatMap(([unit, count]): [string, number][] => {
    const amount = quantity(count);
    return amount != null && Number.isSafeInteger(amount) && amount > 0 ? [[unit, amount]] : [];
  }).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const observedAt = [stationed.observed_at, section.observed_at, payload.observed_at, inventory?.data.observed_at]
    .find((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)));
  const complete = stationed.completa === true && unitRows.every(([, count]) =>
    typeof count === 'number' && Number.isSafeInteger(count) && count >= 0);
  return { units, complete, observedAt };
}

export function cityMilitary(entries: LedgerRecord<JournalEntry>[], city: LedgerRecord<City>) {
  return { land: militarySection(entries, city, 'tropas'), naval: militarySection(entries, city, 'barcos') };
}

export function garrisonStrength(reading: ReturnType<typeof cityMilitary>['land']) {
  if (!reading) return null;
  const count = reading.units.reduce((sum, [, stationed]) => sum + stationed, 0);
  if (count === 0 && !reading.complete) return null;
  const level = count >= 500 ? 'high' : count >= 100 ? 'medium' : count > 0 ? 'low' : 'none';
  return { level, count, complete: reading.complete } as const;
}
