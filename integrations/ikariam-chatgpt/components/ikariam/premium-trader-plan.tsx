'use client';

import { Coins } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { OperationalView } from '../../lib/icariam/operational-planning';
import { PREMIUM_TRADER_TITLE } from '../../lib/icariam/planning';
import type { PlanningAction, PremiumTraderPlan } from '../../lib/icariam/planning';
import { n, RESOURCE, RESOURCES, ResourceMark, time } from './ui';
import './premium-trader-plan.css';

export function PremiumTraderPlanCard({ accountId, revision, cityName, premium, mutate, busy }: {
  accountId: string; revision: string; cityName: string; premium: PremiumTraderPlan;
  mutate: (action: PlanningAction) => Promise<boolean>; busy: boolean;
}) {
  const [request, setRequest] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; plan?: OperationalView; error?: boolean }>();
  const requestKey = accountId + ':' + revision + ':' + request;
  useEffect(() => {
    if (!premium.enabled) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ accountId, view: 'operations' });
    void fetch('/api/dashboard/planning?' + query, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('El cálculo del acopio no está disponible.');
      const plan: OperationalView = await response.json();
      if (!controller.signal.aborted) setLoaded({ key: requestKey, plan });
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded({ key: requestKey, error: true });
    });
    return () => controller.abort();
  }, [accountId, premium.enabled, requestKey]);

  const result = premium.enabled && loaded?.key === requestKey ? loaded.plan : undefined;
  const merchant = result?.premiumTrader;
  const intake = merchant?.intake;
  const goal = result?.milestones.find((item) => item.id === merchant?.warehouseMilestoneId);
  const level = merchant?.level ?? premium.level;
  const status = !premium.enabled ? 'Pausado' : merchant?.quoteReady ? 'Preparar canje' : 'Activo';
  return <section className="premium-trader-plan" aria-labelledby="premium-trader-title">
    <header className="premium-trader-head">
      <span className="feature-icon"><Coins size={21} aria-hidden="true" /></span>
      <div><h3 id="premium-trader-title">{PREMIUM_TRADER_TITLE}</h3><p>{cityName} · Acopio de excedentes</p></div>
      <button className={'button ' + (premium.enabled ? 'primary' : 'secondary')} type="button" role="switch"
        aria-label="Activar plan Premium - Mercader" aria-checked={premium.enabled} disabled={busy}
        onClick={() => void mutate({ type: 'set_premium_trader', enabled: !premium.enabled })}>
        {premium.enabled ? 'ON' : 'OFF'}
      </button>
    </header>
    <div className="premium-trader-steps">
      <div><h4>Almacén</h4>
        <p>{level == null ? 'Inventario por verificar' : level > 0 ? 'Nivel registrado ' + n(level) : 'Construcción pendiente'}</p>
        {goal?.level && <p className="quiet">Próxima obra prioritaria · Nivel {n(goal.level)}</p>}
      </div>
      <div><h4>Acopio</h4>
        {intake?.target != null ? <>
          <strong>{n(intake.gathered)} / {n(intake.target)}</strong>
          {intake.gathered != null && <progress aria-label="Avance del acopio" value={Math.min(intake.gathered, intake.target)} max={intake.target} />}
          {intake.inbound > 0 && <p className="quiet">{n(intake.inbound)} unidades en tránsito</p>}
        </> : <p>{premium.enabled ? 'Existencias y capacidad por cotejar' : 'En pausa'}</p>}
        <p className="quiet">Meta inicial · {n(premium.targetFraction * 100)} % de la capacidad de un material</p>
      </div>
      <div><h4>Mercader</h4><p>{status}</p>
        <p className="quiet">{merchant?.quoteReady
          ? 'Revisar el lote, el resultado y la Ambrosía en el juego.'
          : 'La oferta se prepara al completar el Almacén y el acopio.'}</p>
      </div>
    </div>
    {premium.enabled && loaded?.key !== requestKey && <p className="quiet" role="status">Calculando excedentes…</p>}
    {premium.enabled && loaded?.key === requestKey && loaded.error && <div className="premium-trader-error">
      <p role="alert">No se ha podido calcular el acopio.</p>
      <button type="button" className="button secondary" onClick={() => setRequest((value) => value + 1)}>Volver a calcular</button>
    </div>}
    {intake && intake.gathered == null && <p className="quiet">Actualizar los saldos, tasas y reservas de {cityName} para calcular el acopio.</p>}
    {!!intake?.routeCandidates?.length && <details className="premium-trader-candidates">
      <summary>Rutas viables según el corte ({n(intake.routeCandidates.length)})</summary>
      <ul className="premium-trader-routes">
        {intake.routeCandidates.map((route) => <li key={route.id}>
          <strong>{result?.cityNames[route.originId] ?? route.originId}</strong>
          <p>{RESOURCES.flatMap((id) => route.cargo[id]
            ? [n(route.cargo[id]) + ' ' + RESOURCE[id].label.toLowerCase()] : []).join(' · ')}</p>
          <small>Salida {time(route.departAt)} · Llegada {time(route.arriveAt)} · Regreso de mercantes {time(route.returnAt)}</small>
        </li>)}
      </ul>
      <p className="quiet">Horas previstas según la evidencia registrada. No son envíos cursados ni acreditan la disponibilidad real.</p>
    </details>}
    {!!intake?.candidates.length && <details className="premium-trader-candidates">
      <summary>Excedentes de referencia, sin ruta confirmada</summary>
      <div className="table-wrap">
        <table><thead><tr><th scope="col">Origen</th><th scope="col">Material</th><th scope="col">Cantidad</th></tr></thead>
          <tbody>{intake.candidates.map((item) => <tr key={item.originId + ':' + item.material}>
            <th scope="row">{result?.cityNames[item.originId] ?? item.originId}</th>
            <td><span><ResourceMark resource={item.material} size={16} />{RESOURCE[item.material].label}</span></td>
            <td>{n(item.amount)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="quiet">Cálculo al {time(result?.asOf, true)}. SHIPPER verifica capacidad a la llegada, reservas y disponibilidad de barcos.</p>
    </details>}
  </section>;
}
