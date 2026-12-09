'use client';

import { ClipboardCheck, History } from 'lucide-react';
import type { Stock } from '../../lib/icariam/dashboard-types';
import type { TradeChannel, TradeDirection, TradeLedger, TradeLedgerItem, TradePlan, TradeReceipt } from '../../lib/icariam/trade-types';
import { coordLabel, Empty, n, RESOURCE, ResourceMark, RESOURCES, time } from './ui';

const planLabels: Record<TradePlan['state'], string> = {
  pending: 'Pendiente', in_transit: 'En tránsito', partial: 'Parcial', completed: 'Completado', cancelled: 'Cancelado',
};

function CargoSummary({ stock }: { stock: Stock }) {
  return <div className="trade-cargo-summary">{RESOURCES.flatMap((resource) => {
    const quantity = stock[resource];
    return quantity == null ? [] : [<span key={resource}><ResourceMark resource={resource} size={16} />
      {n(quantity)} {RESOURCE[resource].label.toLowerCase()}</span>];
  })}</div>;
}

function TradeCard({ item, onLog, onReconcile, onCancel, busy }: {
  item: TradeLedgerItem;
  onLog: (plan: TradePlan, direction: TradeDirection) => void;
  onReconcile: (receipt: TradeReceipt) => void;
  onCancel: (plan: TradePlan) => void;
  busy: boolean;
}) {
  const isPlan = item.type === 'trade_plan';
  const route = [item.ownCity?.name, item.partnerCity && item.partnerCity.name + ' ' + coordLabel(item.partnerCity.x, item.partnerCity.y)].filter(Boolean);
  const title = isPlan ? 'Plan con ' + item.partner.name
    : item.direction === 'outgoing' ? 'Entrega a ' + item.partner.name : 'Recepción de ' + item.partner.name;
  const label = isPlan ? planLabels[item.state] : item.type === 'unclassified' ? 'Por clasificar' : item.state === 'confirmed' ? 'Confirmado' : 'En tránsito';
  const channel = item.type === 'unclassified' ? 'Movimiento histórico' : item.channel === 'barter' ? 'Trueque de alianza' : 'Tienda';
  const complete = item.type !== 'unclassified' && (item.state === 'completed' || item.state === 'confirmed');
  const open = isPlan && item.state !== 'completed' && item.state !== 'cancelled';
  return <li className="trade-record">
    <div className="trade-record-head"><div><strong>{title}</strong><small>{channel} · {time(item.date)}</small></div>
      <span className="trade-status" data-state={complete ? 'done' : undefined}>{label}</span></div>
    {route.length > 0 && <p className="quiet">{route.join(' · ')}</p>}
    {isPlan ? <>
      {Object.keys(item.outgoing).length > 0 && <div className="trade-record-side"><span>Damos</span><CargoSummary stock={item.outgoing} /></div>}
      {Object.keys(item.incoming).length > 0 && <div className="trade-record-side"><span>Recibimos</span><CargoSummary stock={item.incoming} /></div>}
    </> : <CargoSummary stock={item.cargo} />}
    {item.type !== 'unclassified' && item.gold != null && <small className="quiet">{n(item.gold)} oro</small>}
    {isPlan && item.notes && <p className="trade-record-notes">{item.notes}</p>}
    {!isPlan && <details className="trade-evidence">
      <summary>Comprobante · {item.reference}</summary><p>{item.evidence}</p>
    </details>}
    {open && <div className="trade-record-actions">
      {Object.keys(item.remainingOutgoing).length > 0 && <button className="link-button" type="button" disabled={busy}
        onClick={() => onLog(item, 'outgoing')}>Registrar entrega</button>}
      {Object.keys(item.remainingIncoming).length > 0 && <button className="link-button" type="button" disabled={busy}
        onClick={() => onLog(item, 'incoming')}>Registrar recepción</button>}
      <button className="link-button" type="button" disabled={busy} onClick={() => onCancel(item)}>Cancelar plan</button>
    </div>}
    {item.type === 'trade_receipt' && item.state === 'in_transit' && <button className="link-button" type="button" disabled={busy}
      onClick={() => onReconcile(item)}><ClipboardCheck size={16} aria-hidden="true" />Conciliar movimiento</button>}
  </li>;
}

export function TradeHistory({ player, allPlayers, togglePlayers, channel, setChannel, ledger, pending, error, refresh,
  offset, setOffset, onLog, onReconcile, onCancel, busy }: {
  player: string | null;
  allPlayers: boolean;
  togglePlayers: () => void;
  channel: TradeChannel | '';
  setChannel: (channel: TradeChannel | '') => void;
  ledger: TradeLedger | null;
  pending: boolean;
  error?: string;
  refresh: () => void;
  offset: number;
  setOffset: (offset: number) => void;
  onLog: (plan: TradePlan, direction: TradeDirection) => void;
  onReconcile: (receipt: TradeReceipt) => void;
  onCancel: (plan: TradePlan) => void;
  busy: boolean;
}) {
  return <section className="panel trade-history" aria-labelledby="trade-history-heading" aria-busy={pending}>
    <div className="card-head trade-history-head">
      <span className="feature-icon"><History size={21} aria-hidden="true" /></span>
      <div><h3 id="trade-history-heading">{player && !allPlayers ? 'Historial de ' + player : 'Historial del imperio'}</h3>
        {ledger && <p>{n(ledger.confirmed)} movimientos confirmados · {n(ledger.openPlans)} planes abiertos</p>}</div>
    </div>
    {player && <button type="button" className="link-button trade-history-scope" onClick={togglePlayers}>
      {allPlayers ? 'Ver historial de ' + player : 'Ver todos los jugadores'}
    </button>}
    <div className="segmented trade-channel" role="group" aria-label="Canal del historial">
      <button type="button" aria-pressed={channel === ''} onClick={() => setChannel('')}>Todos</button>
      <button type="button" aria-pressed={channel === 'shop'} onClick={() => setChannel('shop')}>Tienda</button>
      <button type="button" aria-pressed={channel === 'barter'} onClick={() => setChannel('barter')}>Trueque</button>
    </div>
    {error && <div className="trade-message" role="alert">{error} <button type="button" className="link-button" onClick={refresh}>Reintentar</button></div>}
    {pending && !ledger && <p className="quiet" role="status">Cargando historial…</p>}
    {ledger && <>
      <table className="trade-totals">
        <caption>Totales confirmados por recurso</caption>
        <thead><tr><th scope="col">Recurso</th><th scope="col">Dado</th><th scope="col">Recibido</th></tr></thead>
        <tbody>{RESOURCES.map((resource) => <tr key={resource}>
          <th scope="row"><span><ResourceMark resource={resource} size={16} />{RESOURCE[resource].label}</span></th>
          <td>{n(ledger.given[resource] ?? 0)}</td><td>{n(ledger.received[resource] ?? 0)}</td>
        </tr>)}</tbody>
      </table>
      {ledger.records.length > 0 ? <ul className="trade-records">
        {ledger.records.map((item) => <TradeCard key={item.id} item={item} onLog={onLog} onReconcile={onReconcile} onCancel={onCancel} busy={busy} />)}
      </ul> : <Empty>Aún no hay movimientos ni planes registrados en esta vista.</Empty>}
      {(offset > 0 || ledger.nextOffset != null) && <div className="trade-paging">
        {offset > 0 && <button type="button" className="button secondary" onClick={() => setOffset(Math.max(0, offset - 12))}>Más recientes</button>}
        {ledger.nextOffset != null && <button type="button" className="button secondary" onClick={() => setOffset(ledger.nextOffset!)}>Más antiguos</button>}
      </div>}
    </>}
  </section>;
}
