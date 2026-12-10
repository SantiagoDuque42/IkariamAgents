import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const checkTypes = {
  piracy: 'retorno_pirata',
  projection_theater: 'teatro_proyeccion',
};
const states = new Set([
  'available', 'running', 'waiting', 'rewarded', 'unconfirmed',
  'blocked_security_check', 'unavailable', 'not_checked',
]);
const precisions = new Set(['second', 'minute', 'hour', 'day']);

function instant(value) {
  return typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
}

function reference(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function readWindow(window, checkedAt, asOf) {
  if (!reference(window?.source_ref) || !precisions.has(window.precision)) return [];
  const observedAt = window.observed_at == null ? checkedAt : instant(window.observed_at);
  const seconds = window.remaining_seconds;
  const estimatedAt = new Date(observedAt + seconds * 1000);
  const availableAt = window.available_at ?? (
    Number.isSafeInteger(seconds) && seconds >= 0 && observedAt <= asOf && Number.isFinite(estimatedAt.getTime())
      ? estimatedAt.toISOString() : null
  );
  return instant(availableAt) > asOf ? [{ ...window, available_at: availableAt }] : [];
}

function forecastCheck(check, asOf) {
  const checkedAt = instant(check?.observed_at);
  if (!states.has(check?.status) || !reference(check.source_ref) || !(checkedAt <= asOf)) {
    return { status: 'not_checked', next_available_at: null };
  }

  const hasClock = check.status !== 'blocked_security_check' && check.status !== 'not_checked';
  const windows = hasClock && Array.isArray(check.windows) ? check.windows : [];
  const next = windows.flatMap(window => readWindow(window, checkedAt, asOf))
    .sort((a, b) => instant(a.available_at) - instant(b.available_at))[0];

  return {
    status: check.status,
    observed_at: check.observed_at,
    source_ref: check.source_ref,
    city_id: check.city_id ?? null,
    outcome: check.outcome ?? null,
    next_available_at: next?.available_at ?? null,
    precision: next?.precision ?? null,
    availability_source_ref: next?.source_ref ?? null,
  };
}

export function pronosticarCierre({ account_id, world, cycle_id, as_of, checks } = {}) {
  const asOf = instant(as_of);
  if (![account_id, world, cycle_id].every(reference) || !Number.isFinite(asOf)) {
    throw new TypeError('Se requieren cuenta, mundo, ciclo y hora del corte con zona.');
  }

  const forecasts = Object.fromEntries(Object.keys(checkTypes).map(key => [key, forecastCheck(checks?.[key], asOf)]));
  const milestones = Object.entries(forecasts).flatMap(([key, check]) => check.next_available_at ? [{
    tipo: checkTypes[key],
    en: check.next_available_at,
    habilita_trabajo: true,
    precision: check.precision,
    source_ref: check.availability_source_ref,
  }] : []);

  return { schema_version: '1.0.0', account_id, world, cycle_id, as_of, checks: forecasts, milestones };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(pronosticarCierre(input), null, 2) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
