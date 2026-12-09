'use client';

import { BookOpen, Handshake, Search, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DashboardState } from '../../lib/icariam/dashboard-types';
import type { TradeAction, TradeChannel, TradeDirection, TradeDirectory, TradeLedger, TradePlan, TradePlayer, TradeReceipt } from '../../lib/icariam/trade-types';
import { TradeForm, type TradeFormMode, type TradeFormStart } from './trade-form';
import { TradeHistory } from './trade-history';
import { MarketPilot } from './market-pilot';
import { Empty, n, time } from './ui';
import './trade.css';

const endpoint = '/api/dashboard/trade';

async function responseJson<T>(response: Response): Promise<T> {
  const json = await response.json().catch(() => null);
  if (!response.ok || !json) {
    throw Error((json as { message?: string } | null)?.message ?? 'No se ha podido abrir el registro de comercio.');
  }
  return json as T;
}

function useTradeRead<T>(query: string, refresh: number, delay = 0) {
  const [result, setResult] = useState<{ key: string; value?: T; error?: string }>();
  const key = query + ':' + refresh;
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(endpoint + '?' + query, { signal: controller.signal, cache: 'no-store' });
        const value = await responseJson<T>(response);
        if (!controller.signal.aborted) setResult({ key, value });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'Error al consultar el comercio.' });
      }
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [delay, key, query]);
  return { value: result?.key === key ? result.value : undefined, error: result?.key === key ? result.error : undefined, pending: result?.key !== key };
}

function PlayerSearch({ query, search, allies, setAllies, directory, pending, error, choose, request, requestName, busy }: {
  query: string;
  search: (value: string) => void;
  allies: boolean;
  setAllies: (value: boolean) => void;
  directory?: TradeDirectory;
  pending: boolean;
  error?: string;
  choose: (player: TradePlayer) => void;
  request: (name: string) => void;
  requestName?: string;
  busy: boolean;
}) {
  const [offsetShown, setOffsetShown] = useState(false);
  const players = directory?.players ?? [];
  const visible = offsetShown ? players : players.slice(0, 6);
  const name = query.trim();
  return <div className="trade-directory">
    <div className="trade-directory-controls">
      <label className="field trade-search"><span>Jugador</span><span className="trade-search-input"><Search size={18} aria-hidden="true" />
        <input type="search" autoComplete="off" maxLength={100} value={query} placeholder="Buscar por nombre"
          onChange={(event) => { setOffsetShown(false); search(event.target.value); }} /></span></label>
      <div className="segmented" role="group" aria-label="Alcance del directorio">
        <button type="button" aria-pressed={!allies} onClick={() => { setOffsetShown(false); setAllies(false); }}>Todos</button>
        <button type="button" aria-pressed={allies} onClick={() => { setOffsetShown(false); setAllies(true); }}><UsersRound size={15} aria-hidden="true" />Aliados</button>
      </div>
    </div>
    {directory && <p className="quiet trade-directory-meta">WORLDLORD · {directory.complete ? 'Catálogo completo' : 'Catálogo parcial'} · {n(directory.catalogSize)} jugadores observados
      {directory.accountAlliance && ' · ' + n(directory.allyCount) + ' de ' + directory.accountAlliance}</p>}
    {error && <p className="trade-message" role="alert">{error}</p>}
    {pending && <p className="quiet" role="status">Consultando WORLDLORD…</p>}
    {!pending && !error && !visible.length && <p className="trade-note">
      {allies ? 'La búsqueda no tiene coincidencias verificadas en tu alianza.' : 'El catálogo de WORLDLORD no tiene coincidencias para esta búsqueda.'}
    </p>}
    {visible.length > 0 && <ul className="trade-player-results" aria-label="Jugadores encontrados">
      {visible.map((player) => <li key={player.key}><button type="button" onClick={() => choose(player)}>
        <span><strong>{player.name}</strong>{player.alliance && <small>[{player.alliance}]</small>}</span>
        <small>{n(player.cities.length)} {player.cities.length === 1 ? 'ciudad' : 'ciudades'}</small>
      </button></li>)}
    </ul>}
    {players.length > visible.length && <button type="button" className="link-button" onClick={() => setOffsetShown(true)}>Mostrar más coincidencias</button>}
    {!!directory && directory.total > players.length && <p className="quiet">Afina la búsqueda para reducir las {n(directory.total)} coincidencias.</p>}
    {!pending && name.length >= 2 && !players.some((player) => player.name.toLowerCase() === name.toLowerCase() && player.cities.some((city) => !city.needsReview)) && <button
      type="button" className="button secondary trade-lookup" disabled={busy} onClick={() => request(name)}>
      <BookOpen size={16} aria-hidden="true" />Pedir ficha de {name}
    </button>}
    {requestName && <small className="trade-requested" role="status">Ficha de {requestName} solicitada a WORLDLORD.</small>}
  </div>;
}

export function PlanningTrade({ data }: { data: DashboardState }) {
  const accountId = data.account?.record_id ?? '';
  const [query, setQuery] = useState('');
  const [allies, setAllies] = useState(false);
  const [selected, setSelected] = useState<TradePlayer | null>(null);
  const [allPlayers, setAllPlayers] = useState(false);
  const [mode, setMode] = useState<TradeFormMode>('plan');
  const [start, setStart] = useState<TradeFormStart>({});
  const [formVersion, setFormVersion] = useState(0);
  const [channel, setChannel] = useState<TradeChannel | ''>('');
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [requestName, setRequestName] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const directoryRead = useTradeRead<TradeDirectory>(new URLSearchParams({
    account_id: accountId, view: 'directory', search: query.trim(), allies_only: String(allies), limit: '20',
  }).toString(), refresh, 200);
  const historyUrl = new URLSearchParams({ account_id: accountId, view: 'ledger', limit: '12', offset: String(offset) });
  if (selected && !allPlayers) historyUrl.set('player_key', selected.key);
  if (channel) historyUrl.set('channel', channel);
  const historyRead = useTradeRead<TradeLedger>(historyUrl.toString(), refresh);
  const directory = directoryRead.value;

  function choose(player: TradePlayer) {
    setSelected(player);
    setAllPlayers(false);
    setOffset(0);
    setStart({});
    setFeedback(undefined);
  }

  async function save(action: TradeAction) {
    if (busy) return false;
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_id: accountId, action }) });
      if (response.status === 409) setRefresh((value) => value + 1);
      await responseJson(response);
      if (action.type === 'request_player') {
        setRequestName(action.name);
      } else {
        setOffset(0);
        setRefresh((value) => value + 1);
        if (action.type === 'receipt') {
          setStart({});
          setFormVersion((value) => value + 1);
        }
        setFeedback({ error: false, text: action.type === 'plan' ? 'Plan guardado para su evaluación en un turno.'
          : action.type === 'cancel' ? 'Plan cancelado.' : 'Movimiento registrado.' });
      }
      return true;
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : 'No se ha podido guardar el cambio.' });
      return false;
    } finally { setBusy(false); }
  }

  function log(planOrReceipt: TradePlan | TradeReceipt, direction: TradeDirection) {
    const city = planOrReceipt.partnerCity;
    choose({ ...planOrReceipt.partner, cities: city ? [city] : [], observedAt: city?.observedAt ?? null });
    setMode('receipt');
    setStart(planOrReceipt.type === 'trade_plan' ? { plan: planOrReceipt, direction } : { receipt: planOrReceipt });
    window.requestAnimationFrame(() => heading.current?.focus());
  }

  return <div className="trade-page">
    <section className="panel trade-intro">
      <span className="feature-icon"><Handshake size={23} aria-hidden="true" /></span>
      <div><h2>Comercio</h2><p>Prepara compras, ventas y trueques. Consulta lo que has dado y recibido de cada jugador.</p></div>
    </section>
    <MarketPilot data={data} />
    <div className="trade-grid">
      <section className="panel trade-workspace" aria-labelledby="trade-form-heading">
        <div className="card-head"><div><h3 id="trade-form-heading" tabIndex={-1} ref={heading}>{mode === 'plan' ? 'Preparar un intercambio' : 'Registrar un movimiento'}</h3>
          <p>Selecciona al jugador y, después, la ciudad y los recursos.</p></div></div>
        <div className="segmented trade-mode" role="group" aria-label="Acción de comercio">
          <button type="button" aria-pressed={mode === 'plan'} onClick={() => { setMode('plan'); setStart({}); }}>Preparar plan</button>
          <button type="button" aria-pressed={mode === 'receipt'} onClick={() => { setMode('receipt'); setStart({}); }}>Registrar comprobante</button>
        </div>
        {feedback && <p className="trade-message" data-error={feedback.error} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
        {!selected ? <PlayerSearch query={query} search={setQuery} allies={allies} setAllies={setAllies} directory={directory}
          pending={directoryRead.pending} error={directoryRead.error} choose={choose} request={(name) => { void save({ type: 'request_player', name }); }}
          requestName={requestName} busy={busy} /> : <>
          <div className="trade-selected"><div><strong>{selected.name}{selected.alliance && ' · [' + selected.alliance + ']'}</strong>
            <small>{selected.observedAt ? 'Observado el ' + time(selected.observedAt) : 'Ficha de WORLDLORD'}</small></div>
            <button type="button" className="link-button" onClick={() => { setSelected(null); setStart({}); setOffset(0); }}>Cambiar jugador</button>
          </div>
          {!selected.cities.some((city) => !city.needsReview) && mode === 'plan' && <button className="button secondary trade-lookup" type="button" disabled={busy}
            onClick={() => { void save({ type: 'request_player', name: selected.name }); }}>Pedir ficha de ciudades a WORLDLORD</button>}
          {requestName === selected.name && <small className="trade-requested" role="status">Ficha solicitada a WORLDLORD.</small>}
          {accountId ? <TradeForm key={[selected.key, mode, start.plan?.id, start.receipt?.id, start.direction, formVersion].join(':')}
            player={selected} accountAlliance={directory?.accountAlliance ?? null} data={data} mode={mode} start={start} busy={busy} onSave={save} />
            : <Empty>Selecciona tu cuenta de Ikariam.</Empty>}
        </>}
      </section>
      <TradeHistory player={selected?.name ?? null} allPlayers={allPlayers} togglePlayers={() => { setAllPlayers(!allPlayers); setOffset(0); }}
        channel={channel} setChannel={(value) => { setChannel(value); setOffset(0); }}
        ledger={historyRead.value ?? null} pending={historyRead.pending} error={historyRead.error} refresh={() => setRefresh((value) => value + 1)}
        offset={offset} setOffset={setOffset} busy={busy} onLog={log} onReconcile={(receipt) => log(receipt, receipt.direction)}
        onCancel={(plan) => { void save({ type: 'cancel', plan_id: plan.id, expected_revision: plan.revision }); }} />
    </div>
  </div>;
}
