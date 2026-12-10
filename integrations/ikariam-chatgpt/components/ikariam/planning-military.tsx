'use client';

import { Flag, Pencil, Plus, Shield, Swords, Trash2 } from 'lucide-react';
import { useState } from 'react';
import combatUnits from '../../data/combat-units.json';
import type { BarbarianCampaign } from '../../lib/icariam/barbarian-campaign.mjs';
import type { City, Coordinate, DashboardState, LedgerRecord } from '../../lib/icariam/dashboard-types';
import type { BarbarianVillage, PlanningAction, PlanningState, PvpPlan } from '../../lib/icariam/planning';
import { cityName, coordLabel, Empty, Field, Select, time } from './ui';
import './planning-panels.css';

type MilitaryProps = {
  data: DashboardState;
  planning: PlanningState;
  mutate: (action: PlanningAction) => Promise<boolean>;
  busy: boolean;
};

type CityRecord = LedgerRecord<City>;

const PVP_STATUS: Record<PvpPlan['status'], string> = {
  draft: 'Borrador', planned: 'Planificado', paused: 'En pausa', done: 'Cerrado',
};

function originOption(city: CityRecord) {
  const coordinates = city.data.coordinates;
  return <option key={city.record_id} value={city.record_id}>
    {cityName(city)}{coordinates ? ` ${coordLabel(coordinates.x, coordinates.y)}` : ''}
  </option>;
}

const unitNames = new Map(combatUnits.land.map(unit => [unit.id, unit.name]));
const numberFormat = new Intl.NumberFormat('es-ES');

function troopList(army: Record<string, number>) {
  return Object.entries(army).map(([id, count]) => `${numberFormat.format(count)} ${unitNames.get(id) ?? id}`).join(' · ');
}

function CampaignDetails({ campaign, cities }: { campaign: BarbarianCampaign; cities: CityRecord[] }) {
  const { stage, upcoming, order, raid, incoming } = campaign;
  if (campaign.status === 'done') return <p className="quiet">Victoria del nivel {campaign.targetLevel} confirmada</p>;
  return <div className="planning-campaign">
    {stage ? <>
      <p><strong>Tramo {stage.from}–{stage.to}</strong><span>Meta {campaign.targetLevel}</span></p>
      <progress aria-label="Nivel de la aldea" value={campaign.level ?? 0} max={campaign.targetLevel} />
      {stage.through < stage.to && <small>{stage.through >= stage.from
        ? `Simulación favorable hasta el nivel ${stage.through}` : 'Formación pendiente de recalcular'}</small>}
      {upcoming ? <p><strong>Siguiente tramo</strong><span>{upcoming.from}–{upcoming.to}</span></p>
        : stage.reviewAt && <small>Revisión de refuerzos en nivel {stage.reviewAt}</small>}
    </> : <strong>Pendiente de observar el nivel de la aldea</strong>}
    {order && <details className="planning-campaign-order">
      <summary>Traslado pendiente · hasta nivel {order.through}</summary>
      <p>{troopList(order.units)}</p>
      {order.transfers.map(transfer => {
        const source = cities.find(city => city.record_id === transfer.originCityId);
        return <p key={transfer.originCityId}>{source ? cityName(source) : transfer.originCityId} · {troopList(transfer.troops)}</p>;
      })}
      {Object.keys(order.remaining).length > 0 && <small>Pendiente de localizar · {troopList(order.remaining)}</small>}
    </details>}
    {Object.keys(incoming ?? {}).length > 0 && <small>En tránsito · {troopList(incoming)}</small>}
    {raid?.status === 'partial_candidate' && <small>Botín parcial elegible para el próximo turno</small>}
    {raid?.status === 'candidate' && <small>Expedición candidata · {raid.fleet.required} mercantes</small>}
    {raid?.status === 'waiting_village' && <small>Pueblo pendiente de estar disponible</small>}
    {raid?.status === 'waiting_reinforcements' && <small>Pendiente de reunir el destacamento del tramo en la base</small>}
    {raid?.status === 'needs_checks' && <small>Expedición pendiente de cumplir los requisitos</small>}
  </div>;
}

function VillageCard({ village, cities, mutate, busy }: Pick<MilitaryProps, 'mutate' | 'busy'> & {
  village: BarbarianVillage;
  cities: CityRecord[];
}) {
  const local = cities.filter(city => village.cityIds.includes(city.record_id));
  const remote = cities.filter(city => !village.cityIds.includes(city.record_id));
  const campaign = village.campaign;
  const firstLocal = local[0]?.record_id ?? '';
  const [origin, setOrigin] = useState(campaign?.baseCityId ?? village.originCityId ?? firstLocal);
  const coords = coordLabel(village.coordinates.x, village.coordinates.y);
  const last = village.lastOperation;
  const latestCampaignLevel = campaign?.observedAt && (!village.observedAt || Date.parse(campaign.observedAt) >= Date.parse(village.observedAt));
  const level = latestCampaignLevel ? campaign?.level : village.level;
  const observedAt = latestCampaignLevel ? campaign?.observedAt : village.observedAt;
  const baseCityId = local.some(city => city.record_id === origin) ? origin : firstLocal;
  const city = cities.find(item => item.record_id === (campaign?.baseCityId ?? baseCityId));
  const baseName = city ? cityName(city) : coords;
  const originChanged = origin !== (village.originCityId ?? '');
  const showLegacyRoute = !campaign && village.enabled;
  const status = campaign?.status === 'done' ? 'Objetivo alcanzado' : campaign?.status === 'active' ? 'Farmeo activo'
    : campaign?.status === 'paused' ? 'En pausa' : village.enabled ? 'Objetivo activo' : 'Sin activar';

  function start() {
    void mutate({ type: 'start_barbarian_campaign', islandKey: village.key,
      baseCityId: campaign?.baseCityId ?? baseCityId, expectedCampaignRevision: village.campaignRevision });
  }

  return <li className="planning-village" data-active={village.enabled}>
    <div className="planning-military-card-header">
      <div><h4>{baseName}</h4><p className="quiet">{village.islandName ? `${village.islandName} · ` : ''}{coords}</p></div>
      <span className="planning-panel-status" data-variant={village.enabled ? 'active' : undefined}>{status}</span>
    </div>
    <div className="planning-village-facts">
      <strong>{village.name ?? 'Pueblo bárbaro'}{level != null ? ` · Nivel ${level}` : ''}</strong>
      <p className="quiet">{observedAt ? `Observado el ${time(observedAt, true)}` : 'Aldea pendiente de observación'}</p>
      {last && <p className="quiet">{last.status === 'returned' ? 'Último regreso confirmado' : 'Última salida registrada'} · {time(last.observedAt)}</p>}
    </div>
    {campaign ? <CampaignDetails campaign={campaign} cities={cities} />
      : (local.length > 1 || showLegacyRoute && remote.length > 0) && <Field label={showLegacyRoute ? 'Ciudad de salida' : 'Base de farmeo'}>
        <Select value={origin} onChange={setOrigin} disabled={busy || !cities.length}>
          <optgroup label="En esta isla">{local.map(originOption)}</optgroup>
          {showLegacyRoute && remote.length > 0 && <optgroup label="En otras islas">{remote.map(originOption)}</optgroup>}
        </Select>
      </Field>}
    <div className="planning-village-actions">
      {campaign?.status === 'active' ? <button className="button secondary" type="button" disabled={busy} onClick={() => void mutate({
        type: 'pause_barbarian_campaign', islandKey: village.key, expectedCampaignRevision: village.campaignRevision,
      })}>Pausar farmeo<span className="sr-only"> de {baseName} {coords}</span></button>
      : campaign?.status !== 'done' && <button className="button primary" type="button" disabled={busy || !baseCityId} onClick={start}>
        {campaign?.status === 'paused' ? 'Reanudar farmeo' : 'Iniciar farmeo'}<span className="sr-only"> de {baseName} {coords}</span>
      </button>}
      {showLegacyRoute && <>
        {originChanged && <button className="button secondary" type="button" disabled={busy || !origin} onClick={() => void mutate({
          type: 'set_pve_target', islandKey: village.key, enabled: true, originCityId: origin,
        })}>Guardar origen</button>}
        <button className="button secondary" type="button" disabled={busy} onClick={() => void mutate({
          type: 'set_pve_target', islandKey: village.key, enabled: false, originCityId: village.originCityId,
        })}>Pausar objetivo<span className="sr-only"> en {coords}</span></button>
      </>}
    </div>
  </li>;
}

function parseCoordinates(text: string): Coordinate | null {
  const trimmed = text.trim();
  const raw = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  const match = raw.match(/^\s*(\d{1,3})\s*:\s*(\d{1,3})\s*$/);
  if (!match) return null;
  const x = Number(match[1]);
  const y = Number(match[2]);
  return x >= 1 && x <= 100 && y >= 1 && y <= 100 ? { x, y } : null;
}

function PvpEditor({ plan, cities, mutate, busy, close }: Pick<MilitaryProps, 'mutate' | 'busy'> & {
  plan: PvpPlan | null;
  cities: CityRecord[];
  close: () => void;
}) {
  const [title, setTitle] = useState(plan?.title ?? '');
  const [player, setPlayer] = useState(plan?.targetPlayer ?? '');
  const [targetCity, setTargetCity] = useState(plan?.targetCity ?? '');
  const [origin, setOrigin] = useState(plan?.originCityId ?? '');
  const [coords, setCoords] = useState(plan?.coordinates ? coordLabel(plan.coordinates.x, plan.coordinates.y) : '');
  const [objective, setObjective] = useState(plan?.objective ?? '');
  const [status, setStatus] = useState<PvpPlan['status']>(plan?.status ?? 'draft');
  const [error, setError] = useState('');

  return <form className="planning-panel-form planning-pvp-form" onSubmit={async (event) => {
    event.preventDefault();
    const coordinates = parseCoordinates(coords);
    if (!title.trim()) { setError('Escribe un nombre para el plan.'); return; }
    if (coords.trim() && !coordinates) { setError('Introduce las coordenadas como 20:33, con valores entre 1 y 100.'); return; }
    if (status === 'planned' && !(player.trim() || targetCity.trim() || coordinates)) {
      setError('Completa el jugador, la ciudad o las coordenadas para marcar el plan como planificado.');
      return;
    }
    setError('');
    if (await mutate({ type: 'save_pvp', plan: {
      ...(plan ? { id: plan.id } : {}), title: title.trim(), targetPlayer: player.trim(), targetCity: targetCity.trim(),
      originCityId: origin || null, coordinates, objective: objective.trim(), status,
    } })) close();
  }}>
    <h4>{plan ? 'Editar plan PvP' : 'Nuevo plan PvP'}</h4>
    <Field label="Nombre del plan"><input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={100} disabled={busy} /></Field>
    <Field label="Jugador objetivo"><input value={player} onChange={(event) => setPlayer(event.target.value)} maxLength={100} disabled={busy} /></Field>
    <Field label="Ciudad objetivo"><input value={targetCity} onChange={(event) => setTargetCity(event.target.value)} maxLength={100} disabled={busy} /></Field>
    <Field label="Coordenadas"><input value={coords} onChange={(event) => setCoords(event.target.value)} placeholder="20:33" maxLength={13} disabled={busy} /></Field>
    <Field label="Ciudad de salida"><Select value={origin} onChange={setOrigin} disabled={busy}>
      <option value="">Por asignar</option>{cities.map(originOption)}
    </Select></Field>
    <Field label="Estado"><Select value={status} onChange={(value) => setStatus(value as PvpPlan['status'])} disabled={busy}>
      {Object.entries(PVP_STATUS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
    </Select></Field>
    <div className="planning-panel-form-wide"><Field label="Objetivo y condiciones">
      <textarea value={objective} onChange={(event) => setObjective(event.target.value)} maxLength={300} disabled={busy} />
    </Field></div>
    {error && <p className="planning-panel-error planning-panel-form-wide" role="alert">{error}</p>}
    <div className="planning-panel-form-actions">
      <button className="button secondary" type="button" disabled={busy} onClick={close}>Cancelar</button>
      <button className="button primary" type="submit" disabled={busy}>Guardar plan</button>
    </div>
  </form>;
}

function PvpCard({ plan, cities, edit, remove, busy }: {
  plan: PvpPlan; cities: CityRecord[]; edit: () => void; remove: () => void; busy: boolean;
}) {
  const origin = cities.find((city) => city.record_id === plan.originCityId);
  const target = [plan.targetPlayer, plan.targetCity, plan.coordinates && coordLabel(plan.coordinates.x, plan.coordinates.y)].filter(Boolean).join(' · ');
  return <li className="planning-pvp-card">
    <div className="planning-military-card-header">
      <div><h4>{plan.title}</h4><p className="quiet">{target || 'Objetivo por definir'}</p></div>
      <span className="planning-panel-status" data-variant={plan.status === 'planned' ? 'active' : undefined}>{PVP_STATUS[plan.status]}</span>
    </div>
    {origin && <p className="quiet">Salida desde {cityName(origin)}</p>}
    {plan.objective && <p className="planning-pvp-purpose">{plan.objective}</p>}
    <div className="planning-pvp-actions">
      <button className="button secondary" type="button" onClick={edit} disabled={busy} aria-label={`Editar ${plan.title}`}>
        <Pencil size={15} aria-hidden="true" />Editar
      </button>
      <button className="button secondary icon-button planning-pvp-delete" type="button" onClick={remove} disabled={busy} aria-label={`Eliminar ${plan.title}`} title="Eliminar plan">
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </div>
  </li>;
}

export function PlanningMilitary({ data, planning, mutate, busy }: MilitaryProps) {
  const [mode, setMode] = useState<'pve' | 'pvp'>('pve');
  const [editing, setEditing] = useState<string | null>(null);
  const editingPlan = planning.pvpPlans.find((plan) => plan.id === editing) ?? null;
  const active = planning.villages.filter((village) => village.enabled).length;

  return <section className="panel planning-panel-section planning-military" aria-labelledby="planning-military-heading">
    <div className="card-head">
      <div className="planning-panel-title"><span className="feature-icon"><Swords size={21} aria-hidden="true" /></span>
        <div><h3 id="planning-military-heading">Planes militares</h3>
          <p>Selecciona los pueblos bárbaros a evaluar en cada turno y registra tus planes contra jugadores.</p></div>
      </div>
      {mode === 'pve' && planning.villages.length > 0 && <span className="planning-panel-status" data-variant={active ? 'active' : undefined}>
        {active === 1 ? '1 isla activa' : `${active} islas activas`}
      </span>}
      {mode === 'pvp' && <button className="button primary" type="button" disabled={busy || !data.account} onClick={() => setEditing('new')}>
        <Plus size={18} aria-hidden="true" />Nuevo plan PvP
      </button>}
    </div>
    <div className="segmented planning-military-tabs" role="group" aria-label="Tipo de plan militar">
      <button type="button" aria-pressed={mode === 'pve'} onClick={() => setMode('pve')}><Shield size={16} aria-hidden="true" />PvE · Bárbaros</button>
      <button type="button" aria-pressed={mode === 'pvp'} onClick={() => setMode('pvp')}><Flag size={16} aria-hidden="true" />PvP · Jugadores</button>
    </div>
    {mode === 'pve' ? <>
      {planning.villages.length > 0 ? <ul className="planning-village-list">
        {[...planning.villages].sort((a, b) => Number(b.enabled) - Number(a.enabled)).map((village) => <VillageCard
          key={`${village.key}:${village.originCityId}:${village.campaign?.status ?? village.enabled}`} village={village} cities={data.cities} mutate={mutate} busy={busy} />)}
      </ul> : <Empty>Registra las coordenadas de tus ciudades para ver los pueblos bárbaros de sus islas.</Empty>}
      <p className="quiet">Los planes activos se evalúan en cada turno. Los traslados pendientes pasan a EXECUTOR con las comprobaciones y la autorización del turno.</p>
    </> : <>
      {editing != null && <PvpEditor key={editing} plan={editingPlan} cities={data.cities} mutate={mutate} busy={busy} close={() => setEditing(null)} />}
      {planning.pvpPlans.length > 0 ? <ul className="planning-pvp-list">
        {planning.pvpPlans.map((plan) => <PvpCard key={plan.id} plan={plan} cities={data.cities} busy={busy} edit={() => setEditing(plan.id)}
          remove={async () => { if (await mutate({ type: 'delete_pvp', id: plan.id }) && editing === plan.id) setEditing(null); }} />)}
      </ul> : editing == null && <Empty>Aún no hay planes PvP. Crea un borrador para registrar un objetivo.</Empty>}
    </>}
  </section>;
}
