'use client';

import { Building2, ChevronRight, Handshake, Landmark, MapPin, ScrollText, Shield, Store } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardState } from '../../lib/icariam/dashboard-types';
import { readEmbassy } from '../../lib/icariam/diplomacy-embassy';
import { buildDiplomacyOverview, contractTypes } from '../../lib/icariam/diplomacy-overview';
import type { ContractType, DiplomacyOverview } from '../../lib/icariam/diplomacy-overview';
import { PlanningEmbassy } from './planning-diplomacy-embassy';
import { RelationshipResources, useResourcePartners } from './relationship-resources';
import { Switch } from '../ui/switch';
import { Empty, External, n, time } from './ui';
import './planning-diplomacy.css';

const PlanningAlliances = lazy(() => import('./planning-diplomacy-alliances').then((module) => ({ default: module.PlanningAlliances })));
const PlanningTrade = lazy(() => import('./trade-panel').then((module) => ({ default: module.PlanningTrade })));
type View = 'relationships' | 'alliances' | 'culture' | 'contracts' | 'embassy' | 'commerce';
type Agreement = DiplomacyOverview['contracts'][number];

const agreementLabels: Record<Agreement['state'], string> = {
  active: 'Vigente',
  scheduled: 'Próximo',
  review: 'Evidencia pendiente',
  proposed: 'Propuesto',
  expired: 'Vencido',
  revoked: 'Revocado',
};

function AgreementList({ agreements, empty }: { agreements: Agreement[]; empty: string }) {
  if (!agreements.length) return <Empty>{empty}</Empty>;
  return <ul className="diplo-records">{agreements.map((entry) => <li className="diplo-record" key={entry.id}>
    <div className="diplo-record-head">
      <div><h4>{entry.name}</h4>
        {(entry.alliance || entry.scope) && <p>{[entry.alliance, entry.scope].filter(Boolean).join(' · ')}</p>}</div>
      <span className="diplo-status" data-state={entry.state}>{agreementLabels[entry.state]}</span>
    </div>
    {(entry.start || entry.end) && <p className="quiet">{[
      entry.start && 'Desde ' + time(entry.start), entry.end && 'Hasta ' + time(entry.end),
    ].filter(Boolean).join(' · ')}</p>}
    {entry.terms && <p>{entry.terms}</p>}
    {entry.evidence && <details className="diplo-evidence"><summary>Evidencia</summary><p>{entry.evidence}</p></details>}
  </li>)}</ul>;
}

function playerKey(name: string) {
  return 'name:' + name.trim().normalize('NFC');
}

function Relationships({ diplomacy, accountId }: { diplomacy: DiplomacyOverview; accountId: string }) {
  const sources = useResourcePartners(accountId);
  const [selected, setSelected] = useState<{ key: string; name: string } | null>(null);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const known = new Set([...diplomacy.allies, ...diplomacy.relationships.filter(entry => entry.player)].map(entry => playerKey(entry.name).toLocaleLowerCase('es')));
  const data = sources && 'data' in sources ? sources.data : null;
  const relationships = [...diplomacy.relationships, ...(data?.partners ?? []).filter(entry =>
    !known.has(entry.key.toLocaleLowerCase('es'))).map(({ name, alliance }) => ({
    name, alliance, points: null, player: true, labels: ['Intercambios registrados'],
  }))];

  useEffect(() => {
    if (selected) panelHeading.current?.focus({ preventScroll: true });
    else returnTo.current?.focus({ preventScroll: true });
  }, [selected]);

  function choose(name: string, button: HTMLButtonElement) {
    const key = playerKey(name);
    returnTo.current = button;
    setSelected(current => current?.key === key ? null : { key, name });
  }

  function playerButton(name: string) {
    const open = selected?.key === playerKey(name);
    return <button type="button" className="diplo-player-link" aria-expanded={open}
      aria-controls={open ? 'diplo-player-resources' : undefined}
      onClick={(event) => { event.stopPropagation(); choose(name, event.currentTarget); }}>
      <span>{name}</span><ChevronRight size={17} aria-hidden="true" />
    </button>;
  }

  return <div className="diplo-stack"><div className="diplo-columns">
    <section className="panel" aria-labelledby="diplo-allies-title">
      <div className="card-head"><div><h3 id="diplo-allies-title">Aliados{diplomacy.alliance && ' de ' + diplomacy.alliance}</h3>
        {diplomacy.rosterAt && <p>Clasificación consultada el {time(diplomacy.rosterAt, true)}</p>}</div>
        {diplomacy.rosterSource && <External href={diplomacy.rosterSource}>Clasificación de Atlas</External>}
      </div>
      {diplomacy.allies.length ? <div className="table-wrap diplo-table">
        <table><thead><tr><th scope="col">Jugador</th><th scope="col" aria-sort="descending">Puntos totales</th><th scope="col">Puesto en Atlas</th></tr></thead>
          <tbody>{diplomacy.allies.map((ally) => <tr key={ally.name} className="diplo-player-row"
            data-selected={selected?.key === playerKey(ally.name)} onClick={(event) => event.currentTarget.querySelector('button')?.click()}>
            <th scope="row">{playerButton(ally.name)}</th><td>{n(ally.points)}</td><td>{n(ally.rank)}</td>
          </tr>)}</tbody></table>
      </div> : <Empty>El censo disponible aún no tiene aliados registrados.</Empty>}
    </section>
    <section className="panel" aria-labelledby="diplo-relationships-title">
      <div className="card-head"><div><h3 id="diplo-relationships-title">Otras relaciones</h3>
        <p>Acuerdos, contactos e intercambios registrados.</p></div></div>
      {relationships.length ? <ul className="diplo-records">{relationships.map((record) =>
        <li className={'diplo-record' + (record.player ? ' diplo-player-row' : '')} key={String(record.player) + ':' + record.name}
          data-selected={record.player && selected?.key === playerKey(record.name)}
          onClick={record.player ? (event) => event.currentTarget.querySelector('button')?.click() : undefined}>
          <div className="diplo-record-head"><div>{record.player ? playerButton(record.name) : <h4>{record.name}</h4>}
            {record.alliance && <p>{record.alliance}</p>}</div>
            {record.points != null && <small>{n(record.points)} puntos registrados</small>}</div>
          <div className="diplo-labels">{record.labels.map((label) => <span className="diplo-status" key={label}>{label}</span>)}</div>
        </li>)}</ul> : <Empty>DIPLOMAT aún no tiene relaciones externas registradas.</Empty>}
    </section>
  </div>
    {Boolean(data?.coverage.pending) && <p className="quiet diplo-resource-pending">
      {n(data?.coverage.pending)} movimientos de la cuenta pendientes de atribuir o conciliar.
    </p>}
    {selected && <RelationshipResources key={selected.key} accountId={accountId} player={selected} headingRef={panelHeading}
      onClose={() => setSelected(null)} />}
  </div>;
}

function Cultural({ diplomacy }: { diplomacy: DiplomacyOverview }) {
  const [filter, setFilter] = useState('');
  const term = filter.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
  const candidates = diplomacy.candidates.filter((entry) => [entry.name, entry.alliance, entry.status].filter(Boolean).join(' ')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es').includes(term));
  const showFollowUp = candidates.some((entry) => entry.contact || entry.review);

  return <div className="diplo-stack">
    <div className="diplo-columns">
      <section className="panel" aria-labelledby="diplo-cultural-title">
        <div className="card-head"><div><h3 id="diplo-cultural-title">Tratados culturales</h3>
          <p>Los bienes de estos tratados se exponen en tus museos.</p></div>
          <span className="chip">{n(diplomacy.activeCultural.length)} vigentes</span></div>
        <AgreementList agreements={[...diplomacy.activeCultural, ...diplomacy.otherCultural]}
          empty="Aún no constan tratados culturales verificados en DIPLOMAT." />
      </section>
      <section className="panel" aria-labelledby="diplo-museums-title">
        <div className="card-head"><div><h3 id="diplo-museums-title">Museos propios</h3>
          <p>Niveles registrados por MAYOR.</p></div></div>
        {diplomacy.museums.length ? <dl className="diplo-museums">{diplomacy.museums.map((museum) =>
          <div key={museum.id}><dt>{museum.name}</dt><dd title={museum.observedAt ? 'Observado el ' + time(museum.observedAt, true) : undefined}>Nivel {n(museum.level)}</dd></div>)}
        </dl> : <Empty>MAYOR aún no tiene museos registrados.</Empty>}
      </section>
    </div>
    <section className="panel" aria-labelledby="diplo-candidates-title">
      <div className="card-head"><div><h3 id="diplo-candidates-title">Seguimiento de solicitudes</h3>
        {diplomacy.culturalAt && <p>Hoja actualizada el {time(diplomacy.culturalAt, true)}</p>}</div>
        {diplomacy.culturalSource && <External href={diplomacy.culturalSource}>Abrir hoja de tratados</External>}
      </div>
      {diplomacy.candidates.length > 0 && <input className="filter-input diplo-filter" type="search" aria-label="Buscar solicitudes culturales"
        placeholder="Buscar por jugador, alianza o estado" value={filter} onChange={(event) => setFilter(event.target.value)} />}
      {candidates.length ? <div className="table-wrap diplo-table" tabIndex={0} role="region" aria-label="Solicitudes culturales registradas">
        <table><thead><tr><th scope="col">Jugador</th><th scope="col">Alianza</th><th scope="col">Puntos del censo</th><th scope="col">Estado</th>
          {showFollowUp && <th scope="col">Seguimiento</th>}</tr></thead>
          <tbody>{candidates.map((entry) => <tr key={entry.name + ':' + entry.order}>
            <th scope="row">{entry.name}</th><td>{entry.alliance ?? '—'}</td><td>{n(entry.points)}</td><td>{entry.status}</td>
            {showFollowUp && <td>{[entry.contact && 'Último contacto ' + displayDate(entry.contact),
              entry.review && 'Revisión ' + displayDate(entry.review)].filter(Boolean).join(' · ') || '—'}</td>}
          </tr>)}</tbody></table>
      </div> : <Empty>{diplomacy.candidates.length ? 'No hay solicitudes que coincidan con la búsqueda.' : 'Aún no hay solicitudes culturales registradas.'}</Empty>}
    </section>
  </div>;
}

function displayDate(stamp: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(stamp) ? stamp.split('-').reverse().join('/') : time(stamp);
}

type CulturalDispatchState = { enabled: boolean; ready: boolean; revision: number };

async function culturalDispatchState(response: Response): Promise<CulturalDispatchState> {
  const state = await response.json() as (Partial<CulturalDispatchState> & { message?: string }) | null;
  if (!response.ok || typeof state?.enabled !== 'boolean' || typeof state.ready !== 'boolean'
      || typeof state.revision !== 'number') {
    throw new Error(state?.message || 'No se pudo consultar o guardar el interruptor.');
  }
  return { enabled: state.enabled, ready: state.ready, revision: state.revision };
}

function CulturalDispatch({ accountId }: { accountId: string }) {
  const [control, setControl] = useState<CulturalDispatchState | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const endpoint = '/api/dashboard/cultural-dispatch';
  const query = endpoint + '?' + new URLSearchParams({ accountId });

  useEffect(() => {
    const abort = new AbortController();
    void fetch(query, { cache: 'no-store', signal: abort.signal }).then(culturalDispatchState).then(setControl).catch(() => {
      if (!abort.signal.aborted) setError('No se pudo consultar el interruptor.');
    });
    return () => abort.abort();
  }, [query]);

  async function change(enabled: boolean) {
    if (!control || saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, enabled, revision: control.revision }),
      });
      if (response.status === 409) {
        const latest = await fetch(query, { cache: 'no-store' });
        if (latest.ok) setControl(await culturalDispatchState(latest));
      }
      setControl(await culturalDispatchState(response));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el interruptor.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="diplo-dispatch">
    <div><h4 id="diplo-dispatch-title">Envío de tratados culturales</h4>
      <p id="diplo-dispatch-detail">Hasta 10 solicitudes por turno. Al total de niveles de tus museos se le restan los acuerdos vigentes y las solicitudes salientes pendientes.</p>
      {control && !control.ready && <p>La selección de destinatarios está pendiente.</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="diplo-dispatch-controls">
      <span aria-live="polite">{saving ? '…' : control ? (control.enabled ? 'ON' : 'OFF') : error ? '—' : '…'}</span>
      <Switch aria-labelledby="diplo-dispatch-title" aria-describedby="diplo-dispatch-detail"
        checked={control?.enabled ?? false} disabled={saving || !control?.ready} onCheckedChange={change} />
    </div>
  </div>;
}

function Contracts({ diplomacy, accountId }: { diplomacy: DiplomacyOverview; accountId?: string }) {
  const [selected, setSelected] = useState<ContractType>('garrison');
  const groups = (Object.keys(contractTypes) as ContractType[]).filter((key) => key !== 'other'
    || diplomacy.contracts.some((entry) => entry.type === 'other'));
  const info = contractTypes[selected];
  return <div className="diplo-contracts">
    <section className="panel diplo-contract-menu" aria-label="Tipos de contrato">
      {groups.map((key) => {
        const total = diplomacy.contracts.filter((entry) => entry.type === key && entry.state === 'active').length;
        return <button key={key} type="button" aria-pressed={selected === key} onClick={() => setSelected(key)}>
          <span>{contractTypes[key].label}</span>{total > 0 && <small>{n(total)} vigentes</small>}
        </button>;
      })}
    </section>
    <section className="panel" aria-labelledby="diplo-contract-title">
      <div className="card-head"><div><h3 id="diplo-contract-title">{info.label}</h3><p>{info.detail}</p></div></div>
      {selected === 'trade' && accountId && <CulturalDispatch key={accountId} accountId={accountId} />}
      <AgreementList agreements={diplomacy.contracts.filter((entry) => entry.type === selected)} empty="Todavía no hay acuerdos de este tipo registrados." />
    </section>
  </div>;
}

export function PlanningDiplomacy({ data }: { data: DashboardState }) {
  const [view, setView] = useState<View>('relationships');
  const diplomacy = useMemo(() => buildDiplomacyOverview(data), [data]);
  return <div className="diplo-stack">
    <section className="panel diplo-banner" aria-labelledby="diplo-title">
      <span className="feature-icon"><Handshake size={23} aria-hidden="true" /></span>
      <div><h2 id="diplo-title">Diplomacia</h2>
        {diplomacy.alliance && <p>{diplomacy.alliance}{diplomacy.tag && diplomacy.tag !== diplomacy.alliance && ' [' + diplomacy.tag + ']'}
          {data.account?.data.world && ' · ' + data.account.data.world}</p>}</div>
    </section>
    <div className="diplo-views" role="group" aria-label="Vistas de diplomacia">
      <button type="button" aria-pressed={view === 'relationships'} onClick={() => setView('relationships')}><Shield size={18} aria-hidden="true" />Aliados y relaciones</button>
      <button type="button" aria-pressed={view === 'alliances'} onClick={() => setView('alliances')}><MapPin size={18} aria-hidden="true" />Alianzas</button>
      <button type="button" aria-pressed={view === 'culture'} onClick={() => setView('culture')}><Landmark size={18} aria-hidden="true" />Tratados culturales</button>
      <button type="button" aria-pressed={view === 'contracts'} onClick={() => setView('contracts')}><ScrollText size={18} aria-hidden="true" />Contratos</button>
      <button type="button" aria-pressed={view === 'embassy'} onClick={() => setView('embassy')}><Building2 size={18} aria-hidden="true" />Embajada</button>
      <button type="button" aria-pressed={view === 'commerce'} onClick={() => setView('commerce')}><Store size={18} aria-hidden="true" />Comercio</button>
    </div>
    {view === 'relationships' && data.account && <Relationships diplomacy={diplomacy} accountId={data.account.record_id} />}
    {view === 'alliances' && <Suspense fallback={<div className="panel" role="status">Cargando alianzas…</div>}>
      <PlanningAlliances key={data.account?.record_id} data={data} diplomacy={diplomacy} />
    </Suspense>}
    {view === 'culture' && <Cultural diplomacy={diplomacy} />}
    {view === 'contracts' && <Contracts diplomacy={diplomacy} accountId={data.account?.record_id} />}
    {view === 'embassy' && <PlanningEmbassy embassy={readEmbassy(data)} />}
    {view === 'commerce' && <Suspense fallback={<div className="panel" role="status">Cargando comercio…</div>}>
      <PlanningTrade key={data.account?.record_id} data={data} />
    </Suspense>}
  </div>;
}
