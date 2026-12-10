'use client';

import { Clock3, Play, Ship, Swords, Tent } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  BARBARIAN_SEEDS, MERCHANT_CAPACITY, barbarianCargoWeight, barbarianFleet, barbarianSourceFor,
  barbarianSources, barbarianVillage, barbarianVillages, rebuildingEnds,
  simulateBarbarianExpedition, suggestBarbarianArmy,
  type ExpeditionProfile, type ExpeditionResult, type ExpeditionScenario, type ExpeditionSuggestion,
} from '../../lib/icariam/barbarian-expedition.mjs';
import { battlefield, type BattleResult } from '../../lib/icariam/combat.mjs';
import { NumberField } from './combat-number-field';
import { CombatUnitIcon } from './combat-unit-icon';
import { External, n, RESOURCES, RESOURCE, ResourceMark } from './ui';
import './barbarian-expedition.css';

type VillageStatus = 'unknown' | 'open' | 'rebuilding';
type Counts = Record<string, number>;
type Profile = ExpeditionProfile;
type Props = Pick<ExpeditionScenario, 'attacker' | 'units'> & {
  armyEditor: ReactNode;
  applyArmy: (army: Counts) => void;
  renderReport: (result: BattleResult, round: number, select: (round: number) => void) => ReactNode;
};

const sum = (counts: Counts) => Object.values(counts).reduce((total, count) => total + count, 0);
const localTime = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' });
const formatSpread = ([first, last]: [number, number]) => first === last ? n(first) : n(first) + '–' + n(last);

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? hours + ' h' + (rest ? ' ' + rest + ' min' : '') : rest + ' min';
}

function LevelSelect({ label, value, select }: { label: string; value: number; select: (level: number) => void }) {
  return <label className="field"><span>{label}</span><select value={value}
    onChange={(event) => select(Number(event.currentTarget.value))}>
    {barbarianVillages.map(({ level }) => <option key={level} value={level}>Nivel {level}</option>)}
  </select></label>;
}

function UnitRows({ army, unitNames, additions }: { army: Counts; unitNames: Map<string, string>; additions?: Counts }) {
  return <div className="combat-table-wrap"><table className="combat-stat-table">
    <thead><tr><th scope="col">Unidad</th><th scope="col">{additions ? 'Enviar' : 'Defensores'}</th>
      {additions && <th scope="col">Por añadir</th>}</tr></thead>
    <tbody>{Object.entries(army).filter(([, count]) => count > 0).map(([id, count]) => <tr key={id}>
      <th scope="row"><span className="combat-unit-label"><CombatUnitIcon unitId={id} />{unitNames.get(id) ?? id}</span></th>
      <td>{n(count)}</td>{additions && <td>{n(additions[id] ?? 0)}</td>}
    </tr>)}</tbody>
  </table></div>;
}

export function BarbarianExpedition({ attacker, units, armyEditor, applyArmy, renderReport }: Props) {
  const [level, setLevel] = useState(1);
  const [winsAt50, setWinsAt50] = useState(0);
  const [status, setStatus] = useState<VillageStatus>('unknown');
  const [defeatedLevel, setDefeatedLevel] = useState(1);
  const [victoryAt, setVictoryAt] = useState('');
  const [countdown, setCountdown] = useState<{ minutes: number; endsAt: number }>();
  const [now, setNow] = useState(0);
  const [otherIsland, setOtherIsland] = useState(false);
  const [ships, setShips] = useState<number>();
  const [capacity, setCapacity] = useState(MERCHANT_CAPACITY);
  const [lootOverride, setLootOverride] = useState<number>();
  const [observedWeight, setObservedWeight] = useState<{ armyKey: string; value: number }>();
  const [profile, setProfile] = useState<Profile>('rams');
  const [checkedArmy, setCheckedArmy] = useState('');
  const [evaluation, setEvaluation] = useState<{ key: string; result: ExpeditionResult }>();
  const [suggestion, setSuggestion] = useState<{ key: string; value: ExpeditionSuggestion | null }>();
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (status !== 'rebuilding') return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [status]);

  const village = barbarianVillage(level, winsAt50);
  const source = barbarianSourceFor(level);
  const loot = lootOverride ?? sum(village.loot);
  const attackSize = sum(attacker.army);
  const armyKey = JSON.stringify(attacker.army);
  const weightOverride = observedWeight?.armyKey === armyKey ? observedWeight.value : undefined;
  const weight = otherIsland ? weightOverride ?? (attackSize > 0 ? barbarianCargoWeight(attacker.army) : null) : 0;
  const fleet = barbarianFleet({ loot, troopWeight: weight, capacity, available: ships ?? null });
  const rebuild = rebuildingEnds({
    observedEnd: countdown?.endsAt ?? NaN, victoryAt: Date.parse(victoryAt), defeatedLevel, now,
  });
  const waiting = status === 'rebuilding' && (!rebuild || rebuild.at > now);
  const open = status === 'open';
  const readyFleet = fleet.deficit === 0;
  const unitNames = new Map(units.map(({ id, name }) => [id, name]));
  const scenario = { village, attacker, units };
  const key = JSON.stringify({ village, attacker });
  const proposalKey = key + profile;
  const result = evaluation?.key === key ? evaluation.result : undefined;
  const proposal = suggestion?.key === proposalKey ? suggestion.value : undefined;
  const wins = result?.complete === true && result.wins === BARBARIAN_SEEDS.length;
  const armyAvailable = checkedArmy === armyKey;
  const ready = open && readyFleet && wins && armyAvailable;

  function selectLevel(next: number) {
    setLevel(next);
    setDefeatedLevel(Math.max(1, next - 1));
    setStatus('unknown');
    setVictoryAt('');
    setCountdown(undefined);
    setLootOverride(undefined);
    setWinsAt50(0);
    setProfile(next < 20 ? 'rams' : next < 30 ? 'catapults' : 'mortars');
  }

  const checks = [
    { title: 'Pueblo', icon: Tent, ok: open, detail: open ? 'Atacable confirmado' : waiting ? 'En reconstrucción' : 'Por comprobar' },
    { title: 'Mercantes', icon: Ship, ok: readyFleet, detail: readyFleet ? 'Cabe todo el botín'
      : fleet.deficit ? 'Faltan ' + n(fleet.deficit) : 'Por comprobar' },
    { title: 'Ejército', icon: Swords, ok: wins && armyAvailable, detail: wins
      ? armyAvailable ? 'Victoria estimada' : 'Confirma disponibilidad'
      : result ? result.complete ? result.wins ? 'Resultado variable' : 'Sin victoria estimada' : 'Datos incompletos' : 'Por simular' },
  ];

  return <div className="barbarian-expedition">
    <section className="panel barbarian-overview" aria-labelledby="barbarian-title">
      <div className="card-head"><div><h3 id="barbarian-title">Expedición bárbara</h3>
        <p>Comprueba la salida para el nivel {level}.</p></div>
        <strong className="barbarian-status" data-ready={ready} role="status">
          {ready ? 'Expedición preparada según la estimación' : 'Preparación pendiente'}
        </strong>
      </div>
      <dl className="barbarian-checks">{checks.map(({ title, icon: Icon, detail, ok }) => <div key={title} data-ready={ok}>
        <Icon size={20} aria-hidden="true" /><div><dt>{title}</dt><dd>{detail}</dd></div>
      </div>)}</dl>
    </section>

    <div className="barbarian-grid">
      <section className="panel barbarian-section" aria-labelledby="barbarian-village-title">
        <h3 id="barbarian-village-title">Pueblo y reconstrucción</h3>
        <div className="barbarian-fields">
          <LevelSelect label="Nivel al que quieres atacar" value={level} select={selectLevel} />
          <label className="field"><span>Estado visto en el juego</span><select value={status}
            onChange={(event) => { setNow(Date.now()); setStatus(event.currentTarget.value as VillageStatus); }}>
            <option value="unknown">Por comprobar</option>
            <option value="open">Pueblo atacable</option>
            <option value="rebuilding">En ruinas</option>
          </select></label>
          {level === 50 && <NumberField id="barbarian-wins-at-50" label="Victorias previas en nivel 50"
            value={winsAt50} min={0} max={191} onChange={setWinsAt50} />}
        </div>
        <p className="barbarian-clock"><Clock3 size={18} aria-hidden="true" />
          <span>Al vencer al nivel {level}, la reconstrucción tarda <strong>{duration(village.rebuildMinutes)}</strong> de referencia.</span>
        </p>
        {status === 'rebuilding' && <div className="barbarian-rebuild">
          <NumberField id="barbarian-countdown" label="Minutos restantes que muestra el juego" min={0} max={10080}
            optional value={countdown?.minutes} onChange={(minutes) => {
              const observedAt = Date.now();
              setNow(observedAt);
              setCountdown(minutes === undefined ? undefined : { minutes, endsAt: observedAt + minutes * 60_000 });
            }} placeholder="Según el contador del pueblo" />
          {!countdown && <div className="barbarian-fields">
            <label className="field"><span>Hora de la última victoria</span>
              <input type="datetime-local" value={victoryAt} onInput={(event) => {
                setVictoryAt(event.currentTarget.value);
                setNow(Date.now());
              }} />
            </label>
            <LevelSelect label="Nivel de la última victoria" value={defeatedLevel} select={setDefeatedLevel} />
          </div>}
          {rebuild && now > 0 && <p className="barbarian-clock"><Clock3 size={18} aria-hidden="true" />
            <span>{rebuild.observed ? 'Fin registrado' : 'Fin estimado'} <strong>{localTime.format(rebuild.at)}</strong>
              {waiting ? ' · Quedan ' + duration(Math.ceil((rebuild.at - now) / 60_000))
                : ' · Comprueba si el pueblo ya está atacable.'}</span>
          </p>}
        </div>}
        {level === 50 && <p className="quiet">Cada victoria anterior en 50 añade un 20 % de la guarnición inicial.</p>}
        <External href={source}>Consultar referencia del nivel</External>
      </section>

      <section className="panel barbarian-section" aria-labelledby="barbarian-loot-title">
        <h3 id="barbarian-loot-title">Botín y mercantes</h3>
        <dl className="barbarian-loot">{RESOURCES.map((resource) => <div key={resource}>
          <dt><ResourceMark resource={resource} size={15} />{RESOURCE[resource].label}</dt><dd>{n(village.loot[resource])}</dd>
        </div>)}</dl>
        <div className="barbarian-fields">
          <NumberField id="barbarian-loot" label="Botín total visto en el juego" min={0} max={1e9}
            optional value={lootOverride} onChange={setLootOverride} placeholder={n(loot)} />
          <NumberField id="barbarian-ships" label="Mercantes libres" min={0} max={10000000}
            optional value={ships} onChange={setShips} placeholder="Indica los disponibles" />
          <NumberField id="barbarian-capacity" label="Capacidad por mercante" min={1} max={1e7}
            value={capacity} onChange={setCapacity} />
          <label className="field"><span>Origen del ejército</span><select value={otherIsland ? 'sea' : 'land'}
            onChange={(event) => { setOtherIsland(event.currentTarget.value === 'sea'); setObservedWeight(undefined); }}>
            <option value="land">Misma isla</option><option value="sea">Otra isla</option>
          </select></label>
          {otherIsland && <NumberField id="barbarian-weight" label="Peso observado de las tropas" min={0} max={1e9}
            optional value={weightOverride} onChange={(value) => setObservedWeight(value === undefined ? undefined : { armyKey, value })}
            placeholder={weight === null ? 'Según las tropas elegidas' : n(weight)} />}
        </div>
        <dl className="barbarian-totals">
          <div><dt>Botín {lootOverride === undefined ? 'de referencia' : 'observado'}</dt><dd>{n(loot)}</dd></div>
          {otherIsland && <div><dt>Peso {weightOverride === undefined ? 'estimado' : 'observado'}</dt><dd>{n(weight)}</dd></div>}
          <div><dt>Mercantes necesarios</dt><dd>{n(fleet.required)}</dd></div>
        </dl>
        {fleet.deficit !== null && fleet.deficit > 0 && <p className="barbarian-shortage">
          Faltan <strong>{n(fleet.deficit)}</strong> mercantes. Capacidad para {n(fleet.lootInOneTrip)} de {n(loot)} recursos en una salida.
        </p>}
        <p className="quiet">Carga total dividida por capacidad, redondeando hacia arriba. Para cruzar a otra isla se suma el peso de todas las tropas enviadas.</p>
      </section>
    </div>

    <div className="barbarian-grid">
      {armyEditor}
      <section className="panel barbarian-section" aria-labelledby="barbarian-defenders-title">
        <h3 id="barbarian-defenders-title">Guarnición de nivel {level}</h3>
        <p className="quiet">{n(sum(village.army))} defensores · Muralla {village.wallLevel || 'ausente'} · Campo {battlefield('land', village.fieldLevel).label.toLocaleLowerCase('es')}</p>
        <UnitRows army={village.army} unitNames={unitNames} />
        <p className="quiet">Guarnición de referencia. Contrástala con el pueblo de Atlas antes de salir.</p>
      </section>
    </div>

    <section className="panel barbarian-section" aria-labelledby="barbarian-plan-title">
      <h3 id="barbarian-plan-title">Comprobar el ejército</h3>
      <div className="barbarian-action-row">
        <button className="button primary" type="button" disabled={attackSize === 0} onClick={() => {
          setEvaluation({ key, result: simulateBarbarianExpedition({ ...scenario, includeSlots: true }) });
          setRound(0);
        }}><Play size={17} aria-hidden="true" />Simular ejército</button>
        <label className="field"><span>Tropas para los refuerzos</span><select value={profile}
          onChange={(event) => setProfile(event.currentTarget.value as Profile)}>
          <option value="rams">Hoplitas y arietes</option>
          <option value="catapults">Hoplitas y catapultas</option>
          <option value="mortars">Gigantes a vapor y morteros</option>
        </select></label>
        <button className="button secondary" type="button" onClick={() =>
          setSuggestion({ key: proposalKey, value: suggestBarbarianArmy({ ...scenario, profile }) })}>Proponer refuerzos</button>
      </div>
      <label className="barbarian-confirm-army"><input type="checkbox" disabled={attackSize === 0}
        checked={armyAvailable} onChange={(event) => setCheckedArmy(event.currentTarget.checked ? armyKey : '')} />
        He comprobado que estas tropas están disponibles en origen.
      </label>
      {result && <p className="barbarian-result" role="status">
        <strong>{result.wins} de {BARBARIAN_SEEDS.length} simulaciones ganadas.</strong>
        {' '}{formatSpread(result.rounds)} rondas · {formatSpread(result.losses)} bajas propias estimadas.
        {!result.complete && ' Hay unidades fuera del cálculo.'}
      </p>}
      {proposal === null && <p className="barbarian-shortage" role="status">
        Las composiciones probadas con estas mejoras no dieron una victoria reproducible. Revisa el armamento, la Fragua o los refuerzos por rondas en Terrestre.
      </p>}
      {proposal && Object.keys(proposal.additions).length === 0 && <p className="barbarian-result" role="status">
        Tu ejército actual ganó las {BARBARIAN_SEEDS.length} simulaciones.
      </p>}
      {proposal && Object.keys(proposal.additions).length > 0 && <div className="barbarian-proposal">
        <h4>Composición que ganó las {BARBARIAN_SEEDS.length} simulaciones</h4>
        <p className="quiet">{formatSpread(proposal.result.rounds)} rondas · {formatSpread(proposal.result.losses)} bajas estimadas
          {otherIsland && ' · ' + n(barbarianCargoWeight(proposal.army)) + ' de peso estimado'}</p>
        <UnitRows army={proposal.army} unitNames={unitNames} additions={proposal.additions} />
        <button type="button" className="button secondary" onClick={() => { setCheckedArmy(''); applyArmy(proposal.army); }}>
          Cargar composición en el atacante
        </button>
      </div>}
    </section>
    {result && <details className="barbarian-report">
      <summary>Ver el parte por rondas de la primera simulación</summary>
      {renderReport(result.report, round, setRound)}
    </details>}

    <details className="panel barbarian-levels">
      <summary>Reconstrucción, botín y mercantes por nivel</summary>
      <p className="quiet">Referencias para una victoria por nivel. Los mercantes de esta tabla cubren el botín base con la capacidad seleccionada.</p>
      <div className="combat-table-wrap"><table className="combat-stat-table">
        <thead><tr><th scope="col">Nivel</th><th scope="col">Reconstrucción tras vencer</th>
          <th scope="col">Botín en recursos</th><th scope="col">Mercantes para botín</th></tr></thead>
        <tbody>{barbarianVillages.map((row) => <tr key={row.level} data-selected={row.level === level}>
          <th scope="row">{row.level}</th><td>{duration(row.rebuildMinutes)}</td><td>{n(sum(row.loot))}</td>
          <td>{n(barbarianFleet({ loot: sum(row.loot), troopWeight: 0, capacity, available: null }).lootShips)}</td>
        </tr>)}</tbody>
      </table></div>
      <footer className="barbarian-source-links">
        <External href={barbarianSources.reconstruction}>Reconstrucción</External>
        <External href={barbarianSources.lootCrosscheck}>Tabla de botín</External>
        <External href={barbarianSources.level50Crosscheck}>Contraste del nivel 50</External>
        <External href={barbarianSources.merchantCapacity}>Capacidad de mercantes</External>
        <External href={barbarianSources.troopWeights}>Peso por unidad</External>
        <External href={barbarianSources.troopCargo}>Transporte de tropas</External>
      </footer>
    </details>
  </div>;
}
