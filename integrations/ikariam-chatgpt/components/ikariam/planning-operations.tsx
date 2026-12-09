'use client';

import { Building2, CalendarClock, CalendarRange, ClipboardList } from 'lucide-react';
import { useEffect, useState } from 'react';
import combatUnits from '../../data/combat-units.json';
import type { MilestoneStatus, PlanAction, PlannedMilestone } from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';
import type { OperationalView } from '../../lib/icariam/operational-planning';
import type { InvestmentView } from '../../lib/icariam/investment-planning';
import type { PlanningAction } from '../../lib/icariam/planning';
import { cityBuildingName } from '../../lib/icariam/city-overview';
import { actionTiming } from './observation-display';
import { Empty, Field, RESOURCE, RESOURCES, n } from './ui';
import './planning-panels.css';

const LABELS: Record<MilestoneStatus, string> = {
  done: 'Terminada', queued: 'En cola', planned: 'Inicio estimado', estimate: 'Coste de referencia',
  quote_pending: 'Verificar coste y duración', queue_pending: 'Verificar cola', stock_pending: 'Actualizar saldos o tasas',
  supply_pending: 'Abastecimiento pendiente', dependency_pending: 'Pendiente de la obra anterior',
  level_pending: 'Verificar nivel actual', window_pending: 'Ventana por confirmar',
  deadline_unreachable: 'Plazo no alcanzable con el turno previsto',
  storage_limit: 'Límite de depósitos alcanzado', storage_pending: 'Verificar inventario de depósitos',
};
type Coverage = { operationalComplete: boolean | null; missing: string[]; historyLimited: boolean; historyReturned: number };
type EvidenceIssue = { field: string; source: string; observedAt: string | null; validUntil: string | null; reason: string };
type EvidenceQuality = { status: 'missing' | 'invalid' | 'partial' | 'usable'; issues: EvidenceIssue[] };
type DisplayPlan = OperationalView & { coverage?: Coverage; evidenceQuality?: EvidenceQuality };

const EVIDENCE_LABELS = {
  missing: 'Sin corte operativo conciliado',
  invalid: 'Corte operativo no utilizable',
  partial: 'Corte operativo parcialmente utilizable',
  usable: 'Corte operativo conciliado',
};

const ISSUE_LABELS: Record<string, string> = {
  record_missing: 'No hay lectura registrada',
  invalid_schema: 'Formato de la lectura no válido',
  scope_mismatch: 'Lectura de otra cuenta o mundo',
  state_mismatch: 'No coincide con el estado operativo',
  future_observation: 'La fecha de lectura todavía no ha llegado',
  revision_mismatch: 'La fuente cambió desde el corte',
  dependency_missing: 'Falta una fuente necesaria',
  city_revision_unverified: 'Cambió la ficha de ciudad o falta su revisión',
  expired: 'Lectura caducada',
  invalid_interval: 'Vigencia incoherente',
  stock_above_capacity: 'Saldo mayor que la capacidad',
  invalid_chronology: 'Salida, llegada y regreso incoherentes',
  no_usable_fields: 'Sin lecturas válidas para este cálculo',
};

function evidenceField(field: string, names: OperationalView['cityNames']) {
  const [kind, city, material] = field.split(':');
  if (kind === 'snapshot') return 'Corte de SIMULADOR';
  if (kind === 'fleet') return 'Mercantes';
  if (kind === 'queue') return 'Cola · ' + (names[city] ?? city);
  if (kind === 'series') return (RESOURCE[material as keyof typeof RESOURCE]?.label ?? material) + ' · ' + (names[city] ?? city);
  if (kind === 'quote' && city === 'obra') {
    const [, , id, building, level] = field.split(':');
    return 'Coste · ' + (names[id] ?? id) + ' · ' + (building ?? '').replaceAll('_', ' ') + ' ' + (level ?? '');
  }
  if (kind === 'route') return 'Ruta · ' + field.slice(kind.length + 1);
  return field;
}

const HORIZONS = { 24: '24 horas', 168: '7 días', 720: '30 días' } as const;
const ACTIONS: Record<PlanAction['kind'], string> = {
  inspect: 'Comprobar', fund: 'Preparar abastecimiento', verify: 'Conciliar obra', ship: 'Proponer envío', build: 'Proponer obra',
};
const RECRUIT_STAGES = { en_formacion: 'En formación', pendiente_traslado: 'Traslado pendiente', en_traslado: 'En traslado' };
const UNIT_NAMES = {
  land: new Map(combatUnits.land.map(({ id, name }) => [id, name])),
  naval: new Map(combatUnits.naval.map(({ id, name }) => [id, name])),
};

const INVESTMENT_STATUS = {
  evidence_pending: 'Lectura pendiente', monitor: 'Obra en seguimiento', comparison: 'En comparación',
  budget_pending: 'Saldo por verificar', budget_short: 'Saldo insuficiente', eligible: 'Para deliberar',
};

function PlanDataQuality({ plan, format }: { plan: DisplayPlan; format: (at?: string | null) => string }) {
  const { coverage, evidenceQuality } = plan;
  const [detailLimit, setDetailLimit] = useState(10);
  const issues = evidenceQuality?.issues ?? [];
  const evidenceUnknown = evidenceQuality ? evidenceQuality.status === 'missing' || evidenceQuality.status === 'invalid'
    : plan.revisions.evidence == null;
  const evidencePartial = evidenceQuality?.status === 'partial';
  const label = evidenceQuality ? EVIDENCE_LABELS[evidenceQuality.status]
    : evidenceUnknown ? EVIDENCE_LABELS.missing : 'Referencias de SIMULADOR registradas';
  return <section className="operation-quality" data-partial={coverage?.operationalComplete === false || evidenceUnknown || evidencePartial}
    aria-label="Calidad de los datos del plan">
    <strong>{label}</strong>
    {(evidenceUnknown || evidencePartial) && <p>Las horas, saldos y cantidades sin verificar son previsiones. Una ETA no acredita una llegada.</p>}
    {coverage?.operationalComplete === false && <p><strong>Cobertura operativa incompleta.</strong>
      {coverage.missing.length ? ' Datos pendientes: ' + coverage.missing.join(', ') + '.' : ' Hay entradas operativas por comprobar.'}</p>}
    {coverage?.historyLimited && <p>Historial parcial: {n(coverage.historyReturned)} registros mostrados.
      {coverage.operationalComplete ? ' El estado operativo se consultó por separado.' : ''}</p>}
    {issues.length > 0 && <details>
      <summary>Ver lecturas por revisar ({n(issues.length)})</summary>
      <ul className="operation-quality-issues">{issues.slice(0, detailLimit).map((issue, index) => <li key={issue.field + ':' + index}>
        <strong>{evidenceField(issue.field, plan.cityNames)}</strong> · {ISSUE_LABELS[issue.reason.split(':')[0]] ?? issue.reason}
        <small>{issue.source}{issue.observedAt ? ' · Lectura ' + format(issue.observedAt) : ''}
          {issue.validUntil ? ' · Vigente hasta ' + format(issue.validUntil) : ''}</small>
      </li>)}</ul>
      {issues.length > detailLimit && <button className="button secondary" type="button" onClick={() => setDetailLimit((value) => value + 20)}>
        Mostrar más lecturas
      </button>}
    </details>}
  </section>;
}

function VerifiedTransports({ plan, format }: { plan: DisplayPlan; format: (at?: string | null) => string }) {
  const transfers = plan.verifiedTransports ?? [];
  if (!transfers.length) return null;
  return <section className="panel planning-panel-section" aria-labelledby="verified-transports">
    <div className="planning-panel-title"><div>
      <h3 id="verified-transports">Envíos internos comprobados</h3>
      <p>La carga no se suma al saldo recibido hasta comprobar la entrega.</p>
    </div></div>
    <ul className="operation-quality-issues">{transfers.map((item) => {
      const stage = item.deliveredAt ? 'Entrega comprobada; vuelta pendiente'
        : item.needsReconciliation ? 'Llegada por conciliar'
        : item.stage === 'loading' ? 'En carga en la última lectura' : 'En tránsito en la última lectura';
      const cargo = RESOURCES.flatMap((material) => item.cargo[material]
        ? [n(item.cargo[material]) + ' ' + RESOURCE[material].label.toLowerCase()] : []).join(' · ');
      return <li key={item.id}>
        <strong>{plan.cityNames[item.originId] ?? item.originId} → {plan.cityNames[item.destinationId] ?? item.destinationId}</strong>
        {' · '}{cargo}{item.ships != null && ' · ' + n(item.ships) + ' mercantes'}
        <small>{stage} · Lectura {format(item.observedAt)}
          {item.arrivalAt && !item.deliveredAt && ' · Llegada estimada ' + format(item.arrivalAt)}
          {item.returnAt && ' · Regreso estimado ' + format(item.returnAt)}</small>
      </li>;
    })}</ul>
  </section>;
}

function milestoneLabel(item: PlannedMilestone) {
  return item.phase === 'active' ? 'En obra en la última lectura'
    : item.phase === 'queued' ? 'En cola en la última lectura'
    : LABELS[item.status];
}

function InvestmentPriorities({ plan, hours, format }: {
  plan: InvestmentView; hours: keyof typeof HORIZONS; format: (at: string) => string;
}) {
  return <section className="panel planning-panel-section" aria-labelledby="investment-priorities-heading">
    <div className="planning-panel-title"><div>
      <h3 id="investment-priorities-heading">Inversiones del turno</h3>
      <p>{plan.inputStatus === 'verified'
        ? 'Corte conciliado con SIMULADOR'
        : plan.inputStatus === 'refresh' ? 'Pendiente de renovar el corte de SIMULADOR' : 'Pendiente de lectura de SIMULADOR'}</p>
    </div></div>
    {plan.reconciliation && <p className="quiet">
      {format(plan.reconciliation.observedAt)} · Diferencia entre lectura y previsión ·
      {' '}{n(plan.reconciliation.woodDelta)} madera y {n(plan.reconciliation.marbleDelta)} mármol.
    </p>}
    <ul className="operation-actions">{plan.candidates.map((item) => {
      const days = item.family === 'donation' || item.family === 'colony' ? 180 : hours / 24;
      const own = item.personal?.find((row) => row.days === days)?.woodEquivalent;
      const team = item.alliance?.find((row) => row.days === days)?.woodEquivalent;
      return <li key={item.id}>
        <strong>{item.label}</strong><small>{INVESTMENT_STATUS[item.status]}</small>
        <p>{item.nextStep ?? item.needs}</p>
        {item.milestone && <small>{item.milestone.title}
          {item.milestone.finishAt ? ' · Fin previsto ' + format(item.milestone.finishAt) : ''}</small>}
        {(own != null || team != null) && <small>
          {days === 1 ? '24 h' : days + ' días'} · {own != null && ('Cuenta ' + n(own) + ' madera eq.')}
          {own != null && team != null ? ' · ' : ''}{team != null && ('Alianza ' + n(team) + ' madera eq.')}
        </small>}
      </li>;
    })}</ul>
  </section>;
}

function RecruitPriorities({ plan, format }: { plan: OperationalView; format: (at: string) => string }) {
  const { enabled, lots } = plan.militaryTransports;
  if (!enabled && !lots.length) return null;
  return <section className="panel planning-panel-section" aria-labelledby="recruit-priorities-heading">
    <div className="planning-panel-title"><div><h3 id="recruit-priorities-heading">Traslados militares</h3></div></div>
    {lots.length ? <ol className="operation-actions">{lots.map(lot => <li key={lot.id}>
      <strong>{plan.cityNames[lot.originId]} → {lot.destinationId ? plan.cityNames[lot.destinationId] : 'Destino por verificar'}</strong>
      <p>{lot.troops.map(({ unit, quantity }) => `${n(quantity)} ${UNIT_NAMES[lot.mode].get(unit) ?? unit}`).join(' · ')}</p>
      <small>{lot.mode === 'naval' && lot.stage === 'en_formacion' ? 'En construcción' : RECRUIT_STAGES[lot.stage]}
        {lot.priority === 'high' ? ' · Prioridad alta' : ''}
        {lot.stage === 'en_formacion' && lot.expectedTrainingEnd ? ` · Fin estimado ${format(lot.expectedTrainingEnd)}` : ''}</small>
    </li>)}</ol> : <Empty>Los lotes aceptados en el Cuartel o el Astillero aparecerán aquí.</Empty>}
  </section>;
}

function BuildingNormalization({ plan, format }: { plan: OperationalView; format: (at: string) => string }) {
  const routine = plan.normalization;
  if (!routine) return null;
  return <section className="panel planning-panel-section" aria-labelledby="building-normalization-heading">
    <div className="planning-panel-title">
      <span className="feature-icon"><Building2 size={22} aria-hidden="true" /></span>
      <div>
        <h3 id="building-normalization-heading">{routine.title}</h3>
        <p>Revisión en cada turno · Máximo terminado por tipo en las colonias</p>
      </div>
    </div>
    <div className="operation-goals">
      {routine.cities.map(({ cityId, atTarget, compared, steps }) => <details key={cityId}>
        <summary>{plan.cityNames[cityId]} · {compared ? `${atTarget}/${compared} al nivel estándar` : 'Sin niveles comparables'}</summary>
        {steps.length ? <ul className="operation-actions">
          {steps.map(({ building, level, next, target, status, candidate }) => <li key={building}>
            <strong>{cityBuildingName(building)} · {level} → {next}</strong>
            <small>Nivel estándar {target} · {status === 'in_project' ? 'En un plan activo' : LABELS[status]}</small>
            {candidate?.startAt && <small>Inicio previsto {format(candidate.startAt)}</small>}
          </li>)}
        </ul> : <p className="quiet">{compared ? 'Al día con los niveles de referencia.' : 'Inventario por completar.'}</p>}
      </details>)}
    </div>
  </section>;
}

function localDate(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function Deadline({ item, mutate, busy }: {
  item: PlannedMilestone; mutate: (action: PlanningAction) => Promise<boolean>; busy: boolean;
}) {
  const [value, setValue] = useState(localDate(item.dueAt));
  const dueAt = value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const modified = (item.dueAt ?? null) !== dueAt;
  return <form className="operation-deadline" onSubmit={(event) => {
    event.preventDefault();
    if (modified) void mutate({ type: 'set_operational_deadline', milestoneId: item.id, dueAt });
  }}>
    <Field label="Fecha objetivo de finalización" hint="Hora local del dispositivo">
      <input type="datetime-local" value={value} onChange={(event) => setValue(event.target.value)} disabled={busy} />
    </Field>
    <button className="button secondary" type="submit" disabled={busy || !modified}>Guardar fecha</button>
  </form>;
}

export function PlanningOperations({ accountId, revision, busy, mutate, openCities }: {
  accountId: string; revision: string; busy: boolean; mutate: (action: PlanningAction) => Promise<boolean>; openCities: () => void;
}) {
  const [request, setRequest] = useState(0);
  const [hours, setHours] = useState<keyof typeof HORIZONS>(24);
  const [selectedId, select] = useState<string>();
  const [loaded, setLoaded] = useState<{ key: string; plan?: DisplayPlan; error?: string }>();
  const requestKey = accountId + ':' + revision + ':' + request;
  useEffect(() => {
    const controller = new AbortController();
    const parameters = new URLSearchParams({ accountId, view: 'operations' });
    void fetch('/api/dashboard/planning?' + parameters, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('No se ha podido calcular el plan operativo.');
      const plan: DisplayPlan = await response.json();
      if (!controller.signal.aborted) setLoaded({ key: requestKey, plan });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoaded({ key: requestKey, error: error instanceof Error ? error.message : 'Error al cargar.' });
    });
    return () => controller.abort();
  }, [accountId, requestKey]);

  const plan = loaded?.key === requestKey ? loaded.plan : undefined;
  if (!plan) return <section className="panel" aria-busy={loaded?.key !== requestKey}>
    {loaded?.key === requestKey && loaded.error
      ? <><p role="alert">{loaded.error}</p><button className="button secondary" type="button" onClick={() => setRequest(request + 1)}>Volver a calcular</button></>
      : <p role="status">Calculando el plan operativo…</p>}
  </section>;

  const formatter = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: plan.timeZone });
  const format = (at?: string | null) => at && Number.isFinite(Date.parse(at)) ? formatter.format(new Date(at)) : 'Por confirmar';
  const horizon = plan.horizons.find((item) => item.hours === hours)!;
  const due = new Set(horizon.dueIds);
  const actionIds = new Set(horizon.actionIds);
  const index = new Map(plan.milestones.map((item) => [item.id, item]));
  const actions = plan.actions.filter((action) => actionIds.has(action.id));
  const goals = plan.milestones.filter((item) => item.status !== 'done');
  const chosen = (selectedId && index.get(selectedId)) || (actions[0] && index.get(actions[0].milestoneId)) || goals[0];
  const costs = chosen?.cost;
  const observed = chosen ? plan.observedBudget[chosen.id] ?? [] : [];

  return <div className="planning-panel-stack">
    <section className="panel planning-panel-section">
      <div className="card-head">
        <div className="planning-panel-title">
          <span className="feature-icon"><CalendarClock size={22} aria-hidden="true" /></span>
          <div><h2>Plan operativo</h2><p>Cálculo del {format(plan.asOf)} · {plan.timeZone}</p></div>
        </div>
        <button className="button secondary" type="button" onClick={() => setRequest(request + 1)}>Actualizar cálculo</button>
      </div>
      <div className="operation-horizons" role="group" aria-label="Horizonte del plan operativo">
        {plan.horizons.map((item) => <button type="button" aria-pressed={hours === item.hours} key={item.hours} onClick={() => setHours(item.hours)}>
          <strong>{HORIZONS[item.hours]}</strong>
          <span>{n(item.finishIds.length)} {item.finishIds.length === 1 ? 'hito previsto' : 'hitos previstos'}</span>
        </button>)}
      </div>
      <p className="quiet">{plan.nextTurnAt ? 'Próximo turno registrado: ' + format(plan.nextTurnAt) : 'Sin hora de próximo turno en este corte'}
        {' · Previsión hasta el ' + format(horizon.endsAt)}</p>
      <PlanDataQuality key={requestKey} plan={plan} format={format} />
    </section>
    <VerifiedTransports plan={plan} format={format} />
    <BuildingNormalization plan={plan} format={format} />
    {plan.investmentPlan && <InvestmentPriorities plan={plan.investmentPlan} hours={hours} format={format} />}
    <RecruitPriorities plan={plan} format={format} />
    {!goals.length ? <section className="panel planning-panel-section">
      <Empty>Elige una ciudad en mejora, una mejora específica o un subplan de obra para incorporarlo al plan operativo.</Empty>
      <button className="button secondary" type="button" onClick={openCities}>Abrir Ciudades del imperio</button>
    </section> : <div className="planning-growth-columns">
      <section className="panel planning-panel-section">
        <div className="planning-panel-title">
          <span className="feature-icon"><ClipboardList size={20} aria-hidden="true" /></span>
          <div><h3>Acciones por turno</h3></div>
        </div>
        {actions.length ? <ol className="operation-actions">
          {actions.map((action) => {
            const item = index.get(action.milestoneId);
            if (!item) return null;
            const timing = actionTiming(action);
            const cargo = action.cargo ?? action.missing;
            const amounts = RESOURCES.flatMap((material) => cargo?.[material]
              ? [n(cargo[material]) + ' ' + RESOURCE[material].label.toLowerCase()] : []).join(' · ');
            return <li key={action.id}>
              <button type="button" aria-pressed={chosen?.id === item.id} onClick={() => select(item.id)}>
                <span>{!plan.nextTurnAt && action.at === plan.asOf ? 'Elegible desde este corte; hora de turno sin confirmar' : format(action.at)}</span>
                <strong>{ACTIONS[action.kind]} · {item.cityName}</strong>
                <span>{item.title}{action.reason && action.kind === 'inspect' ? ' · ' + LABELS[action.reason] : ''}</span>
                {action.originId && <span>Desde {plan.cityNames[action.originId] ?? action.originId} · Llegada estimada {format(action.arriveAt)}
                  {action.returnAt && ' · Mercantes de vuelta: ' + format(action.returnAt)}</span>}
                {amounts && <span>{amounts}</span>}
                {action.latestAt && <span>Último plazo {format(action.latestAt)}</span>}
                {timing === 'late' && <strong className="operation-action-late">Fuera de plazo: revisar antes de ejecutar</strong>}
              </button>
            </li>;
          })}
        </ol> : <Empty>No hay acciones fechadas en este horizonte.</Empty>}
        <details className="operation-goals">
          <summary>Obras del plan ({goals.length})</summary>
          <ul>{goals.map((item) => <li key={item.id}>
            <button type="button" aria-pressed={chosen?.id === item.id} onClick={() => select(item.id)}>
              <strong>{item.cityName} · {item.title}</strong>
              <span>{milestoneLabel(item)}{due.has(item.id) ? ' · Fecha objetivo dentro del horizonte' : ''}</span>
            </button>
          </li>)}</ul>
        </details>
      </section>
      {chosen && <section className="panel planning-panel-section">
        <div className="planning-panel-title">
          <span className="feature-icon"><CalendarRange size={20} aria-hidden="true" /></span>
          <div><h3>{chosen.cityName} · {chosen.title}</h3><p className="quiet">{chosen.projectTitle}</p></div>
        </div>
        <span className="planning-panel-status" data-variant={chosen.status === 'planned' || chosen.status === 'queued' ? 'active' : undefined}>
          {milestoneLabel(chosen)}
        </span>
        <dl className="operation-dates">
          {plan.queueVacancyAt?.[chosen.cityId] && <div><dt>Primer hueco de cola previsto</dt>
            <dd>{format(plan.queueVacancyAt[chosen.cityId])}</dd></div>}
          <div><dt>Inicio previsto de esta obra</dt><dd>{format(chosen.startAt ?? chosen.queuedStartAt)}</dd></div>
          <div><dt>Fin previsto</dt><dd>{format(chosen.finishAt ?? chosen.queuedFinishAt)}</dd></div>
          {chosen.materialDeadline && <div><dt>Límite para materiales</dt><dd>{format(chosen.materialDeadline)}</dd></div>}
          {chosen.status === 'deadline_unreachable' && <div><dt>Estado del plazo</dt><dd>Requiere revisión; no se ha adelantado ningún turno.</dd></div>}
          {chosen.latestLaunchAt && <div><dt>Última salida útil</dt><dd>{format(chosen.latestLaunchAt)}</dd></div>}
          {chosen.latestFinishAt && <div><dt>Fin necesario</dt><dd>{format(chosen.latestFinishAt)}</dd></div>}
        </dl>
        {chosen.latestFinishAt && chosen.finishAt && Date.parse(chosen.finishAt) > Date.parse(chosen.latestFinishAt)
          && <p className="planning-panel-error">El fin previsto se sale de la fecha objetivo.</p>}
        {costs && <div className="table-wrap">
          <table>
            <thead><tr><th>Material</th><th>Coste</th><th>Faltante previsto</th><th>Faltante al observar</th></tr></thead>
            <tbody>{RESOURCES.filter((material) => (costs[material] ?? 0) > 0).map((material) => {
              const row = observed.find((item) => item.material === material);
              return <tr key={material}>
                <th scope="row">{RESOURCE[material].label}</th>
                <td>{n(costs[material])}</td>
                <td>{n(chosen.budget?.missing[material])}</td>
                <td title={row ? 'Lectura ' + format(row.observedAt) : undefined}>{n(row?.missing)}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
        {chosen.quote && <p className="quiet">{chosen.quote.source}</p>}
        <Deadline key={chosen.id + (chosen.dueAt ?? '')} item={chosen} mutate={mutate} busy={busy} />
      </section>}
    </div>}
  </div>;
}

