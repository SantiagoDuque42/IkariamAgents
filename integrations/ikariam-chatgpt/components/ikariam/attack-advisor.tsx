'use client';

import { BellRing, Play, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ATTACK_MISSIONS, DEFENSE_SEEDS, attackHypothesis, compareDefenses, hostileAlert, identifyAttackMission, reliefSchedule,
  type DefenseComparison, type Mission, type MilitaryMission, type Movement,
} from '../../lib/icariam/attack-response.mjs';
import { MERCHANT_CAPACITY } from '../../lib/icariam/barbarian-expedition.mjs';
import type { BattleResult, CombatMode } from '../../lib/icariam/combat.mjs';
import type { City, LedgerRecord } from '../../lib/icariam/dashboard-types';
import { AttackProtection } from './attack-protection';
import type { BattleUnit, CombatCatalog } from './combat';
import { ArmyEditor, counts, emptyCombatArmy, isBarbarian, total, type EditableSide } from './combat-army-editor';
import { NumberField } from './combat-number-field';
import { cityName, n } from './ui';
import './attack-advisor.css';

type ReportRenderer = (result: BattleResult, round: number, select: (round: number) => void) => ReactNode;
type TargetCity = LedgerRecord<City>;
type Props = { units: CombatCatalog; cities: TargetCity[]; merchantCapacity?: number; renderReport: ReportRenderer };
type ClockReading = { minutes: number; at: number };
const MINUTE = 60_000;
const timings = {
  timely: 'Llega antes del ataque según la estimación',
  late: 'Llega a la vez o después del atacante',
  verifyArrival: 'ETA cumplida, confirma la llegada y actualiza la guarnición',
  pending: 'Faltan datos para contar este refuerzo',
  blocked: 'Ruta bloqueada o tropas no disponibles',
};
const localTime = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

export function AttackAdvisor({ units, cities, merchantCapacity = MERCHANT_CAPACITY, renderReport }: Props) {
  const [red, setRed] = useState(false);
  const [label, setLabel] = useState('');
  const [selectedMission, setSelectedMission] = useState<Mission | ''>('');
  const [adversary, setAdversary] = useState('');
  const [targetId, setTargetId] = useState('');
  const [manualTarget, setManualTarget] = useState('');
  const [clock, setClock] = useState<ClockReading>();
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!clock || !red) return;
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [clock, red]);

  const mission = selectedMission || identifyAttackMission(label);
  const attackAt = clock?.at ?? null;
  const phase = hostileAlert({ red, mission, now, attackAt });
  const military = phase === 'active' || phase === 'expired';
  const targetCity = cities.find((city) => city.record_id === targetId);
  const target = targetCity ? cityName(targetCity) : manualTarget;
  const mode = mission === 'blockade' ? 'naval' : 'land';

  function reset() {
    setRed(false);
    setLabel('');
    setSelectedMission('');
    setAdversary('');
    setTargetId('');
    setManualTarget('');
    setClock(undefined);
  }

  return <div className="hostile-response">
    <section className="panel hostile-section" aria-labelledby="hostile-heading">
      <div className="card-head"><div>
        <h3 id="hostile-heading">{military ? 'Protocolo de defensa, TE ESTÁN ATACANDO' : 'Aviso del General'}</h3>
        <p>Abre el General cuando se vea en rojo y registra un movimiento entrante.</p>
      </div><button className="button secondary" type="button" onClick={reset}><RotateCcw size={16} aria-hidden="true" />Nuevo aviso</button></div>
      <label className="hostile-check"><input type="checkbox" checked={red} onChange={(event) => {
        setRed(event.currentTarget.checked);
        setNow(Date.now());
      }} />El General aparece en rojo en Ikariam.</label>
      <div className="hostile-fields">
        <label className="field"><span>Texto de la misión</span><input value={label} maxLength={160} placeholder="Pega la misión que muestra el General"
          onChange={(event) => { setLabel(event.currentTarget.value); setSelectedMission(''); }} /></label>
        <label className="field"><span>Tipo de misión</span><select value={mission === 'unknown' ? '' : mission}
          onChange={(event) => setSelectedMission((event.currentTarget.value || 'unknown') as Mission)}>
          <option value="">Por identificar</option>
          {Object.entries(ATTACK_MISSIONS).map(([kind, details]) => <option key={kind} value={kind}>{details.label}</option>)}
        </select></label>
      </div>
      {phase === 'identify' && <p className="hostile-note" role="status">Identifica si el movimiento es un saqueo, una ocupación, un bloqueo o una rapiña.</p>}
      {phase === 'ignored' && <p className="hostile-note" role="status">Rapiña de puntos identificada y omitida.</p>}
      {military && <>
        <div className="hostile-fields">
          <label className="field"><span>Atacante</span><input value={adversary} maxLength={100} onChange={(event) => setAdversary(event.currentTarget.value)} /></label>
          <label className="field"><span>Ciudad objetivo</span><select value={targetId} onChange={(event) => setTargetId(event.currentTarget.value)}>
            <option value="">Indicar ciudad</option>
            {cities.map((city) => <option key={city.record_id} value={city.record_id}>{cityName(city)}</option>)}
          </select></label>
          {!targetCity && <label className="field"><span>Nombre del objetivo</span><input value={manualTarget} maxLength={100}
            onChange={(event) => setManualTarget(event.currentTarget.value)} /></label>}
          <NumberField id="hostile-eta" label="Minutos que faltan según el General" min={0} max={10080}
            optional value={clock?.minutes} onChange={(minutes) => {
              const observedAt = Date.now();
              setNow(observedAt);
              setClock(minutes === undefined ? undefined : { minutes, at: observedAt + minutes * MINUTE });
            }} />
        </div>
        <p className="hostile-note" data-warning={phase === 'active'} role="status">
          <BellRing size={18} aria-hidden="true" />{ATTACK_MISSIONS[mission as MilitaryMission].label}
          {target && ' · ' + target}
          {adversary && ' · ' + adversary}
          {attackAt !== null && ' · Llegada a las ' + localTime.format(attackAt)}
          {phase === 'expired' ? ' · Comprueba en el General si la llegada ya se produjo.'
            : attackAt !== null && ' · Quedan ' + n(Math.ceil((attackAt - now) / MINUTE)) + ' min'}
        </p>
      </>}
    </section>
    {military && <>
      <DefensePlan key={mode + ':' + targetId} mode={mode} units={units[mode]} city={targetCity}
        now={now} attackAt={attackAt} renderReport={renderReport} />
      {mission === 'pillage' && <AttackProtection key={targetId} now={now} attackAt={attackAt}
        target={target} city={targetCity} cities={cities} merchantCapacity={merchantCapacity} />}
    </>}
  </div>;
}

function DefensePlan({ units, mode, city, now, attackAt, renderReport }: {
  units: BattleUnit[]; mode: CombatMode; city?: TargetCity; now: number; attackAt: number | null; renderReport: ReportRenderer;
}) {
  const [enemy, setEnemy] = useState(emptyCombatArmy);
  const [local, setLocal] = useState(emptyCombatArmy);
  const [enemyTotal, setEnemyTotal] = useState<number>();
  const [evidence, setEvidence] = useState<'observed' | 'estimate'>('observed');
  const [movements, setMovements] = useState<Movement<EditableSide>[]>([]);
  const [simulateAt, setSimulateAt] = useState<{ key: string; result: DefenseComparison }>();
  const [reportRound, setReportRound] = useState(0);
  const naval = mode === 'naval';
  const cityLevels = city?.data.buildings;
  const storedPort = Math.max(cityLevels?.puerto_comercial_1 ?? 0, cityLevels?.puerto_comercial_2 ?? 0, cityLevels?.astillero_guerra ?? 0);
  const [fieldLevel, setFieldLevel] = useState<number | undefined>(() => (naval ? storedPort || undefined : cityLevels?.intendencia));
  const [wallLevel, setWallLevel] = useState<number | undefined>(() => naval ? undefined : cityLevels?.muralla);
  const playerUnits = useMemo(() => units.filter((unit) => !isBarbarian(unit)), [units]);
  const unitIndex = useMemo(() => new Map(units.map((unit) => [unit.id, unit])), [units]);
  const attacker = { ...enemy, army: counts(enemy) };
  const defender = { ...local, army: counts(local) };
  const knownTotal = total(attacker.army);
  const consistent = enemyTotal === undefined || enemyTotal === knownTotal;
  const schedule = reliefSchedule({ movements: movements.map((move) => ({ ...move, army: counts(move.army) })), attackAt, now });
  const timely = schedule.filter((move) => move.timing === 'timely');
  const key = JSON.stringify([attacker, defender, fieldLevel, wallLevel, timely.map(({ id, army }) => [id, army])]);
  const result = simulateAt?.key === key && consistent ? simulateAt.result : undefined;
  const best = result?.local.wins === DEFENSE_SEEDS.length && result.local.complete
    ? result.local : result?.reinforced ?? result?.local;
  const assumptions = evidence === 'estimate' || fieldLevel === undefined || (!naval && wallLevel === undefined);

  function changeMovement(id: string, changes: Partial<Movement<EditableSide>>) {
    setMovements((old) => old.map((move) => move.id === id ? { ...move, ...changes } : move));
  }

  return <>
    <section className="panel hostile-section" aria-labelledby="hostile-strength-title">
      <h3 id="hostile-strength-title">Fuerza atacante</h3>
      <div className="hostile-fields">
        <NumberField id="hostile-enemy-total" label={naval ? 'Barcos observados' : 'Unidades observadas'} min={1} max={100000}
          optional value={enemyTotal} onChange={setEnemyTotal} />
        <label className="field"><span>Origen de la composición</span><select value={evidence}
          onChange={(event) => setEvidence(event.currentTarget.value as typeof evidence)}>
          <option value="observed">Desglose observado</option>
          <option value="estimate">Hipótesis</option>
        </select></label>
        <NumberField id="hostile-field" label={naval ? 'Mayor nivel de puerto o astillero' : 'Intendencia del objetivo'}
          min={naval ? 0 : 1} max={100} optional value={fieldLevel} onChange={setFieldLevel} />
        {!naval && <NumberField id="hostile-wall" label="Muralla del objetivo" min={0} max={100}
          optional value={wallLevel} onChange={setWallLevel} />}
      </div>
      {enemyTotal !== undefined && !knownTotal && <div className="hostile-actions">
        <button className="button secondary" type="button" onClick={() => {
          const army = attackHypothesis({ mode, units, fieldLevel, quantity: enemyTotal });
          setEnemy({ ...emptyCombatArmy(), army: Object.fromEntries(Object.entries(army).map(([id, amount]) => [id, String(amount)])) });
          setEvidence('estimate');
        }}>Probar hipótesis de {n(enemyTotal)} {naval ? 'barcos' : 'unidades'}</button>
        <p className="quiet">Distribución de referencia según las líneas del campo.</p>
      </div>}
      {knownTotal > 0 && !consistent && <p className="hostile-note" role="status">
        El desglose suma {n(knownTotal)} y el total observado es {n(enemyTotal)}. Revisa las cifras antes de comparar.
      </p>}
      <div className="hostile-armies">
        <ArmyEditor side={0} mode={mode} state={enemy} units={units} unitIndex={unitIndex} update={setEnemy} scope="hostile"
          heading={evidence === 'estimate' ? 'Hipótesis atacante' : 'Desglose atacante'} />
        <ArmyEditor side={1} mode={mode} state={local} units={playerUnits} unitIndex={unitIndex} update={setLocal} scope="hostile"
          heading={naval ? 'Flota en el puerto' : 'Guarnición actual'} />
      </div>
    </section>

    <section className="panel hostile-section" aria-labelledby="hostile-defense-title">
      <h3 id="hostile-defense-title">Refuerzos y defensa</h3>
      <p className="quiet">Incluye tiempo de carga y viaje. Añade cada grupo de tropas una sola vez.</p>
      {schedule.map((item, index) => {
        const move = movements[index];
        const prefix = 'hostile-relief-' + move.id;
        return <details className="hostile-entry" key={move.id} open={movements.length === 1 ? true : undefined}>
          <summary>{move.origin || 'Refuerzo ' + (index + 1)} · {timings[item.timing]}</summary>
          <div className="hostile-fields">
            <label className="field"><span>Origen del refuerzo {index + 1}</span><input value={move.origin} maxLength={100}
              onChange={(event) => changeMovement(move.id, { origin: event.currentTarget.value })} /></label>
            <label className="field"><span>Disponibilidad del refuerzo {index + 1}</span><select value={move.status}
              onChange={(event) => changeMovement(move.id, { status: event.currentTarget.value as typeof move.status, observedAt: Date.now() })}>
              <option value="pending">Por comprobar</option><option value="available">Disponible para salir</option>
              <option value="inTransit">En camino</option><option value="blocked">Bloqueado o no disponible</option>
            </select></label>
            <NumberField id={prefix + '-eta'} label={(move.status === 'inTransit' ? 'Minutos que quedaban del viaje ' : 'Minutos hasta llegar ') + (index + 1)}
              min={0} max={10080} optional value={move.minutes ?? undefined}
              onChange={(minutes) => changeMovement(move.id, { minutes: minutes ?? null, observedAt: Date.now() })} />
          </div>
          <ArmyEditor side={1} mode={mode} state={move.army} units={playerUnits} unitIndex={unitIndex} scope={prefix} equipment={false}
            heading={'Fuerza del refuerzo ' + (index + 1)} update={(army) => changeMovement(move.id, { army })} />
          <button className="button secondary" type="button" onClick={() => setMovements((old) => old.filter((row) => row.id !== move.id))}>
            <X size={16} aria-hidden="true" />Quitar refuerzo {index + 1}
          </button>
        </details>;
      })}
      <div className="hostile-actions">
        <button className="button secondary" type="button" onClick={() => setMovements((old) => [...old, {
          id: crypto.randomUUID(), origin: '', status: 'pending', army: emptyCombatArmy(), minutes: null, observedAt: 0,
        }])}><Plus size={17} aria-hidden="true" />Añadir refuerzo</button>
        <button className="button primary" type="button" disabled={!knownTotal || !consistent} onClick={() => {
          setSimulateAt({ key, result: compareDefenses({ units, mode, attacker, defender, fieldLevel, wallLevel, timely }) });
          setReportRound(0);
        }}><Play size={17} aria-hidden="true" />Comparar defensa</button>
      </div>
      {result && best && <div className="hostile-plan" role="status">
        <strong>{!best.complete ? 'Hay unidades que el motor no pudo evaluar'
          : best.wins === DEFENSE_SEEDS.length ? 'Defensa favorable en la simulación'
          : best.wins > 0 ? 'La defensa tiene un resultado variable' : 'Sin defensa suficiente en este escenario'}</strong>
        <p>Guarnición actual · {result.local.wins}/{DEFENSE_SEEDS.length} victorias defensivas.
          {result.reinforced && <> Con {timely.length} refuerzo{timely.length === 1 ? '' : 's'} a tiempo · {result.reinforced.wins}/{DEFENSE_SEEDS.length}.</>}</p>
        {result.reinforced && timely.length > 0 && <p className="quiet">Grupos evaluados {timely.map((move) => move.origin).join(', ')}.</p>}
        {assumptions && <p className="quiet">Resultado sujeto a los datos estimados del atacante o de la ciudad.</p>}
      </div>}
    </section>
    {best && best.report.rounds.length > 0 && <details className="hostile-report">
      <summary>Ver parte por rondas de la defensa</summary>
      {renderReport(best.report, reportRound, setReportRound)}
    </details>}
  </>;
}
