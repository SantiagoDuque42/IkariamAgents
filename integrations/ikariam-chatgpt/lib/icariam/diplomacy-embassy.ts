import type { DashboardState } from './dashboard-types';
import { contentFields, fields, text } from './planning';

function elements(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function observedAt(value: unknown) {
  const date = text(value);
  return date && Number.isFinite(Date.parse(date)) ? date : null;
}

export function readEmbassy(data: Pick<DashboardState, 'account' | 'cities' | 'entries'>) {
  const accountId = data.account?.record_id;
  const world = text(data.account?.data.server_settings?.server_code);
  const capital = data.cities.find((city) => city.account_id === accountId && city.data.capital);
  if (!capital) return null;
  const level = capital.data.buildings?.embajada ?? null;
  const record = data.entries.find((entry) => entry.kind === 'note' && entry.record_id === 'ops-diplomat-embassy-v1'
    && entry.account_id === accountId);
  const body = contentFields(record?.data.content);
  const base = { name: capital.data.name ?? capital.record_id, level, point: capital.data.coordinates };
  const date = observedAt(body.observed_at);
  if (!date || body.schema_version !== 1 || body.account_id !== accountId || !world || body.world !== world
    || body.city_id !== capital.record_id) return { ...base, reading: null };
  const sections = elements(body.sections).flatMap((element) => {
    const panel = fields(element);
    const label = text(panel.label);
    const at = observedAt(panel.observed_at);
    if (!label || !at) return [];
    const properties = elements(panel.fields).flatMap((entry) => {
      const { label, value } = fields(entry);
      return typeof label === 'string' && typeof value === 'string' ? [{ label, value }] : [];
    });
    const tables = elements(panel.tables).flatMap((entry) => {
      const table = fields(entry);
      const rows = elements(table.rows).flatMap((row) =>
        Array.isArray(row) && row.length && row.every((cell) => typeof cell === 'string') ? [row as string[]] : []);
      return rows.length ? [{ title: text(table.title), rows }] : [];
    });
    return [{ label, at, properties, tables, lines: elements(panel.lines).flatMap((line) => text(line) ?? []) }];
  });
  const options = elements(body.options).flatMap((element) => {
    const option = fields(element);
    const label = text(option.label);
    const kind = option.kind;
    if (!label || (kind !== 'consulta' && kind !== 'gestion' && kind !== 'pendiente')) return [];
    return [{ label, kind, enabled: option.enabled !== false }];
  });
  const pending = elements(body.issues).flatMap((entry) => text(fields(entry).label) ?? []);
  return { ...base, reading: { observedAt: date, sections, options, pending } };
}

export type Embassy = ReturnType<typeof readEmbassy>;
