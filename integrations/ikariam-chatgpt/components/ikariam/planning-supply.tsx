'use client';

import { Grape, Warehouse } from 'lucide-react';
import { useState } from 'react';
import type { DashboardState, City, LedgerRecord } from '../../lib/icariam/dashboard-types';
import type { PlanningAction, PlanningState } from '../../lib/icariam/planning';
import { cityName, coordLabel, Empty, fieldDate, Field, n, RESOURCES, RESOURCE, ResourceMark, time } from './ui';
import './planning-panels.css';

type SupplyProps = {
  data: DashboardState;
  planning: PlanningState;
  mutate: (action: PlanningAction) => Promise<boolean>;
  busy: boolean;
};

function Coordinates({ city }: { city: LedgerRecord<City> }) {
  const coordinates = city.data.coordinates;
  return coordinates && <small>{coordLabel(coordinates.x, coordinates.y)}</small>;
}

function WineReserveForm({ planning, mutate, busy }: Omit<SupplyProps, 'data'>) {
  const [days, setDays] = useState(String(planning.wineReserveDays));
  const [minimum, setMinimum] = useState(String(planning.wineReserveMinimum));
  const changed = Number(days) !== planning.wineReserveDays || Number(minimum) !== planning.wineReserveMinimum;

  return <form className="planning-panel-form planning-wine-form" onSubmit={(event) => {
    event.preventDefault();
    void mutate({ type: 'set_wine_target', days: Number(days), minimum: Number(minimum) });
  }}>
    <Field label="Días de autonomía" hint="Con el balance local de vino registrado">
      <input type="number" inputMode="numeric" min={1} max={365} step={1} required value={days}
        onChange={(event) => setDays(event.target.value)} disabled={busy} />
    </Field>
    <Field label="Vino extra por ciudad" hint="Unidades por encima de lo asegurado">
      <input type="number" inputMode="numeric" min={1} max={1_000_000} step={1} required value={minimum}
        onChange={(event) => setMinimum(event.target.value)} disabled={busy} />
    </Field>
    <button className="button primary" type="submit" disabled={busy || !changed}>Guardar objetivo</button>
  </form>;
}

function getWineBalance(city: City) {
  const observed = fieldDate(city, 'net_per_hour.wine');
  const net = city.net_per_hour?.wine;
  if (net == null || !Number.isFinite(net) || !observed || !Number.isFinite(Date.parse(observed))) return null;

  const wineBuildingsChanged = ['buildings.taberna', 'buildings.prensa_vino'].some((key) => {
    const changedAt = city._field_observed_at?.[key];
    return changedAt && Date.parse(changedAt) > Date.parse(observed);
  });
  return wineBuildingsChanged ? null : { net, observed };
}

function WineReserveRow({ city, planning }: Pick<SupplyProps, 'planning'> & { city: LedgerRecord<City> }) {
  const { stocks, protected: protectedStock, capacity } = city.data;
  const available = stocks?.wine;
  const safe = protectedStock?.wine;
  const totalCapacity = capacity?.wine;
  const balance = getWineBalance(city.data);
  const stockDate = fieldDate(city.data, 'stocks.wine');
  const paired = balance && available != null && stockDate === balance.observed;
  const dailyUse = paired ? Math.max(0, -balance.net) * 24 : null;
  const wanted = safe == null ? null : Math.max(safe + planning.wineReserveMinimum, Math.ceil((dailyUse ?? 0) * planning.wineReserveDays));
  const target = wanted == null || totalCapacity == null ? wanted : Math.min(wanted, totalCapacity);
  const limited = wanted != null && target != null && wanted > target;
  const missing = available == null || target == null ? null : Math.max(0, target - available);
  const coverageLabel = limited ? 'Capacidad alcanzada' : paired ? 'Cubierto' : 'Mínimo cubierto';
  const autonomy = dailyUse && available != null ? available / dailyUse : null;

  return <tr>
    <th scope="row"><strong>{cityName(city)}</strong><Coordinates city={city} /></th>
    <td><strong>{n(available)}</strong><small>{available == null ? 'Saldo sin lectura' : time(stockDate)}</small></td>
    <td data-coverage={missing == null ? undefined : missing > 0 || limited ? 'gap' : 'covered'}>
      <strong>{n(target)}</strong>
      {limited && <small data-units="missing">Almacén insuficiente para {n(wanted)}</small>}
      {safe == null ? <small>Tramo seguro sin lectura</small> : totalCapacity == null && <small>Capacidad total sin lectura</small>}
      {missing != null && <small data-units={missing > 0 ? 'missing' : undefined}>{missing > 0 ? `Faltan ${n(missing)}` : coverageLabel}</small>}
    </td>
    <td>
      <strong>{autonomy != null ? `${n(autonomy)} días` : paired ? 'Sin déficit local' : '—'}</strong>
      {balance ? <small title={`Balance registrado el ${time(balance.observed, true)}`}>{balance.net > 0 ? '+' : ''}{n(balance.net)} u/h · {time(balance.observed)}{!paired && ' · Corte distinto'}</small>
        : <small>Balance local pendiente de verificar</small>}
    </td>
  </tr>;
}

export function PlanningSupply({ data, planning, mutate, busy }: SupplyProps) {
  const readings = data.cities.flatMap(({ data: city }) => RESOURCES.map((resource) => {
    const stock = city.stocks?.[resource];
    const safe = city.protected?.[resource];
    return stock == null || safe == null ? null : stock >= safe;
  }));
  const covered = readings.filter((reading) => reading === true).length;
  const unknown = readings.filter((reading) => reading == null).length;

  return <div className="planning-panel-stack">
    <section className="panel planning-panel-section" aria-labelledby="planning-supply-heading">
      <div className="card-head">
        <div className="planning-panel-title"><span className="feature-icon"><Warehouse size={21} aria-hidden="true" /></span>
          <div><h3 id="planning-supply-heading">Abastecimiento de todas las ciudades</h3>
            <p>Objetivo permanente del 100 % del tramo asegurado contra robo.</p></div>
        </div>
        {readings.length > 0 && <span className="planning-panel-status" data-variant={covered === readings.length ? 'active' : undefined}>
          {covered}/{readings.length} cubiertos{unknown > 0 ? ` · ${unknown} sin confirmar` : ''}
        </span>}
      </div>
      {data.cities.length > 0 ? <div className="planning-supply-wrap" tabIndex={0} role="region" aria-label="Saldos y objetivos seguros por ciudad">
        <table className="planning-supply-table">
          <thead><tr><th scope="col">Ciudad</th>{RESOURCES.map((resource) => <th scope="col" key={resource}>
            <span className="inline-resource"><ResourceMark resource={resource} size={16} />{RESOURCE[resource].label}</span>
          </th>)}</tr></thead>
          <tbody>{data.cities.map((city) => <tr key={city.record_id}>
            <th scope="row"><strong>{cityName(city)}</strong><Coordinates city={city} /></th>
            {RESOURCES.map((resource) => {
              const stock = city.data.stocks?.[resource];
              const safe = city.data.protected?.[resource];
              const gap = stock == null || safe == null ? null : Math.max(0, safe - stock);
              const observed = fieldDate(city.data, `stocks.${resource}`);
              return <td key={resource} data-coverage={gap == null ? undefined : gap > 0 ? 'gap' : 'covered'}>
                <strong title={observed && stock != null ? `Saldo del ${time(observed, true)}` : undefined}>{n(stock)}</strong>
                <small>{safe == null ? 'Seguro sin lectura' : `${n(safe)} seguro`}</small>
                {stock == null && <small>Saldo sin lectura</small>}
                {gap != null && gap > 0 && <small data-units="missing">Faltan {n(gap)}</small>}
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div> : <Empty>Añade ciudades al registro para calcular su abastecimiento.</Empty>}
    </section>

    <section className="panel planning-panel-section" aria-labelledby="planning-wine-heading">
      <div className="card-head">
        <div className="planning-panel-title"><span className="feature-icon wine"><Grape size={21} aria-hidden="true" /></span>
          <div><h3 id="planning-wine-heading">Reserva adicional de vino</h3>
            <p>Autonomía de cada ciudad sin importaciones de la colonia de vino.</p></div>
        </div>
      </div>
      <WineReserveForm key={`${data.account?.record_id}:${planning.wineReserveDays}:${planning.wineReserveMinimum}`}
        planning={planning} mutate={mutate} busy={busy || !data.account} />
      {data.cities.length > 0 && <div className="planning-supply-wrap" tabIndex={0} role="region" aria-label="Objetivos y autonomía de vino">
        <table className="planning-supply-table planning-wine-table">
          <thead><tr><th scope="col">Ciudad</th><th scope="col">Vino observado</th><th scope="col">Objetivo de vino</th><th scope="col">Autonomía estimada</th></tr></thead>
          <tbody>{data.cities.map((city) => <WineReserveRow city={city} planning={planning} key={city.record_id} />)}</tbody>
        </table>
      </div>}
      <p className="quiet">Se toma el mayor valor entre el tramo seguro más el extra y el vino necesario para los días elegidos, dentro de la capacidad conocida. El objetivo por días y la autonomía requieren que el saldo y el balance neto correspondan a la misma lectura.</p>
    </section>
  </div>;
}
