'use client';

import { useMemo, useState } from 'react';
import atlas from '../../data/worldlord-alliance-atlas.json';
import type { DashboardState } from '../../lib/icariam/dashboard-types';
import { rankOtherAlliances } from '../../lib/icariam/diplomacy-alliances';
import type { AllianceCensus, RankedAlliance } from '../../lib/icariam/diplomacy-alliances';
import type { DiplomacyOverview } from '../../lib/icariam/diplomacy-overview';
import { coordLabel, Empty, External, n, Select, time } from './ui';

const pageSize = 25;
type Filter = 'all' | 'recorded' | 'shared';

function normalized(term: string) {
  return term.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase('es');
}

function AllianceProximity({ row }: { row: RankedAlliance }) {
  if (!row.nearest) return <span className="quiet">Por ubicar</span>;
  if (row.shared.length) return <>
    <strong>{row.shared.length === 1 ? 'Isla compartida' : n(row.shared.length) + ' islas compartidas'}</strong>
    <small>{row.shared.map(({ x, y }) => coordLabel(x, y)).join(' ')}</small>
  </>;
  const { distanceSquared, origin, destination } = row.nearest;
  return <>
    <strong>{n(Math.sqrt(distanceSquared))} casillas</strong>
    <small>{coordLabel(origin.x, origin.y)} a {coordLabel(destination.x, destination.y)}</small>
  </>;
}

function AllianceRelations({ row }: { row: RankedAlliance }) {
  if (!row.ties.length) return <span className="quiet">Sin relación registrada</span>;
  return <ul className="diplo-alliance-relations">{row.ties.map(({ label, player }) =>
    <li key={JSON.stringify([label, player])}><span className="diplo-status">{label}</span>
      <small>{player ? 'Con ' + player : 'Con la alianza'}</small></li>)}</ul>;
}

export function PlanningAlliances({ data, diplomacy }: { data: DashboardState; diplomacy: DiplomacyOverview }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(pageSize);
  const isAtlas = data.account?.data.server_settings?.server_code === atlas.server;
  const { homeIslands, ranked } = useMemo(() => rankOtherAlliances({
    alliances: isAtlas ? atlas.alliances as AllianceCensus[] : [], cities: data.cities, ownTag: diplomacy.tag,
    connections: diplomacy.allianceConnections,
  }), [isAtlas, data.cities, diplomacy.tag, diplomacy.allianceConnections]);
  const term = normalized(query);
  const visible = ranked.filter((row) => normalized([row.tag, row.name].filter(Boolean).join(' ')).includes(term)
    && (filter === 'all' || (filter === 'recorded' ? row.ties.length > 0 : row.shared.length > 0)));

  return <section className="panel" aria-labelledby="diplo-alliances-title">
    <div className="card-head diplo-alliances-head"><div><h3 id="diplo-alliances-title">Alianzas</h3>
      {homeIslands > 0 && isAtlas && <p>Distancia mínima entre ciudades observadas de {diplomacy.alliance ?? diplomacy.tag} y de cada alianza.</p>}
      {isAtlas && <p>{n(atlas.coverage.mapped)} de {n(atlas.coverage.total)} fichas de isla consultadas · Corte al {time(atlas.coverage.through, true)}</p>}</div>
      {isAtlas && <div className="diplo-alliance-sources">
        <External href={atlas.workbookUrl}>Censo de WORLDLORD</External>
        <External href={atlas.scoreSource}>Puntos de Atlas</External>
      </div>}
    </div>
    {ranked.length > 0 && <div className="diplo-alliance-filters">
      <label className="field"><span>Buscar alianza</span>
        <input className="filter-input" type="search" placeholder="Nombre o etiqueta" value={query} onChange={(event) => {
          setQuery(event.target.value); setLimit(pageSize);
        }} />
      </label>
      <label className="field"><span>Mostrar</span>
        <Select value={filter} onChange={(value) => { setFilter(value as Filter); setLimit(pageSize); }}>
          <option value="all">Todas las alianzas</option>
          <option value="shared">Con islas compartidas</option>
          <option value="recorded">Con relaciones registradas</option>
        </Select>
      </label>
    </div>}
    {visible.length > 0 ? <>
      <div className="table-wrap diplo-table diplo-alliance-table" tabIndex={0} role="region" aria-label="Alianzas por cercanía">
        <table><thead><tr>
          <th scope="col">Alianza</th><th scope="col" aria-sort="ascending">Cercanía</th><th scope="col">Relación</th>
          <th scope="col">Presencia observada</th><th scope="col" title={'Suma del censo individual consultado el ' + time(atlas.scoreAt, true)}>Puntos del censo</th>
        </tr></thead><tbody>
          {visible.slice(0, limit).map((row) => <tr key={row.tag}>
            <th scope="row">{row.name ?? row.tag}{row.name && <small>{row.tag}</small>}</th>
            <td><AllianceProximity row={row} /></td>
            <td><AllianceRelations row={row} /></td>
            <td>{row.rankedMembers > 0 ? n(row.rankedMembers) + ' miembros en el censo' : row.mapMembers > 0
              ? n(row.mapMembers) + ' jugadores en el mapa' : 'Por censar'}
              {row.observedIslands > 0 && <small>{n(row.observedCities)} ciudades · {n(row.observedIslands)} islas</small>}</td>
            <td>{n(row.points)}</td>
          </tr>)}
        </tbody></table>
      </div>
      <div className="diplo-alliance-count">
        <span className="quiet" aria-live="polite">{n(Math.min(limit, visible.length))} de {n(visible.length)} alianzas</span>
        {visible.length > limit && <button className="button secondary" type="button" onClick={() => setLimit(limit + pageSize)}>Mostrar más</button>}
      </div>
    </> : <Empty>{ranked.length ? 'No hay alianzas que coincidan con el filtro.' : 'La cuenta todavía no tiene un censo de alianzas disponible.'}</Empty>}
  </section>;
}
