'use client';

import { ArrowDownLeft, ArrowUpRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import type { PlayerResources, ResourcePartners } from '../../lib/icariam/diplomacy-resources';
import { Empty, External, RESOURCE, RESOURCES, ResourceMark, n, time } from './ui';

type Load<T> = { data: T } | { error: string } | null;
const sourceNames = { log: 'Intendente', sheet: 'Excel de MAYOR', commerce: 'Comercio', census: 'Titular según censo de Atlas' };

function useResourceView<T>(accountId: string, playerKey?: string, refresh = 0) {
  const [result, setResult] = useState<Load<T>>(null);
  useEffect(() => {
    const request = new AbortController();
    const query = new URLSearchParams({ account_id: accountId, view: 'resources' });
    if (playerKey) {
      query.set('player_key', playerKey);
      query.set('limit', '12');
    }
    setResult(null);
    fetch('/api/dashboard/trade?' + query, { signal: request.signal, cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          const message = (body as { message?: string } | null)?.message;
          throw new Error(message || 'No se pudo consultar el registro de recursos.');
        }
        return body as T;
      })
      .then((data) => { if (!request.signal.aborted) setResult({ data }); })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setResult({ error: error instanceof Error ? error.message : 'Error de lectura del registro.' });
      });
    return () => request.abort();
  }, [accountId, playerKey, refresh]);
  return result;
}

export function useResourcePartners(accountId: string) {
  return useResourceView<ResourcePartners>(accountId);
}

function Totals({ balance }: { balance: PlayerResources }) {
  return <>
    <div className="table-wrap diplo-table diplo-resource-totals">
      <table>
        <thead><tr><th scope="col">Recurso</th>
          <th scope="col"><span><ArrowUpRight size={16} aria-hidden="true" />Enviados</span>
            <small>{n(balance.outgoingCount)} {balance.outgoingCount === 1 ? 'entrega' : 'entregas'}</small></th>
          <th scope="col"><span><ArrowDownLeft size={16} aria-hidden="true" />Recibidos</span>
            <small>{n(balance.incomingCount)} {balance.incomingCount === 1 ? 'entrega' : 'entregas'}</small></th>
        </tr></thead>
        <tbody>{RESOURCES.map(resource => <tr key={resource}>
          <th scope="row"><span><ResourceMark resource={resource} size={19} />{RESOURCE[resource].label}</span></th>
          <td>{n(balance.given[resource] ?? 0)}</td>
          <td>{n(balance.received[resource] ?? 0)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!balance.count && <p className="quiet">Sin entregas confirmadas con este jugador en el historial disponible.</p>}
    {balance.records.length > 0 && <details className="diplo-resource-history">
      <summary>{balance.count > balance.records.length ? 'Últimos movimientos' : 'Ver movimientos'} <small>{n(balance.records.length)} de {n(balance.count)}</small></summary>
      <ul className="diplo-records">{balance.records.map(record => {
        const incoming = record.direction === 'incoming';
        const local = record.ownCity?.name;
        const remote = record.otherCity?.name;
        const route = [incoming ? remote : local, incoming ? local : remote].filter(Boolean).join(' → ');
        return <li key={record.id} className="diplo-record">
          <div className="diplo-record-head">
            <strong>{incoming ? 'Recibido' : 'Enviado'}{route && ' · ' + route}</strong>
            <small>{time(record.date, true)}</small>
          </div>
          <div className="diplo-cargo">{RESOURCES.filter(id => record.cargo[id]).map(id =>
            <span key={id}><ResourceMark resource={id} size={16} />{n(record.cargo[id])} {RESOURCE[id].label.toLowerCase()}</span>)}</div>
          <div className="diplo-labels">{record.sources.map(source => <small className="diplo-status" key={source}>{sourceNames[source]}</small>)}</div>
        </li>;
      })}</ul>
    </details>}
    {(balance.coverage.logAt || balance.coverage.sheetAt) && <div className="diplo-resource-sources quiet">
      {balance.coverage.logAt && <span>Intendente consultado el {time(balance.coverage.logAt, true)}</span>}
      {balance.coverage.sheetAt && <span>Excel actualizado el {time(balance.coverage.sheetAt, true)}
        {balance.coverage.sheetUrl && <> · <External href={balance.coverage.sheetUrl}>Registro MAYOR</External></>}</span>}
    </div>}
  </>;
}

export function RelationshipResources({ accountId, player, onClose, headingRef }: {
  accountId: string; player: { key: string; name: string };
  onClose: () => void; headingRef: Ref<HTMLHeadingElement>;
}) {
  const [refresh, setRefresh] = useState(0);
  const result = useResourceView<PlayerResources>(accountId, player.key, refresh);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [player.key]);
  return <section ref={panel} className="panel diplo-resource-panel" id="diplo-player-resources" aria-labelledby="diplo-resource-title">
    <div className="card-head diplo-resource-head">
      <div>
        <h3 ref={headingRef} id="diplo-resource-title" tabIndex={-1}>Intercambios con {player.name}</h3>
        <p>Recursos de entregas confirmadas.</p>
      </div>
      <div className="diplo-resource-actions">
        <button type="button" className="link-button" disabled={!result}
          onClick={() => setRefresh(previous => previous + 1)}>Actualizar</button>
        <button type="button" className="diplo-resource-close" aria-label="Cerrar intercambios" onClick={onClose}>
          <X size={21} aria-hidden="true" />
        </button>
      </div>
    </div>
    {result == null ? <p className="quiet" role="status">Cargando movimientos…</p>
      : 'error' in result ? <Empty>{result.error}</Empty> : <Totals balance={result.data} />}
  </section>;
}
