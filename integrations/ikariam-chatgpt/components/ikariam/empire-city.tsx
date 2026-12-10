'use client';

import { ArrowUp, Building2, ChevronDown, CircleCheck, Hammer, MapPin, Swords, X } from 'lucide-react';
import { useState } from 'react';
import type { MouseEventHandler, ReactNode, Ref } from 'react';
import combatUnits from '../../data/combat-units.json';
import { cityBuildingName, cityBuildingProgress, cityMilitary, cityResources, garrisonStrength } from '../../lib/icariam/city-overview';
import type { City, DashboardState, LedgerRecord } from '../../lib/icariam/dashboard-types';
import { currentBuildingLevel } from '../../lib/icariam/planning';
import type { PlanningAction, SpecificBuildingUpgrade } from '../../lib/icariam/planning';
import { cityStockObservedAt, observationQuality, stockCoverage } from './observation-display';
import { cityName, coordLabel, Field, n, RESOURCE, ResourceMark, RESOURCES, Select, time } from './ui';
import './empire-city.css';

const cityDetailId = 'empire-city-detail';
type CityRecord = LedgerRecord<City>;
type Improvement = { general: boolean; specific?: SpecificBuildingUpgrade };
type ArmyReading = ReturnType<typeof cityMilitary>['land'];
const unitNames = new Map([...combatUnits.land, ...combatUnits.naval].map((unit) => [unit.id, unit.name]));
const resourceLabels = { stock: 'Existencias', safe: 'Límite seguro', capacity: 'Capacidad máxima' };
const garrisonLabels = {
  none: { label: 'Nada', icon: '🏳️' },
  low: { label: 'Bajo', icon: '🗡️' },
  medium: { label: 'Medio', icon: '⚔️' },
  high: { label: 'Alto', icon: '🛡️' },
};

function Coordinates({ city }: { city: CityRecord }) {
  const coordinates = city.data.coordinates;
  return coordinates && <small className="empire-city-coordinates"><MapPin size={14} aria-hidden="true" />
    {coordLabel(coordinates.x, coordinates.y)}</small>;
}

export function EmpireCityCard({ city, selected, general, specific, troops, buildingMaxima, onClick, referenceAt }: Improvement & {
  city: CityRecord; selected: boolean; onClick: MouseEventHandler<HTMLButtonElement>;
  troops: ArmyReading; buildingMaxima: ReadonlyMap<string, number>; referenceAt: string;
}) {
  const { rows } = cityResources(city.data, RESOURCES);
  const { confirmed, unknown, stale, fullySupplied } = stockCoverage(city.data, rows, referenceAt);
  const state = general ? 'general' : specific ? 'specific' : fullySupplied ? 'supplied' : 'neutral';
  const military = troops?.complete && observationQuality(troops.observedAt, referenceAt) === 'recent'
    ? garrisonStrength(troops) : null;
  const troopCount = troops?.units.reduce((sum, [, count]) => sum + count, 0);
  const { percent, atTarget, compared } = cityBuildingProgress(city.data, buildingMaxima);
  return <button type="button" className="planning-city" data-state={state} aria-expanded={selected}
    aria-controls={selected ? cityDetailId : undefined} onClick={onClick}>
    <span className="planning-city-mark">{city.data.island_resource ? <ResourceMark resource={city.data.island_resource} size={20} />
      : <Building2 size={20} aria-hidden="true" />}</span>
    <span className="planning-city-info"><strong>{cityName(city)}</strong><Coordinates city={city} /></span>
    {(general || specific) && <span className="planning-city-status">
      {general ? <><span className="empire-city-arrows" aria-hidden="true"><ArrowUp /><ArrowUp /><ArrowUp /></span>Mejora general</>
        : <><ArrowUp size={16} aria-hidden="true" />Mejora específica</>}
    </span>}
    <span className="planning-city-metrics">
      <span className="planning-city-metric">
        <span>Recursos</span>
        <strong data-covered={fullySupplied}>
          {fullySupplied && <CircleCheck size={14} aria-hidden="true" />}
          {confirmed}/{RESOURCES.length} seguros
        </strong>
        {(unknown > 0 || stale > 0) && <small>{unknown > 0 && `${unknown} por verificar`}{unknown > 0 && stale > 0 && ' · '}{stale > 0 && `${stale} con saldo antiguo`}</small>}
      </span>
      <span className="planning-city-metric">
        <span>Militar</span>
        <strong data-strength={military?.level}>
          {military && <span aria-hidden="true">{garrisonLabels[military.level].icon}</span>}
          {military ? garrisonLabels[military.level].label : !troops ? 'Sin lectura' : !troops.complete ? 'Lectura parcial' : 'Actualizar inventario'}
        </strong>
        {troops && <small>
          {troops.complete ? n(troopCount) : troopCount ? '≥ ' + n(troopCount) : '—'} {troopCount === 1 ? 'tropa' : 'tropas'}
          {troops.observedAt && !military && ' · ' + time(troops.observedAt)}
        </small>}
      </span>
      <span className="planning-city-metric">
        <span>Edificios</span>
        <strong>{percent == null ? 'Sin referencia' : n(percent) + ' %'}</strong>
        {percent != null && <small>{atTarget}/{compared} al máximo</small>}
      </span>
    </span>
  </button>;
}

function ResourceChart({ city, referenceAt }: { city: CityRecord; referenceAt: string }) {
  const { rows } = cityResources(city.data, RESOURCES);
  const { confirmed, unknown, stale, fullySupplied } = stockCoverage(city.data, rows, referenceAt);
  return <section className="empire-resources" aria-labelledby="empire-city-resources">
    <div className="empire-resources-heading">
      <h3 id="empire-city-resources">Recursos</h3>
      <span className="empire-coverage" data-covered={fullySupplied}>
        {fullySupplied ? 'Abastecimiento seguro cubierto en la lectura reciente' : `${confirmed}/${RESOURCES.length} límites seguros confirmados`}
        {unknown > 0 && ` · ${unknown} sin confirmar`}
        {stale > 0 && ` · ${stale} con saldo de hace más de 24 h`}
      </span>
    </div>
    <div className="empire-resource-legend" aria-hidden="true">
      <span><i className="empire-legend-stock" />{resourceLabels.stock}</span>
      <span><i className="empire-legend-safe" />{resourceLabels.safe}</span>
      <span><i className="empire-legend-capacity" />{resourceLabels.capacity}</span>
    </div>
    <ul className="empire-resource-chart" aria-label="Existencias y límites por recurso">
      {rows.map(({ id, stock, safe, capacity, covered: resourceCovered }) => {
        const scale = capacity == null ? null : Math.max(1, capacity, safe ?? 0, stock ?? 0);
        const percent = (amount: number) => scale ? `${amount / scale * 100}%` : undefined;
        const observedAt = cityStockObservedAt(city.data, id);
        const rowCoverage = observationQuality(observedAt, referenceAt) === 'recent' && scale != null
          && stock != null && capacity != null && safe != null && stock <= capacity && safe <= capacity
          ? resourceCovered ?? undefined : undefined;
        return <li key={id} className="empire-resource-row">
          <strong className="empire-resource-name"><ResourceMark resource={id} size={18} />{RESOURCE[id].label}</strong>
          <div className="empire-resource-bar" data-missing={scale == null || stock == null} aria-hidden="true">
            {scale != null && <>
              {safe != null && <span className="empire-resource-safe-range" style={{ width: percent(safe) }} />}
              {stock != null && <span className="empire-resource-stock" style={{ width: percent(stock), background: RESOURCE[id].color }} />}
              {safe != null && <span className="empire-resource-safe-mark" style={{ left: percent(safe) }} />}
              {capacity != null && <span className="empire-resource-max-mark" style={{ left: percent(capacity) }} />}
            </>}
          </div>
          <dl className="empire-resource-values">
            <div title={observedAt && stock != null ? `Saldo registrado el ${time(observedAt, true)}` : undefined}>
              <dt>{resourceLabels.stock}</dt><dd>{n(stock)}</dd>
            </div>
            <div data-covered={rowCoverage}><dt>{resourceLabels.safe}</dt><dd>{n(safe)}</dd></div>
            <div><dt>{resourceLabels.capacity}</dt><dd>{n(capacity)}</dd></div>
          </dl>
        </li>;
      })}
    </ul>
  </section>;
}

function MilitarySummary({ readings, referenceAt }: { readings: ReturnType<typeof cityMilitary>; referenceAt: string }) {
  function group(label: string, reading: ArmyReading) {
    return <section className="empire-military-group">
      <h4>{label}</h4>
      {reading && <p className="quiet">{time(reading.observedAt, true)}{!reading.complete && ' · Lectura parcial'}
        {observationQuality(reading.observedAt, referenceAt) !== 'recent' && ' · Actualizar inventario'}</p>}
      {reading?.units.length ? <ul className="empire-summary-list">{reading.units.map(([unit, count]) => <li key={unit}>
        <span>{unitNames.get(unit) ?? unit.replace(/[-_]/g, ' ')}</span><strong>{n(count)}</strong>
      </li>)}</ul> : <p className="quiet">{reading?.complete ? 'Sin unidades estacionadas en este corte.' : 'Sin lectura suficiente.'}</p>}
    </section>;
  }
  return readings.land || readings.naval
    ? <div className="empire-military-grid">{group('Tropas terrestres', readings.land)}{group('Barcos de guerra', readings.naval)}</div>
    : <p className="quiet">Todavía no hay un inventario militar registrado para esta ciudad.</p>;
}

export function EmpireCityDetail({ city, data, buildingMaxima, general, specific, busy, mutate, titleRef, onClose, children, referenceAt }: Improvement & {
  city: CityRecord; data: DashboardState; busy: boolean; mutate: (action: PlanningAction) => Promise<boolean>;
  buildingMaxima: ReadonlyMap<string, number>;
  titleRef: Ref<HTMLHeadingElement>; onClose: () => void; children: ReactNode; referenceAt: string;
}) {
  const [building, setBuilding] = useState(specific?.building ?? '');
  const reference = data.references[city.record_id];
  const buildings = cityBuildingProgress(city.data, buildingMaxima).rows
    .map((row) => ({ ...row, label: cityBuildingName(row.id, reference) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es', { numeric: true }));
  const level = building ? currentBuildingLevel(city.data, building) : null;
  const military = cityMilitary(data.entries, city);

  return <section className="empire-city-detail" id={cityDetailId} aria-labelledby="empire-city-name">
    <header className="empire-city-detail-header">
      <div>
        <h2 id="empire-city-name" ref={titleRef} tabIndex={-1}>{cityName(city)}</h2>
        <Coordinates city={city} />
      </div>
      <button className="empire-city-close" type="button" aria-label="Cerrar ficha de ciudad" onClick={onClose}><X size={21} aria-hidden="true" /></button>
    </header>
    <ResourceChart city={city} referenceAt={referenceAt} />
    <section className="empire-city-improvement" aria-labelledby="empire-city-upgrades">
      <h3 id="empire-city-upgrades">Mejoras</h3>
      <div className="empire-city-general">
        <button className={`button ${general ? 'secondary' : 'primary'}`} type="button" disabled={busy}
          onClick={() => void mutate({ type: 'set_focus', cityId: general ? null : city.record_id })}>
          <Hammer size={17} aria-hidden="true" />{general ? 'Quitar prioridad general' : 'Mejorar ciudad'}
        </button>
        {general && <span className="quiet">Ciudad prioritaria para obras y suministros</span>}
      </div>
      <form className="empire-city-specific" onSubmit={(event) => {
        event.preventDefault();
        if (level != null && level < 10000) {
          void mutate({ type: 'set_building_upgrade', cityId: city.record_id, upgrade: { building, expectedLevel: level } });
        }
      }}>
        <Field label="Mejora específica">
          <Select value={building} onChange={setBuilding} disabled={busy || !buildings.length}>
            <option value="">{buildings.length ? 'Selecciona un edificio' : 'Sin edificios registrados'}</option>
            {buildings.map(({ id, label, level }) => <option key={id} value={id} disabled={level >= 10000}>{label} · nivel {n(level)}</option>)}
          </Select>
        </Field>
        <button className="button secondary" type="submit"
          disabled={busy || level == null || level >= 10000 || building === specific?.building}>Priorizar edificio</button>
      </form>
      {specific && <div className="empire-city-specific-active">
        <span><strong>{cityBuildingName(specific.building, reference)}</strong> · objetivo nivel {n(specific.toLevel)}</span>
        <button type="button" className="link-button" disabled={busy} onClick={() =>
          void mutate({ type: 'set_building_upgrade', cityId: city.record_id, upgrade: null })}>Quitar objetivo</button>
      </div>}
    </section>
    <div className="empire-city-disclosures">
      <details className="empire-city-disclosure">
        <summary><Building2 size={18} aria-hidden="true" /><span>Edificios {buildings.length > 0 && <small>{buildings.length}</small>}</span><ChevronDown size={18} aria-hidden="true" /></summary>
        {buildings.length ? <>
          <p className="quiet">Nivel registrado y máximo observado en las colonias.</p>
          <ul className="empire-summary-list">{buildings.map(({ id, label, level, target }) => <li key={id}>
            <span>{label}</span><strong>{target == null ? `Nivel ${n(level)}` : `${n(level)}/${n(target)}`}</strong>
          </li>)}</ul>
        </> : <p className="quiet">Todavía no hay edificios registrados.</p>}
      </details>
      <details className="empire-city-disclosure">
        <summary><Swords size={18} aria-hidden="true" /><span>Tropas militares</span><ChevronDown size={18} aria-hidden="true" /></summary>
        <MilitarySummary readings={military} referenceAt={referenceAt} />
      </details>
      {children}
    </div>
  </section>;
}
