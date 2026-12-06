'use client';

import { ChevronDown, Hammer, Plus, Ship, Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { City, DashboardState, LedgerRecord } from '../../lib/icariam/dashboard-types';
import { cityBuildingName, cityMilitary, colonyBuildingMaxima } from '../../lib/icariam/city-overview';
import { normalizedBuilding } from '../../lib/icariam/planning';
import type { GrowthPlan, PlanningAction, PlanningState, PlanningSubplan } from '../../lib/icariam/planning';
import { EmpireCityCard, EmpireCityDetail } from './empire-city';
import { PremiumTraderPlanCard } from './premium-trader-plan';
import { cityName, Empty, Field, n, RESOURCE, ResourceMark, RESOURCES, Select, time } from './ui';

type Mutate = (action: PlanningAction) => Promise<boolean>;

const SUBPLAN_STATUS: Record<PlanningSubplan['status'], string> = {
  pending: 'Pendiente',
  in_progress: 'En curso',
  done: 'Completado',
  cancelled: 'Cancelado',
};

function buildingName(key: string, data: DashboardState, cityId: string): string {
  return cityBuildingName(key, data.references[cityId]);
}

function SubplanForm({ item, city, data, busy, mutate, close }: {
  item?: PlanningSubplan;
  city: LedgerRecord<City>;
  data: DashboardState;
  busy: boolean;
  mutate: Mutate;
  close: () => void;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [building, setBuilding] = useState(item?.building ?? '');
  const [from, setFrom] = useState(item?.fromLevel == null ? '' : String(item.fromLevel));
  const [to, setTo] = useState(item?.toLevel == null ? '' : String(item.toLevel));
  const [status, setStatus] = useState<PlanningSubplan['status']>(item?.status ?? 'pending');
  const buildings = Object.keys(city.data.buildings ?? {});
  if (building && !buildings.includes(building)) buildings.push(building);
  buildings.sort((a, b) => buildingName(a, data, city.record_id).localeCompare(buildingName(b, data, city.record_id), 'es'));
  const label = building ? buildingName(building, data, city.record_id) : '';
  const step = title.trim() || label;
  const hasLevels = Boolean(building && from.trim() !== '' && to.trim() !== '');
  const valid = Boolean(step) && (!building || (hasLevels && Number.isInteger(Number(from)) && Number(from) >= 0 && Number(to) === Number(from) + 1));

  function chooseBuilding(key: string) {
    setBuilding(key);
    const level = city.data.buildings?.[key];
    setFrom(level == null ? '' : String(level));
    setTo(level == null ? '' : String(level + 1));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    const saved = await mutate({ type: 'save_subplan', subplan: {
      id: item?.id, cityId: city.record_id, title: step, status,
      building: building || null, fromLevel: hasLevels ? Number(from) : null, toLevel: hasLevels ? Number(to) : null, notes: item?.notes,
    } });
    if (saved) close();
  }

  return <form className="planning-subplan-form" onSubmit={submit}>
    <h4>{item ? 'Editar subplan' : 'Nuevo subplan'}</h4>
    <div className="planning-subplan-fields">
      <Field label="Edificio"><Select value={building} onChange={chooseBuilding} disabled={busy}>
        <option value="">Otro paso del plan</option>
        {buildings.map((key) => <option key={key} value={key}>{buildingName(key, data, city.record_id)}</option>)}
      </Select></Field>
      <Field label="Título del subplan"><input placeholder={label || 'Describe el paso'} maxLength={120} required={!building} value={title}
        disabled={busy} onChange={(event) => setTitle(event.target.value)} /></Field>
      {building && <>
        <Field label="Nivel de partida"><input type="number" min="0" max="199" step="1" value={from} required disabled={busy} onChange={(event) => {
          setFrom(event.target.value);
          setTo(event.target.value === '' ? '' : String(Number(event.target.value) + 1));
        }} /></Field>
        <Field label="Nivel objetivo"><input type="number" min="1" max="200" step="1" value={to} required disabled={busy} onChange={(event) => setTo(event.target.value)} /></Field>
      </>}
      <Field label="Estado"><Select value={status} onChange={(value) => setStatus(value as PlanningSubplan['status'])} disabled={busy}>
        {Object.entries(SUBPLAN_STATUS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </Select></Field>
    </div>
    {hasLevels && !valid && step && <p className="quiet">Cada obra del subplan corresponde a una subida de un nivel.</p>}
    <div className="planning-form-actions">
      <button className="button primary" disabled={!valid || busy} type="submit">Guardar subplan</button>
      <button className="button secondary" disabled={busy} type="button" onClick={close}>Cerrar</button>
    </div>
  </form>;
}

function GrowthDetail({ city, project, data, subplans, busy, mutate, onBuild, wineMinimum, wineDays }: {
  city: LedgerRecord<City>;
  project?: GrowthPlan;
  data: DashboardState;
  subplans: PlanningSubplan[];
  busy: boolean;
  mutate: Mutate;
  onBuild: (cityId: string, building?: string) => void;
  wineMinimum: number;
  wineDays: number;
}) {
  const [editor, setEditor] = useState<PlanningSubplan | 'new' | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const cityId = city.record_id;
  const active = project?.queue ?? [];
  const shipments = project?.shipments ?? [];
  const queuedSteps = new Set(active.map((item) => normalizedBuilding(item.building) + ':' + item.level));
  const manualSteps = subplans.filter((item) => !queuedSteps.has(item.building + ':' + item.toLevel));
  const targetLevels = Object.entries(project?.targetLevels ?? {}).sort(([a], [b]) =>
    (project?.priorityBuildings.indexOf(a) ?? 0) - (project?.priorityBuildings.indexOf(b) ?? 0));
  const nextBuilding = project?.nextBuilding;
  const points = city.data.coordinates;
  const donorIslands = new Set(points ? data.cities.flatMap((candidate) => {
    const pos = candidate.data.coordinates;
    return pos && (pos.x !== points.x || pos.y !== points.y) ? [pos.x + ':' + pos.y] : [];
  }) : []);

  return <div className="planning-growth-columns">
    <section className="panel planning-project" aria-labelledby="planning-growth-project">
      <div className="planning-project-header">
        <span className="feature-icon"><Hammer size={21} aria-hidden="true" /></span>
        <div><h2 id="planning-growth-project">{project?.title ?? ('Mejorar ' + cityName(city))}</h2></div>
      </div>
      {targetLevels.length > 0 && <div className="planning-milestones">
        {targetLevels.map(([key, target]) => {
          const current = project?.observedLevels[key] ?? city.data.buildings?.[key];
          return <div className="planning-milestone" key={key}>
            <strong>{buildingName(key, data, cityId)}</strong>
            <span>{current == null ? 'Nivel por verificar' : 'Nivel ' + n(current)} · Meta {n(target)}</span>
            {current != null && target > 0 && <progress aria-label={'Avance de ' + buildingName(key, data, cityId)} value={Math.min(target, current)} max={target} />}
          </div>;
        })}
      </div>}
      <div className="planning-subplan-head">
        <div><h3>Subplanes</h3>
          {project?.observedAt && <p className="quiet">Cola observada el {time(project.observedAt)}
            {project.queueSlots ? ' · ' + project.queueSlots.occupied + '/' + project.queueSlots.total + ' huecos' : ''}</p>}</div>
        <button type="button" className="button secondary" disabled={busy} onClick={() => setEditor('new')}><Plus size={18} aria-hidden="true" />Añadir subplan</button>
      </div>
      {editor && <SubplanForm key={editor === 'new' ? 'new' : editor.id} item={editor === 'new' ? undefined : editor}
        city={city} data={data} busy={busy} mutate={mutate} close={() => setEditor(null)} />}
      {active.length > 0 && <ol className="planning-steps">
        {active.map((item) => <li key={item.rank + '-' + item.building + '-' + item.level}>
          <div className="planning-step-copy"><strong>{item.building}</strong><span>Nivel {item.level - 1} a {item.level}</span></div>
          {showDetails && <div className="planning-step-details">
            {item.startsAt && <span>Inicio estimado · {time(item.startsAt)}</span>}
            {RESOURCES.filter((key) => (item.cost[key] ?? 0) > 0).map((key) =>
              <span className="planning-cargo" key={key}><ResourceMark resource={key} size={15} />{n(item.cost[key])} {RESOURCE[key].label.toLowerCase()}</span>)}
          </div>}
          <span className={'planning-step-state' + (item.phase === 'active' ? ' is-active' : '')}>{item.phase === 'active' ? 'En obra' : 'En cola'}</span>
        </li>)}
      </ol>}
      {active.length > 0 && <button className="link-button planning-detail-toggle" aria-expanded={showDetails} type="button"
        onClick={() => setShowDetails(!showDetails)}>{showDetails ? 'Ocultar costes y horarios' : 'Ver costes y horarios'}</button>}
      {project?.nextLevel != null && nextBuilding && <div className="planning-next">
        <span><strong>Próxima obra por preparar</strong><small>{buildingName(nextBuilding, data, cityId)} · Nivel {project.nextLevel}</small></span>
        <button type="button" className="button secondary" onClick={() => onBuild(cityId, nextBuilding)}><Wrench size={17} aria-hidden="true" />Presupuestar</button>
      </div>}
      {manualSteps.length > 0 && <ul className="planning-steps planning-manual-steps">
        {manualSteps.map((item) => <li key={item.id}>
          <div className="planning-step-copy"><strong>{item.title}</strong>
            {item.fromLevel != null && item.toLevel != null && <span>Nivel {item.fromLevel} a {item.toLevel}</span>}</div>
          <span className={'planning-step-state' + (item.status === 'in_progress' ? ' is-active' : '')}>{SUBPLAN_STATUS[item.status]}</span>
          <button type="button" className="link-button" aria-label={'Editar ' + item.title} disabled={busy} onClick={() => setEditor(item)}>Editar</button>
        </li>)}
      </ul>}
      {!active.length && !manualSteps.length && !editor && <Empty>Añade una obra u otro paso para concretar la mejora de {cityName(city)}.</Empty>}
    </section>
    <section className="panel planning-funding" aria-labelledby="planning-funding-title">
      <span className="feature-icon"><Ship size={22} aria-hidden="true" /></span>
      <h3 id="planning-funding-title">Financiación de las mejoras</h3>
      <p>SHIPPER calcula los envíos con los costes de obra, el plazo de la cola y los saldos de SIMULADOR.</p>
      <dl className="planning-funding-rules">
        <div><dt>Origen</dt><dd>{donorIslands.size ? n(donorIslands.size) + ' islas propias adicionales' : 'Según las islas registradas'}</dd></div>
        <div><dt>Reservas de origen</dt><dd>100 % del tramo asegurado</dd></div>
        <div><dt>Autonomía de vino</dt><dd>{n(wineDays)} días · {n(wineMinimum)} de reserva extra</dd></div>
      </dl>
      {shipments.length > 0 && <div className="planning-shipments"><h4>Envíos registrados para este plan</h4>
        {shipments.map((movement) => {
          const origin = data.cities.find((candidate) => candidate.record_id === movement.originCityId);
          return <article key={movement.id}>
            <strong>{origin ? cityName(origin) : 'Ciudad ' + movement.originCityId}</strong>
            <div>{RESOURCES.filter((key) => (movement.cargo[key] ?? 0) > 0).map((key) =>
              <span className="planning-cargo" key={key}><ResourceMark resource={key} size={15} />{n(movement.cargo[key])} {RESOURCE[key].label.toLowerCase()}</span>)}</div>
            {movement.arrivalAt && <small>Llegada prevista · {time(movement.arrivalAt)}</small>}
          </article>;
        })}
      </div>}
    </section>
  </div>;
}

export function PlanningGrowth({ data, planning, mutate, busy, onBuild, referenceAt }: {
  referenceAt: string;
  data: DashboardState;
  planning: PlanningState;
  mutate: Mutate;
  busy: boolean;
  onBuild: (cityId: string, building?: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const city = data.cities.find((candidate) => candidate.record_id === selectedId);
  const project = planning.growthPlans.find((candidate) => candidate.cityId === city?.record_id);
  const buildingMaxima = colonyBuildingMaxima(data.cities.map((candidate) => candidate.data));
  const premium = planning.premiumTrader;
  const collector = premium && data.cities.find((candidate) => candidate.record_id === premium.cityId);

  useEffect(() => {
    if (selectedId) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    }
  }, [selectedId]);

  function closeCity() {
    setSelectedId(null);
    opener.current?.focus();
  }

  return <section className="panel planning-cities" aria-labelledby="planning-cities-title">
    <div className="card-head"><h2 id="planning-cities-title">Ciudades del imperio</h2></div>
    {premium && collector && data.account && <PremiumTraderPlanCard accountId={data.account.record_id}
      revision={planning.revision} cityName={cityName(collector)} premium={premium} mutate={mutate} busy={busy} />}
    {!data.cities.length ? <Empty>Aún no hay ciudades registradas en esta cuenta.</Empty> :
      <div className="planning-city-grid" role="group" aria-label="Seleccionar ciudad">
        {data.cities.map((candidate) => <EmpireCityCard key={candidate.record_id} city={candidate} referenceAt={referenceAt}
          selected={candidate.record_id === selectedId} general={candidate.record_id === planning.focusCityId}
          troops={cityMilitary(data.entries, candidate).land} buildingMaxima={buildingMaxima}
          specific={planning.specificUpgrades[candidate.record_id]} onClick={(event) => {
            opener.current = event.currentTarget;
            setSelectedId((id) => id === candidate.record_id ? null : candidate.record_id);
          }} />)}
      </div>}
    {city && <EmpireCityDetail key={city.record_id} city={city} data={data} referenceAt={referenceAt} buildingMaxima={buildingMaxima} titleRef={heading} onClose={closeCity}
      general={city.record_id === planning.focusCityId} specific={planning.specificUpgrades[city.record_id]}
      busy={busy} mutate={mutate}>
      <details className="empire-city-disclosure empire-city-plan">
        <summary><span>Plan y cola de construcción</span><ChevronDown size={18} aria-hidden="true" /></summary>
        <GrowthDetail city={city} project={project} data={data} mutate={mutate} busy={busy} onBuild={onBuild}
          wineMinimum={planning.wineReserveMinimum} wineDays={planning.wineReserveDays}
          subplans={planning.subplans.filter((item) => item.cityId === city.record_id)} />
      </details>
    </EmpireCityDetail>}
  </section>;
}
