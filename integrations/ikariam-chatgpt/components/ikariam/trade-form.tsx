'use client';

import { Plus, Save, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { DashboardState, Resource, Stock } from '../../lib/icariam/dashboard-types';
import type { TradeAction, TradeChannel, TradeDirection, TradePlan, TradePlayer, TradeReceipt } from '../../lib/icariam/trade-types';
import { cityName, coordLabel, Field, RESOURCE, RESOURCES, Select } from './ui';

type Line = { resource: Resource; quantity: string };
const maxQuantity = 1_000_000_000_000;

function startingLines(stock?: Stock): Line[] {
  const rows = RESOURCES.flatMap((resource) => {
    const quantity = stock?.[resource];
    return quantity == null ? [] : [{ resource, quantity: String(quantity) }];
  });
  return rows.length ? rows : [{ resource: 'wine', quantity: '' }];
}

function cargo(lines: Line[]): Stock {
  return Object.fromEntries(lines.filter((line) => Number(line.quantity) > 0).map((line) => [line.resource, Number(line.quantity)]));
}

function CargoFields({ label, lines, update, disabled }: {
  label: string;
  lines: Line[];
  update: (value: Line[]) => void;
  disabled: boolean;
}) {
  const spare = RESOURCES.find((resource) => lines.every((line) => line.resource !== resource));
  function change(index: number, patch: Partial<Line>) {
    update(lines.map((line, at) => at === index ? { ...line, ...patch } : line));
  }
  return <fieldset className="trade-cargo-fields">
    <legend>{label}</legend>
    {lines.map((line, index) => <div className="trade-cargo-line" key={line.resource}>
      <Field label="Recurso"><Select value={line.resource} onChange={(resource) => change(index, { resource: resource as Resource })} disabled={disabled}>
        {RESOURCES.filter((resource) => resource === line.resource || lines.every((item) => item.resource !== resource))
          .map((resource) => <option value={resource} key={resource}>{RESOURCE[resource].label}</option>)}
      </Select></Field>
      <Field label="Cantidad"><input type="number" step={1} min={1} max={maxQuantity} inputMode="numeric" required
        value={line.quantity} onChange={(event) => change(index, { quantity: event.target.value })} disabled={disabled} /></Field>
      {lines.length > 1 && <button className="button secondary icon-button" type="button" disabled={disabled}
        aria-label={'Quitar ' + RESOURCE[line.resource].label} onClick={() => update(lines.filter((_, at) => at !== index))}><X size={16} aria-hidden="true" /></button>}
    </div>)}
    {spare && <button type="button" className="link-button" disabled={disabled}
      onClick={() => update([...lines, { resource: spare, quantity: '' }])}><Plus size={16} aria-hidden="true" />Añadir recurso</button>}
  </fieldset>;
}

function localDate(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf())) return '';
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

export type TradeFormMode = 'plan' | 'receipt';
export type TradeFormStart = { plan?: TradePlan; receipt?: TradeReceipt; direction?: TradeDirection };

export function TradeForm({ player, accountAlliance, data, mode, start, busy, onSave }: {
  player: TradePlayer;
  accountAlliance: string | null;
  data: DashboardState;
  mode: TradeFormMode;
  start: TradeFormStart;
  busy: boolean;
  onSave: (action: TradeAction) => Promise<boolean>;
}) {
  const { plan, receipt } = start;
  const [channel, setChannel] = useState<TradeChannel>(plan?.channel ?? receipt?.channel ?? 'barter');
  const [direction, setDirection] = useState<TradeDirection>(receipt?.direction ?? start.direction ?? 'outgoing');
  const [ownCityId, setOwnCity] = useState(plan?.ownCity.id ?? receipt?.ownCity?.id ?? data.cities[0]?.record_id ?? '');
  const [partnerCityId, setPartnerCity] = useState(plan?.partnerCity.key ?? receipt?.partnerCity?.key ?? (
    player.cities.length === 1 && !player.cities[0].needsReview ? player.cities[0].key : ''
  ));
  const [lines, setLines] = useState(startingLines(receipt?.cargo ?? (plan
    ? direction === 'outgoing' ? plan.remainingOutgoing : plan.remainingIncoming
    : undefined)));
  const [counter, setCounter] = useState(false);
  const [counterLines, setCounterLines] = useState(startingLines());
  const [gold, setGold] = useState(receipt?.gold == null ? '' : String(receipt.gold));
  const [notes, setNotes] = useState('');
  const [evidence, setEvidence] = useState(receipt?.evidence ?? '');
  const [reference, setReference] = useState(receipt?.reference ?? '');
  const [occurredAt, setOccurredAt] = useState(localDate(receipt?.occurredAt));
  const [state, setState] = useState<TradeReceipt['state']>('confirmed');
  const [error, setError] = useState('');
  const [intentId, setIntentId] = useState<string | null>(null);
  const operationLocked = Boolean(plan || receipt);
  const selectedCity = player.cities.find((city) => city.key === partnerCityId);
  const usableCities = new Map<string, TradePlayer['cities']>();
  for (const city of player.cities) {
    const key = coordLabel(city.x, city.y);
    const group = usableCities.get(key) ?? [];
    group.push(city);
    usableCities.set(key, group);
  }
  const needsAffiliation = !accountAlliance || !player.alliance;
  const otherAlliance = Boolean(accountAlliance && player.alliance && player.alliance.toUpperCase() !== accountAlliance.toUpperCase());
  const formDisabled = busy || (mode === 'plan' && (!selectedCity || selectedCity.needsReview || !ownCityId || (channel === 'barter' && otherAlliance)));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (formDisabled) return;
    const resources = cargo(lines);
    const goldTotal = channel === 'shop' && gold.trim() ? Number(gold) : null;
    let action: TradeAction;
    if (mode === 'plan') {
      const id = intentId ?? crypto.randomUUID();
      if (!intentId) setIntentId(id);
      const expected = channel === 'barter' && counter ? cargo(counterLines) : {};
      action = {
        type: 'plan', intent_id: id, channel, player_key: player.key, partner_city_key: partnerCityId, own_city_id: ownCityId,
        outgoing: direction === 'outgoing' ? resources : expected, incoming: direction === 'incoming' ? resources : expected,
        gold: goldTotal, notes,
      };
    } else {
      if (receipt?.state === 'in_transit' && state === 'confirmed' && evidence.trim() === receipt.evidence) {
        setError('Añade la evidencia de llegada o de transacción al conciliar el movimiento.');
        return;
      }
      const date = new Date(occurredAt);
      if (!Number.isFinite(date.valueOf())) {
        setError('Revisa la fecha y hora del movimiento.');
        return;
      }
      action = {
        type: 'receipt', channel, player_key: player.key, partner_city_key: partnerCityId || null, own_city_id: ownCityId || null,
        plan_id: plan?.id ?? receipt?.planId ?? null, direction, cargo: resources, gold: goldTotal, state,
        occurred_at: date.toISOString(), reference, evidence, expected_revision: receipt?.revision,
      };
    }
    if (await onSave(action) && mode === 'plan') {
      setIntentId(null);
      setLines(startingLines());
      setCounter(false);
      setCounterLines(startingLines());
      setNotes('');
      setGold('');
    }
  }

  return <form className="trade-form" onSubmit={(event) => { void submit(event); }}>
    <div className="trade-fields">
      <Field label="Canal"><Select value={channel} onChange={(value) => setChannel(value as TradeChannel)} disabled={busy || operationLocked}>
        <option value="barter">Trueque de alianza</option><option value="shop">Tienda</option>
      </Select></Field>
      <Field label="Operación"><Select value={direction} onChange={(value) => setDirection(value as TradeDirection)} disabled={busy || operationLocked}>
        <option value="outgoing">{channel === 'shop' ? 'Venta' : 'Enviar recursos'}</option>
        <option value="incoming">{channel === 'shop' ? 'Compra' : 'Recibir recursos'}</option>
      </Select></Field>
      <Field label={direction === 'outgoing' ? 'Ciudad de salida' : 'Ciudad propia receptora'}>
        <Select value={ownCityId} onChange={setOwnCity} disabled={busy}>
          <option value="">{mode === 'plan' ? 'Selecciona ciudad propia' : 'Ciudad sin registrar'}</option>
          {data.cities.map((city) => <option key={city.record_id} value={city.record_id}>{cityName(city)}</option>)}
        </Select>
      </Field>
      <Field label={direction === 'outgoing' ? 'Ciudad de destino' : 'Ciudad del otro jugador'}>
        <Select value={partnerCityId} onChange={setPartnerCity} disabled={busy}>
          <option value="">{mode === 'plan' ? 'Selecciona ciudad e isla' : 'Ciudad sin registrar'}</option>
          {[...usableCities.entries()].map(([island, group]) => <optgroup key={island} label={'Isla ' + island}>
            {group.map((city) => <option key={city.key} value={city.key} disabled={city.needsReview}>
              {city.name} {island}{city.needsReview ? ' · Por verificar' : group.filter((item) => item.name === city.name).length > 1 ? ' · ID ' + city.gameCityId : ''}
            </option>)}
          </optgroup>)}
        </Select>
      </Field>
    </div>
    {mode === 'plan' && channel === 'barter' && (needsAffiliation || otherAlliance) && <p className="trade-note">
      {otherAlliance ? 'Para un trueque, elige a un miembro de tu alianza.' : 'La afiliación queda pendiente de comprobar antes de enviar.'}
    </p>}
    {mode === 'plan' && !player.cities.some((city) => !city.needsReview) && <p className="trade-note">
      WORLDLORD necesita completar las ciudades de este jugador para preparar el intercambio.
    </p>}
    <CargoFields label={direction === 'outgoing' ? 'Recursos que das' : 'Recursos que recibes'} lines={lines} update={setLines} disabled={busy} />
    {mode === 'plan' && channel === 'barter' && <>
      <label className="check"><input type="checkbox" checked={counter} onChange={(event) => setCounter(event.target.checked)}
        disabled={busy} />Añadir la contraprestación acordada</label>
      {counter && <CargoFields label={direction === 'outgoing' ? 'Recursos que esperas recibir' : 'Recursos que aportarás'}
        lines={counterLines} update={setCounterLines} disabled={busy} />}
    </>}
    {channel === 'shop' && <Field label={mode === 'plan' ? 'Oro total previsto (opcional)' : 'Oro total del comprobante (opcional)'}>
      <input type="number" min={1} max={maxQuantity} step={1} value={gold} onChange={(event) => setGold(event.target.value)} disabled={busy} />
    </Field>}
    {mode === 'plan' ? <Field label="Condiciones del intercambio (opcional)">
      <textarea rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={busy} />
    </Field> : <>
      <div className="trade-fields">
        <Field label="Fecha y hora del movimiento"><input type="datetime-local" value={occurredAt} step={1} required
          onChange={(event) => setOccurredAt(event.target.value)} disabled={busy} /></Field>
        <Field label="Estado del movimiento"><Select value={state} onChange={(value) => setState(value as TradeReceipt['state'])} disabled={busy || receipt?.state === 'confirmed'}>
          <option value="confirmed">Confirmado</option><option value="in_transit">En tránsito</option>
        </Select></Field>
      </div>
      <Field label="Referencia de movimiento o transacción" hint="Introduce el ID del juego o una referencia única del comprobante.">
        <input value={reference} onChange={(event) => setReference(event.target.value)} required maxLength={100} disabled={busy || Boolean(receipt)} />
      </Field>
      <Field label="Evidencia del movimiento">
        <textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} required maxLength={500} rows={2} disabled={busy} />
      </Field>
    </>}
    {error && <p className="notice warning" role="alert">{error}</p>}
    <div className="trade-form-end">
      <button className="button primary" disabled={formDisabled} type="submit"><Save size={17} aria-hidden="true" />
        {mode === 'plan' ? 'Guardar plan' : receipt ? 'Conciliar movimiento' : 'Registrar movimiento'}</button>
    </div>
  </form>;
}
