'use client';

import { CalendarClock } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Account, City, JournalEntry, LedgerRecord } from '../../lib/icariam/dashboard-types';
import { executionDashboard, type ExecutionOrder, type ExecutionTurn, type OrderStage } from '../../lib/icariam/execution-dashboard';
import { Empty, n } from './ui';
import './execution.css';

const turnLabels: Record<ExecutionTurn['stage'], string> = {
  scheduled: 'Programado', unrecorded: 'Sin apertura registrada', open: 'Abierto',
  access_blocked: 'Bloqueado por acceso', executed: 'Ejecutado',
  closed_without_orders: 'Cerrado sin órdenes acreditadas', partial: 'Registro parcial', failed: 'Fallido',
};
const orderLabels: Record<OrderStage, string> = {
  queued: 'En cola', building: 'En construcción', completed: 'Terminada', loading: 'En carga',
  sailing: 'Navegando', delivered: 'Entregado', returned: 'Mercantes de vuelta', issued: 'Inicio acreditado',
  approval: 'Requiere visto bueno', reconcile: 'Pendiente de conciliar', failed: 'Fallida', pending: 'Pendiente',
};
const costLabels: Record<string, string> = {
  wood: 'madera', wine: 'vino', marble: 'mármol', crystal: 'cristal', sulfur: 'azufre',
  gold: 'oro', ambrosia: 'Ambrosía', merchant_ships: 'mercantes', freighters: 'cargueros',
  construction_queue: 'huecos de cola', action_points: 'puntos de acción',
};

function costLabel(order: ExecutionOrder) {
  return order.cost.map(([key, amount]) => {
    const name = key.split(':').at(-1) ?? key;
    return n(amount) + ' ' + (costLabels[name] ?? name.replaceAll('_', ' '));
  }).join(' · ');
}

export function ExecutionPanel({ account, cities, entries, openRecord }: {
  account: LedgerRecord<Account> | null;
  cities: LedgerRecord<City>[];
  entries: LedgerRecord<JournalEntry>[];
  openRecord: (id: string) => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const model = useMemo(() => executionDashboard(entries, new Map(cities.map((city) =>
    [city.record_id, city.data.name ?? city.record_id])), Date.now()), [entries, cities]);
  const zone = account?.data.time_zone ?? 'Europe/Madrid';
  const dates = useMemo(() => {
    const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
    try { return new Intl.DateTimeFormat('es-ES', { ...options, timeZone: zone }); }
    catch { return new Intl.DateTimeFormat('es-ES', { ...options, timeZone: 'Europe/Madrid' }); }
  }, [zone]);
  const turnOptions = model.scheduled ? [model.scheduled, ...model.turns] : model.turns;
  const turn = turnOptions.find((item) => item.id === selectedId) ?? model.turns[0] ?? model.scheduled;
  const approvals = model.approvals.filter((item) => !turn?.orders.some((order) => order.stage === 'approval'
    && (item.entryId ?? item.id) === (order.entryId ?? order.id)));
  const date = (value?: string) => value ? <time dateTime={value}>{dates.format(new Date(value))}</time> : 'Sin registrar';

  if (!account) return null;
  return <div className="execution-page">
    <section className="hero-dash execution-hero">
      <div>
        <p className="overline">{account.data.world ?? 'Ikariam'} · EXECUTOR</p>
        <h1>Turnos</h1>
      </div>
      {model.scheduled && <button className="execution-next" type="button" onClick={() => setSelectedId(model.scheduled?.id ?? '')}>
        <CalendarClock size={23} aria-hidden="true" />
        <span><small>{model.scheduled.stage === 'scheduled' ? 'Próximo turno' : 'Última programación sin apertura'}</small>
          <strong>{date(model.scheduled.scheduledAt)}</strong></span>
      </button>}
    </section>

    {approvals.length > 0 && <section className="panel execution-approvals" aria-labelledby="turn-approvals">
      <h2 id="turn-approvals">Visto bueno pendiente</h2>
      <ul>{approvals.map((order) => <li key={order.id}>
        <strong>{order.title}</strong>
        {order.cost.length > 0 && <span>{costLabel(order)}</span>}
        <p>{order.detail}</p>
        {order.entryId && <button className="link-button" type="button" onClick={() => openRecord(order.entryId!)}>Ver registro</button>}
      </li>)}</ul>
    </section>}

    {turn ? <section className="panel execution-turn" aria-labelledby="turn-details">
      <div className="execution-turn-head">
        <div>
          <p className={'execution-status is-' + turn.stage}>{turnLabels[turn.stage]}</p>
          <h2 id="turn-details">{turn.title}</h2>
        </div>
        <label>Turno
          <select value={turn.id} onChange={(event) => setSelectedId(event.target.value)}>
            {turnOptions.map((item) => {
              const when = item.scheduledAt ?? item.openedAt ?? item.closedAt ?? item.recordedAt;
              return <option key={item.id} value={item.id}>
                {when ? dates.format(new Date(when)) + ' · ' : ''}{turnLabels[item.stage]}
              </option>;
            })}
          </select>
        </label>
      </div>
      <dl className="execution-times">
        <div><dt>Hora programada</dt><dd>{date(turn.scheduledAt)}</dd></div>
        <div><dt>Apertura real</dt><dd>{date(turn.openedAt)}</dd></div>
        <div><dt>Cierre</dt><dd>{date(turn.closedAt)}</dd></div>
        <div><dt>Órdenes acreditadas</dt><dd>{n(turn.verifiedOrders)}</dd></div>
      </dl>
      <p className="execution-access">
        <strong>{turn.access === 'verified' ? 'Acceso verificado' : turn.access === 'blocked' ? 'Acceso bloqueado' : 'Acceso sin comprobar'}</strong>
        {turn.accessAt && <> · {date(turn.accessAt)}</>}
        {turn.detail && <span>{turn.detail}</span>}
      </p>
      {turn.continuity?.confirmedClose && turn.continuity.journalState !== 'published' && <p className="execution-access">
        Cierre acreditado. {turn.continuity.journalState === 'unknown' ? 'Publicación del diario sin comprobar.' : 'Solo queda publicar el diario.'} No repetir órdenes.
      </p>}
      {turn.continuity?.delaySeconds != null && <p className="execution-access">
        Diferencia entre apertura y programación: {n(turn.continuity.delaySeconds)} s.
        {turn.continuity.policyRevision && <> Regla de turno: {turn.continuity.policyRevision}.</>}
      </p>}
      {(turn.sameOccurrence ?? 0) > 1 && <p className="execution-access">
        Hay {turn.sameOccurrence} registros para la misma hora programada. Conciliar antes de contar turnos distintos.
      </p>}
      {turn.continuity?.next === 'reconcile_before_retry' && <p className="execution-access">
        Hay órdenes sin efecto comprobado. Conciliarlas antes de volver a emitirlas.
      </p>}
      <h3>Órdenes del turno</h3>
      {turn.orders.length > 0 ? <div className="execution-table">
        <table>
          <thead><tr><th scope="col">Orden</th><th scope="col">Estado</th><th scope="col">Evidencia o pendiente</th></tr></thead>
          <tbody>{turn.orders.map((order) => <tr key={order.id}>
            <th scope="row">
              {order.entryId ? <button className="link-button" type="button" onClick={() => openRecord(order.entryId!)}>{order.title}</button> : order.title}
              {order.stage === 'approval' && order.cost.length > 0 && <small>{costLabel(order)}</small>}
            </th>
            <td><span className={'execution-status is-' + order.stage}>{orderLabels[order.stage]}</span></td>
            <td>
              {order.evidenceAt && <span>{date(order.evidenceAt)}</span>}
              {order.detail && <span>{order.detail}</span>}
              {!order.evidenceAt && !order.detail && '—'}
            </td>
          </tr>)}</tbody>
        </table>
      </div> : <Empty>Este turno todavía no tiene órdenes registradas.</Empty>}
    </section> : <section className="panel"><Empty>Todavía no hay turnos registrados para esta cuenta.</Empty></section>}
  </div>;
}
