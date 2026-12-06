'use client';

import { Binoculars, ClipboardList, MapPin, Search, Shield } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Coordinate, DashboardState } from '../../lib/icariam/dashboard-types';
import { buildSpyOverview } from '../../lib/icariam/spy-overview';
import type { SpyOverview } from '../../lib/icariam/spy-overview';
import { coordLabel, Empty, External, Field, n, Select, time } from './ui';
import './planning-spy.css';

type View = 'targets' | 'activity' | 'hideouts';
type TargetFilter = 'active' | 'identity' | 'diplomacy' | 'archived';
type OpenMap = (point: Coordinate) => void;

const missionStates = new Map(Object.entries({
  manual_pending: 'Entrega pendiente',
  dispatch_pending: 'Despacho pendiente',
  issued: 'Despachada',
  in_progress: 'En curso',
  outcome_unknown: 'Pendiente de conciliar',
  resolved: 'Conciliada',
  cancelled: 'Cancelada',
}));

function searchKey(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
}

function Coordinates({ value }: { value?: Coordinate | null }) {
  return value ? <span className="spy-coordinates"><MapPin size={14} aria-hidden="true" />{coordLabel(value.x, value.y)}</span> : null;
}

function Targets({ spy, openMap }: { spy: SpyOverview; openMap: OpenMap }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TargetFilter>('active');
  const needle = searchKey(query.trim());
  const visible = spy.targets.filter((target) => {
    if (target.archived !== (filter === 'archived')) return false;
    if (filter === 'identity' && target.verifiedIdentity) return false;
    if (filter === 'diplomacy' && !target.diplomacyReview) return false;
    const position = target.coordinates ? coordLabel(target.coordinates.x, target.coordinates.y) : '';
    return searchKey([target.city, target.player, target.alliance, position].filter(Boolean).join(' ')).includes(needle);
  });

  return <section className="panel spy-panel" aria-labelledby="spy-targets-title">
    <div className="card-head"><div><h3 id="spy-targets-title">Cola de objetivos</h3>
      {spy.source.importedAt && <p>Importada el {time(spy.source.importedAt, true)}</p>}</div>
      {spy.source.url && <External className="button secondary" href={spy.source.url}>{spy.source.name ?? 'Abrir hoja de candidatos'}</External>}
    </div>
    <div className="spy-target-controls">
      <Field label="Buscar objetivo"><span className="spy-search"><Search size={17} aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Jugador, ciudad o coordenadas" /></span></Field>
      <Field label="Estado"><Select value={filter} onChange={(value) => setFilter(value as TargetFilter)}>
        <option value="active">Candidatos activos</option>
        <option value="identity">Identidad pendiente</option>
        <option value="diplomacy">Revisión diplomática</option>
        <option value="archived">Históricos</option>
      </Select></Field>
    </div>
    {visible.length ? <ul className="spy-targets">
      {visible.map((target) => <li className="spy-target" key={target.id}>
        <div className="spy-target-head">
          <div><h4>{target.city}</h4>
            <p>{target.player}{target.alliance ? ' · ' + target.alliance : ''}</p>
            <Coordinates value={target.coordinates} /></div>
          {target.priority != null && <span className="spy-priority">Prioridad {n(target.priority)}</span>}
        </div>
        <div className="spy-tags">
          {target.archived ? <span className="spy-tag">Histórico</span> : <span className="spy-tag" data-tone={target.verifiedIdentity ? 'known' : 'review'}>
            {target.verifiedIdentity ? 'Identidad verificada' : 'Identidad pendiente'}</span>}
          {target.diplomacyReview && <span className="spy-tag" data-tone="review">Revisión diplomática</span>}
        </div>
        {target.censusStatus && <p className="quiet">{target.censusStatus} en el censo{target.censusAt && ' · ' + time(target.censusAt)}</p>}
        {target.nextCheck && <p className="spy-check">{target.nextCheck}</p>}
        {target.archived && target.reason && <p className="quiet">{target.reason}</p>}
        {target.verifiedIdentity && target.identityAt && <p className="quiet">Identidad comprobada el {time(target.identityAt)}</p>}
        {target.coordinates && <button className="link-button" type="button" onClick={() => target.coordinates && openMap(target.coordinates)}>
          <MapPin size={16} aria-hidden="true" />Ver isla en el mapa<span className="sr-only"> de {target.city}</span></button>}
      </li>)}
    </ul> : <Empty>{spy.targets.length ? 'No hay objetivos que coincidan con esta búsqueda.' : 'La cola de SPY aún está vacía.'}</Empty>}
  </section>;
}

function subject(item: { city: string | null; cityId: string | null; alias: string | null }) {
  return [item.city ?? (item.cityId ? 'Ciudad ' + item.cityId : null), item.alias].filter(Boolean).join(' · ');
}

function factLabel(value: string) {
  const label = value.replaceAll('_', ' ');
  return label.charAt(0).toLocaleUpperCase('es') + label.slice(1);
}

function FactValue({ value }: { value: unknown }) {
  if (typeof value === 'number') return <>{n(value)}</>;
  if (typeof value === 'boolean') return <>{value ? 'Sí' : 'No'}</>;
  if (typeof value === 'string') return <>{value}</>;
  return <pre>{JSON.stringify(value, null, 2)}</pre>;
}

function Activity({ spy }: { spy: SpyOverview }) {
  return <div className="spy-activity">
    <section className="panel spy-panel" aria-labelledby="spy-missions-title">
      <div className="card-head"><h3 id="spy-missions-title">Misiones</h3></div>
      {spy.missions.length ? <ul className="spy-records">{spy.missions.map((mission) => <li className="spy-record" key={mission.id}>
        <div className="spy-target-head"><div><h4>{factLabel(mission.name)}</h4><p>{subject(mission)}</p></div>
          <span className="spy-tag" data-tone={mission.inProgress ? 'review' : undefined}>
            {mission.status ? missionStates.get(mission.status) ?? factLabel(mission.status) : 'Estado pendiente'}</span></div>
        {mission.origin && <p className="quiet">Salida desde {mission.origin}</p>}
        {mission.risk != null && <p className="quiet">Riesgo observado · {n(mission.risk)} %</p>}
        {(mission.startedAt || mission.finishedAt || mission.eta) && <p className="quiet">{[
          mission.startedAt && 'Inicio ' + time(mission.startedAt),
          mission.finishedAt ? 'Fin ' + time(mission.finishedAt) : mission.eta && 'Informe previsto ' + time(mission.eta),
        ].filter(Boolean).join(' · ')}</p>}
        {mission.outcome && <p>Resultado · {mission.outcome === 'success' ? 'Éxito' : mission.outcome === 'failure' ? 'Fallo' : factLabel(mission.outcome)}</p>}
        {mission.evidence && <p className="quiet spy-evidence">{mission.evidence}</p>}
      </li>)}</ul> : <Empty>SPY todavía no tiene misiones registradas.</Empty>}
    </section>
    <section className="panel spy-panel" aria-labelledby="spy-reports-title">
      <div className="card-head"><h3 id="spy-reports-title">Informes</h3></div>
      {spy.reports.length ? <ul className="spy-records">{spy.reports.map((report) => <li className="spy-record" key={report.id}>
        <div className="spy-target-head"><div><h4>{factLabel(report.name)}</h4><p>{subject(report)}</p></div>
          {report.observedAt && <small>{time(report.observedAt)}</small>}</div>
        {report.facts.length > 0 && <details className="spy-report"><summary>Ver datos del informe</summary>
          <dl>{report.facts.map(([key, value]) => <div key={key}><dt>{factLabel(key)}</dt><dd><FactValue value={value} /></dd></div>)}</dl>
        </details>}
        {report.source && <p className="quiet spy-evidence">{report.source}</p>}
      </li>)}</ul> : <Empty>SPY todavía no tiene informes guardados.</Empty>}
    </section>
  </div>;
}

function Hideouts({ spy }: { spy: SpyOverview }) {
  const showCapacity = spy.hideouts.some((hideout) => hideout.capacity != null);
  return <section className="panel spy-panel" aria-labelledby="spy-hideouts-title">
    <div className="card-head"><div><h3 id="spy-hideouts-title">Escondites propios</h3>
      <p>Niveles de MAYOR y recuentos registrados por SPY.</p></div></div>
    {spy.hideouts.length ? <div className="table-wrap spy-hideout-table" role="region" aria-label="Niveles de escondite y recuentos de espías" tabIndex={0}>
      <table><thead><tr><th scope="col">Ciudad</th><th scope="col">Nivel</th>{showCapacity && <th scope="col">Capacidad</th>}
        <th scope="col">En casa</th><th scope="col">En defensa</th><th scope="col">Desplegados</th><th scope="col">Recuento</th></tr></thead>
      <tbody>{spy.hideouts.map((hideout) => <tr key={hideout.id}>
        <th scope="row"><strong>{hideout.city}</strong><Coordinates value={hideout.coordinates} /></th>
        <td><strong>{n(hideout.level)}</strong>{hideout.levelAt && <small>{time(hideout.levelAt)}</small>}</td>
        {showCapacity && <td>{n(hideout.capacity)}</td>}
        <td>{n(hideout.atHome)}</td><td>{n(hideout.inDefense)}</td><td>{n(hideout.deployed)}</td>
        <td>{hideout.countAt ? time(hideout.countAt) : 'Pendiente'}</td>
      </tr>)}</tbody></table>
    </div> : <Empty>No hay ciudades propias registradas.</Empty>}
  </section>;
}

export function PlanningSpy({ data, openMap }: { data: DashboardState; openMap: OpenMap }) {
  const [view, setView] = useState<View>('targets');
  const spy = useMemo(() => buildSpyOverview(data), [data]);
  const active = spy.targets.filter((target) => !target.archived);
  const pendingIdentity = active.filter((target) => !target.verifiedIdentity).length;
  const pendingDiplomacy = active.filter((target) => target.diplomacyReview).length;
  const missions = spy.missions.filter((mission) => mission.inProgress).length;
  const hideouts = spy.hideouts.filter((hideout) => hideout.level != null).length;
  return <div className="spy-page">
    <section className="panel spy-banner" aria-labelledby="spy-title">
      <span className="feature-icon"><Binoculars size={24} aria-hidden="true" /></span>
      <div><h2 id="spy-title">Espionaje</h2>
        <p>{spy.updatedAt ? 'Registro de SPY actualizado el ' + time(spy.updatedAt, true) : 'Registro de SPY pendiente de la primera carga'}</p></div>
    </section>
    <div className="spy-views" role="group" aria-label="Vistas de espionaje">
      <button type="button" aria-pressed={view === 'targets'} onClick={() => setView('targets')}>
        <Binoculars size={19} aria-hidden="true" /><span><strong>Objetivos</strong>
          <small>{n(active.length)} activos{pendingIdentity ? ' · ' + n(pendingIdentity) + ' identidades pendientes' : ''}
            {pendingDiplomacy ? ' · ' + n(pendingDiplomacy) + ' en revisión diplomática' : ''}</small></span></button>
      <button type="button" aria-pressed={view === 'activity'} onClick={() => setView('activity')}>
        <ClipboardList size={19} aria-hidden="true" /><span><strong>Misiones e informes</strong>
          <small>{n(missions)} en curso · {n(spy.reports.length)} informes guardados</small></span></button>
      <button type="button" aria-pressed={view === 'hideouts'} onClick={() => setView('hideouts')}>
        <Shield size={19} aria-hidden="true" /><span><strong>Escondites</strong>
          <small>{n(hideouts)} de {n(spy.hideouts.length)} con nivel registrado</small></span></button>
    </div>
    {view === 'targets' && <Targets spy={spy} openMap={openMap} />}
    {view === 'activity' && <Activity spy={spy} />}
    {view === 'hideouts' && <Hideouts spy={spy} />}
  </div>;
}
