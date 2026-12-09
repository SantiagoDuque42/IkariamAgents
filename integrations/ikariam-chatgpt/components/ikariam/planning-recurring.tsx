import { Clapperboard, ShipWheel } from 'lucide-react';
import type { RecurringPlan, RecurringPlanId } from '../../lib/icariam/planning';
import { Empty, time } from './ui';
import './planning-panels.css';

const plans = {
  piracy: {
    title: 'Rapiña',
    Icon: ShipWheel,
    action: 'Revisa la Fortaleza, concilia la misión anterior y aborda si hay una misión disponible.',
  },
  projection_theater: {
    title: 'Proyecciones culturales',
    Icon: Clapperboard,
    action: 'Selecciona la proyección, pulsa Play en el vídeo y verifica el premio al terminar.',
  },
} as const;

const labels: Record<string, string> = {
  available: 'Disponible', running: 'En curso', waiting: 'En espera',
  rewarded: 'Recompensa acreditada', unconfirmed: 'Resultado pendiente',
  blocked_security_check: 'Código de seguridad', unavailable: 'Sin disponibilidad',
};

export function PlanningRecurring({ id, plan }: { id: RecurringPlanId; plan: RecurringPlan | null }) {
  const { title, Icon, action } = plans[id];
  return <section className="panel planning-panel-section">
    <div className="planning-panel-title">
      <span className="feature-icon"><Icon size={22} aria-hidden="true" /></span>
      <div>
        <h2>{title}</h2>
        {plan?.enabled && <p>Al cierre de cada turno</p>}
      </div>
    </div>
    {!plan ? <Empty>Este plan aún no está configurado para la cuenta.</Empty> : <>
      <span className="planning-panel-status" data-variant={plan.enabled ? 'active' : undefined}>
        {plan.enabled ? 'Activo' : 'En pausa'}
      </span>
      <p>{action}</p>
      <dl className="operation-dates">
        {plan.cityName && <div><dt>Ciudad</dt><dd>{plan.cityName}</dd></div>}
        <div><dt>Última comprobación</dt><dd>{plan.observedAt ? time(plan.observedAt, true) : 'Por comprobar'}</dd></div>
        <div><dt>Resultado</dt><dd>{(plan.status && labels[plan.status]) || 'Por comprobar'}</dd></div>
        <div><dt>Disponibilidad estimada</dt><dd>{plan.nextAvailableAt ? time(plan.nextAvailableAt, true) : 'Por confirmar'}</dd></div>
      </dl>
      {plan.outcome && <p className="quiet">{plan.outcome}</p>}
    </>}
  </section>;
}
