'use client';

import { Binoculars, Building2, CalendarClock, CalendarRange, ChartNoAxesCombined, Clapperboard, Handshake, ScrollText, ShipWheel, Swords, Wheat } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import type { Coordinate, DashboardState } from '../../lib/icariam/dashboard-types';
import type { PlanningAction, PlanningState } from '../../lib/icariam/planning';
import { PlanningGrowth } from './planning-growth';
import { cityName, Empty, PanelLoading } from './ui';
import './planning.css';

const PlanningDiplomacy = lazy(() => import('./planning-diplomacy').then(({ PlanningDiplomacy }) => ({ default: PlanningDiplomacy })));
const PlanningMilitary = lazy(() => import('./planning-military').then(({ PlanningMilitary }) => ({ default: PlanningMilitary })));
const PlanningOperations = lazy(() => import('./planning-operations').then(({ PlanningOperations }) => ({ default: PlanningOperations })));
const PlanningRecurring = lazy(() => import('./planning-recurring').then(({ PlanningRecurring }) => ({ default: PlanningRecurring })));
const PlanningSpy = lazy(() => import('./planning-spy').then(({ PlanningSpy }) => ({ default: PlanningSpy })));
const PlanningSupply = lazy(() => import('./planning-supply').then(({ PlanningSupply }) => ({ default: PlanningSupply })));
const PlanningTrade = lazy(() => import('./trade-panel').then(({ PlanningTrade }) => ({ default: PlanningTrade })));

const SECTIONS = [
  { id: 'operations', label: 'Plan operativo', Icon: CalendarClock },
  { id: 'growth', label: 'Ciudades del imperio', Icon: Building2 },
  { id: 'supply', label: 'Abastecimiento', Icon: Wheat },
  { id: 'trade', label: 'Comercio', Icon: Handshake },
  { id: 'military', label: 'Planes militares', Icon: Swords },
  { id: 'spy', label: 'Espionaje', Icon: Binoculars },
  { id: 'diplomacy', label: 'Diplomacia', Icon: ScrollText },
  { id: 'piracy', label: 'Rapiña', Icon: ShipWheel },
  { id: 'projection_theater', label: 'Proyecciones culturales', Icon: Clapperboard },
  { id: 'simulations', label: 'Simulaciones', Icon: ChartNoAxesCombined },
] as const;

export type PlanningSection = (typeof SECTIONS)[number]['id'];

export function Planning({ data, planning, setPlanning, section, select, onBuild, onMap, simulations, referenceAt }: {
  data: DashboardState;
  planning: PlanningState;
  setPlanning: (planning: PlanningState) => void;
  section: PlanningSection;
  referenceAt: string;
  select: (section: PlanningSection) => void;
  onBuild: (cityId: string, building?: string) => void;
  onMap: (point: Coordinate) => void;
  simulations: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ message: string; error: boolean } | null>(null);
  const accountId = data.account?.record_id;
  const focus = data.cities.find((city) => city.record_id === planning.focusCityId);

  async function mutate(action: PlanningAction): Promise<boolean> {
    if (!accountId || busy) return false;
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch('/api/dashboard/planning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, expectedRevision: planning.revision, action }),
      });
      if (response.status === 409) {
        const latest = await fetch('/api/dashboard/planning?' + new URLSearchParams({ accountId }), { cache: 'no-store' });
        if (latest.ok) setPlanning(await latest.json() as PlanningState);
        throw Error(latest.ok ? 'El plan cambió en otro turno. Se ha cargado el estado actual. Revisa tu cambio y vuelve a guardarlo.' : 'El plan cambió en otro turno. Recarga para obtener su última versión.');
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { message?: string } | null;
        throw Error(body?.message ?? 'No se ha podido guardar el cambio.');
      }
      setPlanning(await response.json() as PlanningState);
      const message = action.type === 'start_barbarian_campaign' ? 'Plan de farmeo activo. El turno verificará la dotación y los traslados.'
        : action.type === 'pause_barbarian_campaign' ? 'Farmeo en pausa. Los movimientos en curso siguen en seguimiento.'
        : 'Cambio guardado en el plan de la cuenta.';
      setResult({ message, error: false });
      return true;
    } catch (error) {
      setResult({ message: error instanceof Error ? error.message : 'No se ha podido guardar el cambio.', error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <div className="planning-home">
    <section className="hero-dash planning-hero">
      <div>
        <p className="overline">{data.account?.data.world ?? 'Ikariam'} · Cuartel de mando</p>
        <h1>Planificación</h1>
      </div>
      {accountId && <div className="planning-hero-status">
        <CalendarRange size={24} aria-hidden="true" />
        <div><small>Ciudad prioritaria</small><strong>{focus ? cityName(focus) : 'Sin asignar'}</strong></div>
      </div>}
    </section>
    <div className="planning-nav" role="group" aria-label="Secciones de planificación">
      {SECTIONS.map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={section === id} onClick={() => {
        setResult(null);
        select(id);
      }}><Icon size={20} aria-hidden="true" />{label}</button>)}
    </div>
    {(busy || result) && <p className={'planning-feedback' + (result?.error ? ' is-error' : '')} role={result?.error ? 'alert' : 'status'}>
      {busy ? 'Guardando planificación…' : result?.message}
    </p>}
    <Suspense fallback={<PanelLoading />}>
      {section === 'simulations' ? simulations : !accountId ? <section className="panel"><Empty>Selecciona una cuenta para gestionar sus planes.</Empty></section> : <>
        {section === 'operations' && <PlanningOperations key={accountId} accountId={accountId} revision={planning.revision}
          busy={busy} mutate={mutate} openCities={() => select('growth')} />}
        {section === 'growth' && <PlanningGrowth key={accountId} data={data} planning={planning} mutate={mutate} busy={busy} onBuild={onBuild} referenceAt={referenceAt} />}
        {section === 'supply' && <PlanningSupply data={data} planning={planning} mutate={mutate} busy={busy} />}
        {section === 'trade' && <PlanningTrade key={accountId} data={data} />}
        {section === 'military' && <PlanningMilitary data={data} planning={planning} mutate={mutate} busy={busy} />}
        {section === 'spy' && <PlanningSpy key={accountId} data={data} openMap={onMap} />}
        {section === 'diplomacy' && <PlanningDiplomacy key={accountId} data={data} />}
        {(section === 'piracy' || section === 'projection_theater') && <PlanningRecurring
          id={section} plan={planning.recurringPlans[section]} />}
      </>}
    </Suspense>
  </div>;
}
