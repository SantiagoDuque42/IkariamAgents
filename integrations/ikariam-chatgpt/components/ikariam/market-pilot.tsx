import { Store } from 'lucide-react';
import type { DashboardState } from '../../lib/icariam/dashboard-types';
import { contentFields, fields, text } from '../../lib/icariam/planning';
import { n, time } from './ui';

const states: Record<string, string> = {
  pending: 'Pendiente', dispatch_pending: 'Reservada', unknown: 'Pendiente de conciliación',
  failed_no_effect: 'Pendiente de revalidación', in_transit: 'En tránsito', confirmed: 'Liquidada',
  unfilled: 'Regreso sin venta', cancelled: 'Cancelada',
};

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function MarketPilot({ data }: { data: DashboardState }) {
  const accountId = data.account?.record_id;
  const world = data.account?.data.server_settings?.server_code;
  const entry = data.entries.find(row => row.kind === 'note' && row.record_id === 'ops-diplomat-tienda-v1'
    && row.account_id === accountId);
  const body = contentFields(entry?.data.content);
  if (!accountId || !world || body.schema_version !== 1 || body.world !== world || body.account_id !== accountId) return null;
  const city = data.cities.find(row => row.record_id === body.city_id && row.account_id === accountId);
  const market = fields(body.market);
  const pilot = fields(body.pilot);
  const estado = states[text(pilot.status) ?? ''];
  const observed = text(body.observed_at);
  const buyer = text(pilot.buyer);
  const destination = text(pilot.destination_city);
  const { available_merchants: available, total_merchants: total } = market;
  return <section className="panel trade-intro" aria-labelledby="market-pilot-title">
    <span className="feature-icon"><Store size={22} aria-hidden="true" /></span>
    <div><h3 id="market-pilot-title">Tienda{city?.data.name ? ' · ' + city.data.name : ''}</h3>
      {estado && pilot.side === 'sell' && pilot.resource === 'wine' && isCount(pilot.unit_gold)
        && isCount(pilot.max_quantity) && <p><strong>{estado}</strong> · Prueba de venta de hasta {n(pilot.max_quantity)} de vino
          a {n(pilot.unit_gold)} de oro por unidad{buyer && destination ? ' · ' + buyer + ' en ' + destination : ''}</p>}
      {isCount(available) && isCount(total) && <p className="quiet">{n(available)} de {n(total)} mercantes libres
        {observed && Number.isFinite(Date.parse(observed)) ? ' en la lectura del ' + time(observed, true) : ' en la última lectura'}</p>}
      {pilot.status !== 'pending' && text(pilot.reason) && <p className="quiet">{text(pilot.reason)}</p>}
    </div>
  </section>;
}
