'use client';

import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { protectionPlan, type Inventory, type ResourceAction, type Transport } from '../../lib/icariam/attack-response.mjs';
import type { City, LedgerRecord, Resource } from '../../lib/icariam/dashboard-types';
import { NumberField } from './combat-number-field';
import { cityName, n, RESOURCE, ResourceMark, RESOURCES, time } from './ui';

const kinds = {
  sawmill: 'Donar al aserradero',
  luxury: 'Donar al recurso de lujo',
  wonder: 'Donar a la maravilla',
  building: 'Iniciar una mejora',
};
type Spend = ResourceAction & { kind: keyof typeof kinds; building: string };
const statusLabel = {
  ready: 'Incluida en el cálculo',
  late: 'El gasto se aplicaría tarde',
  pending: 'Falta confirmar el gasto o su plazo',
  insufficient: 'Existencias insuficientes o pendientes de anotar',
};
const Limit = 1e12;

export function AttackProtection({ now, attackAt, target, city, cities, merchantCapacity }: {
  now: number; attackAt: number | null; target: string; city?: LedgerRecord<City>;
  cities: LedgerRecord<City>[]; merchantCapacity: number;
}) {
  const [inventory, setInventory] = useState<Inventory>({});
  const [loadedAt, setLoadedAt] = useState<string>();
  const [shipping, setShipping] = useState<Transport>({
    destination: '', available: false, capacity: merchantCapacity, waitMinutes: 0,
  });
  const [actions, setActions] = useState<Spend[]>([]);
  const sameCity = shipping.destination.trim().toLowerCase() === target.trim().toLowerCase();
  const plan = protectionPlan({
    now, attackAt, inventory, actions, transport: { ...shipping, available: shipping.available && !sameCity },
  });

  function importInventory() {
    if (!city) return;
    setInventory(Object.fromEntries(RESOURCES.map((resource) => [resource, {
      stock: city.data.stocks?.[resource], protectedAmount: city.data.protected?.[resource],
    }])));
    setLoadedAt(city.data._field_observed_at?.stocks ?? city.data.observed_at ?? city.updated_at);
  }
  function editStock(resource: Resource, field: 'stock' | 'protectedAmount', value?: number) {
    setInventory((old) => ({ ...old, [resource]: { ...old[resource], [field]: value } }));
  }
  function editAction(id: string, changes: Partial<Spend>) {
    setActions((old) => old.map((action) => action.id === id ? { ...action, ...changes } : action));
  }

  return <section className="panel hostile-section" aria-labelledby="hostile-protection-title">
    <h3 id="hostile-protection-title">Proteger recursos del saqueo</h3>
    {city?.data.stocks && <div className="hostile-actions">
      <button className="button secondary" type="button" onClick={importInventory}>Cargar inventario registrado</button>
      {loadedAt && <p className="quiet">Referencia del {time(loadedAt, true)}. Actualiza las cifras con la ciudad abierta.</p>}
    </div>}
    <div className="combat-table-wrap"><table className="combat-stat-table hostile-stock">
      <thead><tr><th scope="col">Recurso</th><th scope="col">Existencias</th><th scope="col">Protegido</th><th scope="col">Expuesto</th></tr></thead>
      <tbody>{plan.rows.map(({ resource, exposed }) => <tr key={resource}>
        <th scope="row"><span className="hostile-resource"><ResourceMark resource={resource} size={16} />{RESOURCE[resource].label}</span></th>
        <td><input type="number" inputMode="numeric" min={0} max={Limit}
          aria-label={'Existencias de ' + RESOURCE[resource].label.toLowerCase()} value={inventory[resource]?.stock ?? ''}
          onChange={(event) => editStock(resource, 'stock', asStock(event.currentTarget.value))} /></td>
        <td><input type="number" inputMode="numeric" min={0} max={Limit}
          aria-label={'Protegido de ' + RESOURCE[resource].label.toLowerCase()} value={inventory[resource]?.protectedAmount ?? ''}
          onChange={(event) => editStock(resource, 'protectedAmount', asStock(event.currentTarget.value))} /></td>
        <td>{n(exposed)}</td>
      </tr>)}</tbody>
    </table></div>

    <fieldset className="hostile-fieldset">
      <legend>Traslado por mercantes</legend>
      <div className="hostile-fields">
        <label className="field"><span>Destino seguro</span><input list="hostile-destinations" value={shipping.destination} maxLength={100}
          onChange={(event) => setShipping({ ...shipping, destination: event.currentTarget.value, available: false })} /></label>
        <datalist id="hostile-destinations">{cities.filter((candidate) => candidate.record_id !== city?.record_id)
          .map((candidate) => <option key={candidate.record_id} value={cityName(candidate)} />)}</datalist>
        <NumberField id="hostile-ships" label="Mercantes libres tras reservar refuerzos" min={0} max={10000000}
          optional value={shipping.ships} onChange={(ships) => setShipping({ ...shipping, ships })} />
        <NumberField id="hostile-capacity" label="Capacidad por mercante" min={1} max={10000000}
          value={shipping.capacity} onChange={(capacity) => setShipping({ ...shipping, capacity })} />
        <NumberField id="hostile-loading" label="Ritmo de carga (recursos/min)" min={1} max={1000000000}
          optional value={shipping.loadingRate} onChange={(loadingRate) => setShipping({ ...shipping, loadingRate })} />
        <NumberField id="hostile-queue" label="Minutos de espera antes de cargar" min={0} max={10080}
          value={shipping.waitMinutes ?? 0} onChange={(waitMinutes) => setShipping({ ...shipping, waitMinutes })} />
      </div>
      <label className="hostile-check"><input type="checkbox" checked={shipping.available} disabled={sameCity}
        onChange={(event) => setShipping({ ...shipping, available: event.currentTarget.checked })} />
        El puerto permite salir y en destino cabe la carga.
      </label>
      {sameCity && shipping.destination.trim() && <p className="hostile-note">Elige una ciudad distinta del objetivo.</p>}
    </fieldset>

    <fieldset className="hostile-fieldset">
      <legend>Donaciones y mejoras</legend>
      {actions.map((action, index) => {
        const allowed = action.kind === 'building' ? RESOURCES
          : action.kind === 'wonder' ? RESOURCES.filter((resource) => resource !== 'wood' && resource !== city?.data.island_resource)
          : ['wood'] as const;
        const prefix = 'hostile-spend-' + action.id;
        const status = plan.actions[index].status;
        return <div key={action.id} className="hostile-entry">
          <div className="hostile-fields">
            <label className="field"><span>Acción {index + 1}</span><select value={action.kind}
              onChange={(event) => editAction(action.id, { kind: event.currentTarget.value as Spend['kind'],
                cost: {}, available: false })}>
              {Object.entries(kinds).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
            </select></label>
            {action.kind === 'building' && <label className="field"><span>Edificio a mejorar</span><input value={action.building}
              maxLength={100} onChange={(event) => editAction(action.id, { building: event.currentTarget.value })} /></label>}
            <NumberField id={prefix + '-wait'} label="Minutos hasta el descuento" min={0} max={10080}
              value={action.waitMinutes ?? 0} onChange={(waitMinutes) => editAction(action.id, { waitMinutes })} />
            {allowed.map((resource) => <NumberField key={resource} id={prefix + '-' + resource}
              label={RESOURCE[resource].label} min={0} max={Limit} optional value={action.cost[resource]}
              onChange={(value) => editAction(action.id, { cost: { ...action.cost, [resource]: value } })} />)}
          </div>
          <div className="hostile-actions">
            <label className="hostile-check"><input type="checkbox" checked={action.available}
              onChange={(event) => editAction(action.id, { available: event.currentTarget.checked })} />
              Disponible según el juego
            </label>
            <small className="quiet">{statusLabel[status]}</small>
            <button className="button secondary icon-button" type="button" aria-label={'Quitar acción ' + (index + 1)}
              onClick={() => setActions((old) => old.filter((item) => item.id !== action.id))}><X size={17} aria-hidden="true" /></button>
          </div>
        </div>;
      })}
      <button className="button secondary" type="button" onClick={() => setActions((old) => [
        ...old, { id: crypto.randomUUID(), kind: 'building', building: '', cost: {}, waitMinutes: 0, available: false },
      ])}><Plus size={17} aria-hidden="true" />Añadir donación o mejora</button>
    </fieldset>

    <div className="hostile-plan" aria-live="polite">
      <strong>{n(plan.remaining)} de {n(plan.exposed)} recursos {plan.complete ? 'siguen expuestos' : 'expuestos con los datos disponibles'}</strong>
      <p className="quiet">{plan.shippingBudget === null ? 'Completa la llegada enemiga y los datos de carga para calcular la salida.'
        : plan.shippingBudget === 0 ? 'El plan no dispone de capacidad de salida antes del ataque.'
        : n(plan.shipsNeeded) + ' mercantes para el envío estimado, con disponibilidad y carga antes del impacto.'}</p>
      {!plan.complete && <p className="quiet">Completa existencias y protección en cada recurso para cerrar la estimación.</p>}
      <div className="combat-table-wrap"><table className="combat-stat-table">
        <thead><tr><th scope="col">Recurso</th><th scope="col">Gasto previsto</th><th scope="col">Por enviar</th><th scope="col">Expuesto al final</th></tr></thead>
        <tbody>{plan.rows.map((row) => <tr key={row.resource}>
          <th scope="row">{RESOURCE[row.resource].label}</th>
          <td>{n(row.spent)}</td><td>{n(row.shipped)}</td><td>{n(row.remaining)}</td>
        </tr>)}</tbody>
      </table></div>
    </div>
  </section>;
}

function asStock(value: string) {
  if (!value || !Number.isFinite(Number(value))) return undefined;
  return Math.max(0, Math.min(Limit, Math.trunc(Number(value))));
}
