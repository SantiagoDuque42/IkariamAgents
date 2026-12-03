'use client';

import { BellRing, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CircleHelp, Play, Plus, RotateCcw, Ship, Swords, Tent, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { battlefield, garrisonLimit, simulateCombat, type BattleResult, type Reinforcement } from '../../lib/icariam/combat.mjs';
import type { City, LedgerRecord } from '../../lib/icariam/dashboard-types';
import { AttackAdvisor } from './attack-advisor';
import { BarbarianExpedition } from './barbarian-expedition';
import { ArmyEditor, counts, emptyCombatArmy, format, isBarbarian, roleOf, ROLE_LABEL, SIDES, total,
  type CountMap, type EditableSide, type Role, type SideIndex, type Workshop } from './combat-army-editor';
import { CombatBoard } from './combat-board';
import { bounded, NumberField } from './combat-number-field';
import { CombatUnitIcon } from './combat-unit-icon';
import './combat.css';

export type CombatMode = 'land' | 'naval';
type Weapon = {
  name?: string;
  damage?: number | null;
  accuracy?: number | null;
  ammo?: number | null;
};

export type BattleUnit = {
  id: string;
  name: string;
  role: string;
  damage: number | null;
  armor: number | null;
  hp: number | null;
  accuracy: number | null;
  ammo: number | null;
  size: number | null;
  source?: string | string[];
  sourceCrosscheck?: string;
  sourceSupport?: string;
  sourceHealingUpdate?: string;
  faction?: string;
  estimate?: boolean;
  estimated?: boolean;
  supportEstimate?: boolean;
  note?: string;
  weapons?: Weapon[] | Record<string, Weapon>;
};
export type CombatCatalog = Record<CombatMode, BattleUnit[]>;
type WallStats = { hp?: number; armor?: number; damage?: number };
type ExampleSide = Workshop & { army: CountMap; forge?: number; upgrades?: Record<string, Workshop> };
export type CombatExample = {
  id: string;
  title: string;
  mode: CombatMode;
  description: string;
  source?: string;
  observed?: string;
  fieldLevel?: number;
  wallLevel?: number;
  wallStats?: WallStats;
  maxRounds?: number;
  seed?: number;
  sides: [ExampleSide, ExampleSide];
};

type RoundSide = BattleResult['sides'][number];
type ReinforcementRow = Pick<Reinforcement, 'round' | 'side'> & { key: string; unitId: string; count: number };
type Arena = {
  fieldLevel: number;
  wallLevel: number;
  wallStats: WallStats;
  maxRounds: number;
  seed: number;
  sides: [EditableSide, EditableSide];
  reinforcements: ReinforcementRow[];
  result: BattleResult | null;
  round: number;
  example: CombatExample | null;
  error: string;
};

const isExternal = (url: string) => /^https?:\/\//i.test(url);
const accuracy = (value: number | null | undefined) => value == null ? '—' : format(value <= 1 ? value * 100 : value) + ' %';

function initialArena(mode: CombatMode): Arena {
  return {
    fieldLevel: mode === 'land' ? 17 : 22,
    wallLevel: 0,
    wallStats: {},
    maxRounds: 30,
    seed: 1,
    sides: [emptyCombatArmy(), emptyCombatArmy()],
    reinforcements: [],
    result: null,
    round: 0,
    example: null,
    error: '',
  };
}

function syntheticExample(mode: CombatMode, units: BattleUnit[]): CombatExample {
  const combatants = units.filter((unit) => !isBarbarian(unit));
  function army(strength: number, supports: number): CountMap {
    const entries: [Role, number][] = [
      ['front', strength], ['ranged', Math.floor(strength / 2)], ['flank', Math.floor(strength / 3)],
      ['artillery', Math.floor(strength / 12)], ['morale', supports],
    ];
    return Object.fromEntries(entries.flatMap(([role, quantity]) => {
      const unit = combatants.find((candidate) => candidate.role === role);
      return unit && quantity ? [[unit.id, quantity]] : [];
    }));
  }
  return {
    id: 'demo-' + mode,
    mode,
    title: mode === 'land' ? 'Asedio de ejemplo' : 'Encuentro naval de ejemplo',
    description: 'Composición hipotética para explorar el campo y el desglose de las rondas.',
    fieldLevel: mode === 'land' ? 17 : 22,
    wallLevel: mode === 'land' ? 8 : 0,
    sides: mode === 'land' ? [{ army: army(144, 16) }, { army: army(110, 10) }]
      : [{ army: army(54, 8) }, { army: army(44, 6) }],
  };
}

function ReinforcementEditor({ rows, units, update }: {
  rows: ReinforcementRow[]; units: BattleUnit[]; update: (rows: ReinforcementRow[]) => void;
}) {
  const options = units.filter((unit) => unit.id !== 'muralla');
  return <details className="combat-run-settings combat-reinforcements">
    <summary>Refuerzos por ronda{rows.length > 0 && ' (' + rows.length + ')'}</summary>
    <p className="quiet">Entran al inicio de la ronda elegida y comparten las mejoras y la moral del bando.</p>
    {rows.map((row, index) => {
      const prefix = 'combat-reinforcement-' + row.key;
      function change(patch: Partial<ReinforcementRow>) {
        update(rows.map((current) => current.key === row.key ? { ...current, ...patch } : current));
      }
      return <fieldset className="combat-unit-workshop" key={row.key}>
        <legend>Refuerzo {index + 1}</legend>
        <div className="combat-upgrade-grid">
          <NumberField id={prefix + '-round'} label="Ronda" value={row.round} min={2} max={70}
            onChange={(round) => change({ round })} />
          <label className="field"><span>Bando</span><select value={row.side}
            onChange={(event) => change({ side: event.target.value === 'defense' ? 'defense' : 'attack' })}>
            <option value="attack">Atacante</option><option value="defense">Defensor</option>
          </select></label>
          <label className="field"><span>Unidad</span>
            <span className="combat-unit-picker">
              <CombatUnitIcon unitId={row.unitId} />
              <select value={row.unitId} onChange={(event) => change({ unitId: event.target.value })}>
                <option value="">Seleccionar unidad</option>
                {options.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
              </select>
            </span>
          </label>
          <NumberField id={prefix + '-count'} label="Cantidad" value={row.count} min={1} max={100000}
            onChange={(count) => change({ count })} />
          <button type="button" className="button secondary icon-button"
            aria-label={'Quitar refuerzo ' + (index + 1)} onClick={() => update(rows.filter((entry) => entry.key !== row.key))}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </fieldset>;
    })}
    <button type="button" className="button secondary" disabled={rows.length >= 30}
      onClick={() => update([...rows, { key: crypto.randomUUID(), round: 2, side: 'attack', unitId: '', count: 1 }])}>
      <Plus size={17} aria-hidden="true" />Añadir refuerzo
    </button>
  </details>;
}

function Forces({ side, units, unitIndex, lossesLabel }: {
  side: SideIndex; units: RoundSide; unitIndex: Map<string, BattleUnit>; lossesLabel: string;
}) {
  const rows = [...new Set([...Object.keys(units.losses), ...Object.keys(units.remaining), ...Object.keys(units.ammo ?? {})])]
    .filter((id) => units.losses[id] > 0 || units.remaining[id] > 0);
  const morale = units.morale;
  const hasAmmo = rows.some((id) => Number.isFinite(units.ammo?.[id]));
  return <article className={'combat-force-summary combat-summary-' + side}>
    <header><h4>{SIDES[side]}</h4><span>{format(morale)} % de moral</span></header>
    <meter value={morale} min={0} max={100} aria-label={'Moral del bando ' + SIDES[side].toLocaleLowerCase('es')} />
    {rows.length > 0 ? <div className="combat-table-wrap"><table className="combat-stat-table">
      <thead><tr><th scope="col">Unidad</th><th scope="col">{lossesLabel}</th><th scope="col">Restan</th>
        {hasAmmo && <th scope="col" title="Munición restante estimada del grupo, incluida la reserva">Munición</th>}</tr></thead>
      <tbody>{rows.map((id) => <tr key={id}>
        <th scope="row"><span className="combat-unit-label">
          <CombatUnitIcon unitId={id} />{unitIndex.get(id)?.name ?? id}
        </span></th>
        <td>{format(units.losses[id] ?? 0)}</td><td>{format(units.remaining[id] ?? 0)}</td>{hasAmmo && <td>{format(units.ammo?.[id])}</td>}
      </tr>)}</tbody>
    </table></div> : <p className="quiet">Sin unidades activas en el cálculo.</p>}
  </article>;
}

function BattleResults({ result, roundIndex, selectRound, units }: {
  result: BattleResult; roundIndex: number; selectRound: (round: number) => void; units: Map<string, BattleUnit>;
}) {
  const { rounds } = result;
  const current = rounds[roundIndex];
  const previous = rounds[roundIndex - 1];
  const winner = result.winner === 'attack' ? 'Victoria atacante' : result.winner === 'defense' ? 'Victoria defensora' : 'Sin vencedor en la simulación';
  const last = rounds.length - 1;
  const events = current ? (current.reinforcements ?? []).flatMap((army, i) =>
    Object.keys(army).length ? [SIDES[i] + ' recibe ' + Object.entries(army).map(([id, count]) =>
      format(count) + ' × ' + (units.get(id)?.name ?? id)).join(', ')] : []) : [];
  const breaches = current?.slots?.[1].filter((slot) => slot.role === 'wall')
    .reduce((count, slot) => count + slot.losses, 0) ?? 0;
  if (breaches > 0) events.push(breaches === 1 ? 'Cae 1 tramo de muralla' : 'Caen ' + format(breaches) + ' tramos de muralla');
  if (current && previous && current.openField !== previous.openField) {
    events.push(result.mode === 'land'
      ? (current.openField ? 'El combate pasa a campo abierto' : 'El combate vuelve a la ciudad')
      : (current.openField ? 'El combate pasa a mar abierto' : 'El combate vuelve al puerto'));
  }
  return <section className="panel combat-results" aria-labelledby="combat-result-title">
    <div className="card-head"><div>
      <p className="overline">Resultado estimado</p><h3 id="combat-result-title">{winner}</h3>
      <p>{result.reason}</p>
    </div><span className="chip">{format(rounds.length)} {rounds.length === 1 ? 'ronda' : 'rondas'}</span></div>
    <dl className="combat-result-totals">{result.sides.map((side, i) => <div key={SIDES[i]}>
      <dt>{SIDES[i]}</dt><dd>{format(total(side.losses))} bajas totales <span>· {format(total(side.remaining))} supervivientes</span></dd>
    </div>)}</dl>
    {current && <>
      <nav className="combat-round-control" aria-label="Navegación por rondas">
        <button type="button" className="button secondary icon-button" aria-label="Primera ronda" onClick={() => selectRound(0)} disabled={roundIndex === 0}>
          <ChevronFirst size={20} aria-hidden="true" />
        </button>
        <button type="button" className="button secondary icon-button" aria-label="Ronda anterior" onClick={() => selectRound(roundIndex - 1)} disabled={roundIndex === 0}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <select aria-label="Seleccionar ronda" value={roundIndex} onChange={(event) => selectRound(Number(event.target.value))}>
          {rounds.map((round, index) => <option key={round.number} value={index}>Ronda {round.number} de {rounds.length}</option>)}
        </select>
        <button type="button" className="button secondary icon-button" aria-label="Ronda siguiente" onClick={() => selectRound(roundIndex + 1)} disabled={roundIndex === last}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
        <button type="button" className="button secondary icon-button" aria-label="Última ronda" onClick={() => selectRound(last)} disabled={roundIndex === last}>
          <ChevronLast size={20} aria-hidden="true" />
        </button>
      </nav>
      <p className="sr-only" role="status">Ronda {current.number} de {rounds.length}</p>
      <CombatBoard mode={result.mode} field={current.openField ? battlefield(result.mode, 100) : result.field}
        round={current} unitIndex={units} />
      {events.length > 0 && <ul className="combat-round-events" aria-label="Eventos de la ronda">
        {events.map((event) => <li key={event}>{event}</li>)}
      </ul>}
      <h4 className="combat-round-detail">Parte de la ronda {current.number}</h4>
      <div className="combat-result-grid">{current.sides.map((side, i) => <Forces key={SIDES[i]} side={i as SideIndex}
        units={side} unitIndex={units} lossesLabel="Bajas en ronda" />)}</div>
    </>}
    <details className="combat-run-settings combat-final-report" open={current ? undefined : true}>
      <summary>Resumen final por unidad</summary>
      <div className="combat-result-grid">{result.sides.map((side, i) => <Forces key={SIDES[i]} side={i as SideIndex}
        units={side} unitIndex={units} lossesLabel="Bajas totales" />)}</div>
    </details>
    {result.warnings.length > 0 && <ul className="combat-warning">{result.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
  </section>;
}

function UnitCatalog({ units, mode }: { units: BattleUnit[]; mode: CombatMode }) {
  const [query, setQuery] = useState('');
  const normalize = (value: string) => value.toLocaleLowerCase('es').normalize('NFD').replace(/\p{Diacritic}/gu, '');
  const term = normalize(query.trim());
  const visible = units.filter((unit) => normalize(unit.name + ' ' + ROLE_LABEL[roleOf(unit.role)]).includes(term));
  return <details className="panel combat-catalog">
    <summary><CircleHelp size={19} aria-hidden="true" /><strong>Estadísticas y supuestos</strong></summary>
    <div className="combat-catalog-body">
      <p>Las estadísticas base se complementan con las mejoras que introduzcas. La asignación exacta del daño, la puntería y la pérdida de moral del servidor se aproximan. Compara los resultados con tus informes del juego.</p>
      <label className="field"><span>Buscar {mode === 'land' ? 'unidad' : 'barco'}</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Por nombre o línea" /></label>
      <div className="combat-table-wrap"><table className="combat-stat-table combat-catalog-table">
        <caption className="sr-only">Estadísticas base del catálogo {mode === 'land' ? 'terrestre' : 'naval'}</caption>
        <thead><tr><th scope="col">Unidad</th><th scope="col">Línea</th><th scope="col">Vida</th><th scope="col">Daño</th><th scope="col">Armadura</th>
          <th scope="col">Puntería</th><th scope="col">Munición</th><th scope="col">Tamaño</th><th scope="col">Fuente</th></tr></thead>
        <tbody>{visible.map((unit) => {
          const sources = [...new Set([
            ...(typeof unit.source === 'string' ? [unit.source] : unit.source ?? []),
            unit.sourceCrosscheck, unit.sourceSupport, unit.sourceHealingUpdate,
          ].filter((source): source is string => !!source && isExternal(source)))];
          const alternatives = Object.values(unit.weapons ?? {}).slice(1);
          const estimate = unit.estimate || unit.estimated || unit.supportEstimate;
          return <tr key={unit.id}><th scope="row"><span className="combat-unit-label">
            <CombatUnitIcon unitId={unit.id} />{unit.name}
          </span>
            {estimate && <small>{unit.note ?? 'Parámetros de apoyo estimados.'}</small>}
            {alternatives.length > 0 && <details className="combat-weapons"><summary>Armas alternativas</summary>
              {alternatives.map((weapon, i) => <small key={i}>{weapon.name ? weapon.name + ' · ' : ''}{format(weapon.damage)} de daño
                {' · ' + accuracy(weapon.accuracy)} de puntería{' · ' + (weapon.ammo == null ? 'munición ilimitada' : format(weapon.ammo) + ' disparos')}</small>)}
            </details>}
          </th><td>{ROLE_LABEL[roleOf(unit.role)]}</td><td>{format(unit.hp)}</td>
            <td>{format(unit.damage)}</td><td>{format(unit.armor)}</td><td>{accuracy(unit.accuracy)}</td>
            <td>{unit.ammo == null ? (unit.damage != null && unit.damage > 0 ? 'Sin límite' : '—') : format(unit.ammo)}</td><td>{format(unit.size)}</td>
            <td>{sources.length ? sources.map((source, i) => <a className="text-link" href={source} key={source}
              target="_blank" rel="noopener noreferrer" aria-label={'Fuente ' + (i + 1) + ' sobre ' + unit.name}>{i ? 'Más' : 'Ver'}</a>) : '—'}</td></tr>;
        })}</tbody>
      </table></div>
      {!visible.length && <p className="quiet">Ninguna unidad coincide con la búsqueda.</p>}
    </div>
  </details>;
}

function loadExample(example: CombatExample, units: Map<string, BattleUnit>): Arena {
  const start = initialArena(example.mode);
  const unknown = [...new Set(example.sides.flatMap((side) => Object.keys(side.army).filter((id) => !units.has(id))))];
  function edit(side: ExampleSide): EditableSide {
    return {
      army: Object.fromEntries(Object.entries(side.army).filter(([id, value]) => units.has(id) && value > 0)
        .map(([id, value]) => [id, String(bounded(value, 0, 100000))])),
      weapon: bounded(side.weapon ?? 0, 0, 600),
      defense: bounded(side.defense ?? 0, 0, 600),
      forge: bounded(side.forge ?? 0, 0, 5),
      upgrades: side.upgrades ?? {},
    };
  }
  return {
    ...start,
    fieldLevel: bounded(example.fieldLevel ?? start.fieldLevel, example.mode === 'land' ? 1 : 0, 100),
    wallLevel: bounded(example.wallLevel ?? start.wallLevel, 0, 100),
    wallStats: example.wallStats ?? {},
    maxRounds: bounded(example.maxRounds ?? start.maxRounds, 1, 70),
    seed: bounded(example.seed ?? start.seed, 0, 4294967295),
    example,
    sides: [edit(example.sides[0]), edit(example.sides[1])],
    error: unknown.length ? 'Comprueba el catálogo de este escenario. ' + unknown.join(', ') + '.' : '',
  };
}

export function Combat({ units, examples = [], cities = [], merchantCapacity }: {
  units: CombatCatalog; examples?: CombatExample[]; cities?: LedgerRecord<City>[]; merchantCapacity?: number;
}) {
  const [view, setView] = useState<CombatMode | 'barbarians' | 'alerts'>('land');
  const [alertsOpened, setAlertsOpened] = useState(false);
  const [arenas, setArenas] = useState(() => ({ land: initialArena('land'), naval: initialArena('naval') }));
  const [farmArmy, setFarmArmy] = useState(() => initialArena('land').sides[0]);
  const isFarm = view === 'barbarians';
  const isAlert = view === 'alerts';
  const mode: CombatMode = view === 'naval' ? 'naval' : 'land';
  const arena = arenas[mode];
  const currentUnits = units[mode];
  const unitIndex = useMemo(() => new Map(currentUnits.map((unit) => [unit.id, unit])), [currentUnits]);
  const options = [...examples.filter((example) => example.mode === mode), syntheticExample(mode, currentUnits)];
  const initial: [CountMap, CountMap] = [counts(arena.sides[0]), counts(arena.sides[1])];
  const canRun = total(initial[0]) > 0 && (total(initial[1]) > 0 || (mode === 'land' && arena.wallLevel > 0));
  const scenario = {
    mode,
    units: currentUnits,
    sides: arena.sides.map((side, i) => ({ ...side, army: initial[i] })),
    fieldLevel: arena.fieldLevel,
    wallLevel: mode === 'land' ? arena.wallLevel : 0,
    wallStats: mode === 'land' ? arena.wallStats : undefined,
    seed: arena.seed,
    includeSlots: true,
  };
  const preview = !isFarm && !isAlert && canRun && !arena.result ? simulateCombat({ ...scenario, maxRounds: 1 }).rounds[0] : undefined;

  function replace(patch: Partial<Arena>) {
    setArenas((old) => ({ ...old, [mode]: { ...old[mode], ...patch } }));
  }
  function edit(patch: Partial<Arena>) {
    replace({ ...patch, result: null, round: 0, error: '' });
  }
  function changeSide(i: SideIndex, side: EditableSide) {
    const sides: [EditableSide, EditableSide] = [...arena.sides];
    sides[i] = side;
    edit({ sides });
  }
  function run() {
    if (!canRun) return;
    if (arena.reinforcements.some((row) => !row.unitId || row.round > arena.maxRounds)) {
      replace({ result: null, error: 'Elige una unidad para cada refuerzo y una ronda dentro de la duración máxima.' });
      return;
    }
    try {
      const result = simulateCombat({
        ...scenario,
        maxRounds: arena.maxRounds,
        reinforcements: arena.reinforcements.map(({ round, side, unitId, count }) => ({ round, side, army: { [unitId]: count } })),
      });
      replace({ result, round: 0, error: '' });
      requestAnimationFrame(() => document.getElementById('combat-result-title')?.scrollIntoView({ block: 'start' }));
    } catch (error) {
      replace({ result: null, round: 0, error: error instanceof Error ? error.message : 'Ha fallado el cálculo de este escenario.' });
    }
  }

  return <div className="combat-workbench">
    <section className="hero-dash combat-hero">
      <div><h1>{isAlert ? 'Alertas de ataque' : isFarm ? 'Farmeo bárbaro' : 'Simulador de combate'}</h1><p className="hero-intro">
        {isAlert ? 'Evalúa la fuerza enemiga, los refuerzos y los recursos expuestos.'
          : isFarm ? 'Prepara la expedición, calcula la carga y prueba tu ejército.'
          : 'Configura los dos bandos y compara el despliegue, la moral y las bajas por ronda.'}
      </p></div>
      <div className="combat-mode" role="group" aria-label="Vista de Combate">
        <button type="button" aria-pressed={view === 'land'} onClick={() => setView('land')}><Swords size={18} aria-hidden="true" />Terrestre</button>
        <button type="button" aria-pressed={view === 'naval'} onClick={() => setView('naval')}><Ship size={18} aria-hidden="true" />Naval</button>
        <button type="button" aria-pressed={isFarm} onClick={() => setView('barbarians')}><Tent size={18} aria-hidden="true" />Bárbaros</button>
        <button type="button" aria-pressed={isAlert} onClick={() => { setAlertsOpened(true); setView('alerts'); }}>
          <BellRing size={18} aria-hidden="true" />Alertas
        </button>
      </div>
    </section>

    {alertsOpened && <div hidden={!isAlert}><AttackAdvisor units={units} cities={cities} merchantCapacity={merchantCapacity}
      renderReport={(result, round, selectRound) => isAlert && <BattleResults result={result} roundIndex={round} selectRound={selectRound}
        units={new Map(units[result.mode].map((unit) => [unit.id, unit]))} />} /></div>}
    {!isAlert && (isFarm ? <BarbarianExpedition units={currentUnits}
      attacker={{ ...farmArmy, army: counts(farmArmy) }}
      applyArmy={(army) => setFarmArmy((side) => ({ ...side, army: Object.fromEntries(
        Object.entries(army).map(([id, quantity]) => [id, String(quantity)])) }))}
      armyEditor={<ArmyEditor key="barbarian-attacker" side={0} mode="land" state={farmArmy}
        units={currentUnits.filter((unit) => !isBarbarian(unit))} unitIndex={unitIndex} update={setFarmArmy} />}
      renderReport={(result, round, selectRound) => <BattleResults result={result} roundIndex={round}
        selectRound={selectRound} units={unitIndex} />} /> : <>
    <section className="panel combat-settings" aria-label="Parámetros del combate">
      <div className="combat-settings-main">
        <NumberField id="combat-field-level" label={mode === 'land' ? 'Intendencia' : 'Mayor nivel de puerto o astillero'}
          value={arena.fieldLevel} min={mode === 'land' ? 1 : 0} max={100} onChange={(fieldLevel) => edit({ fieldLevel })} />
        {mode === 'land' && <NumberField id="combat-wall-level" label="Muralla del defensor" value={arena.wallLevel}
          min={0} max={100} onChange={(wallLevel) => edit({ wallLevel })} />}
        <label className="field"><span>Cargar un escenario</span>
          <select value={arena.example?.id ?? ''} onChange={(event) => {
            const choice = options.find((option) => option.id === event.target.value);
            if (choice) replace(loadExample(choice, unitIndex));
          }}>
            <option value="">Seleccionar un escenario</option>
            {options.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
          </select>
        </label>
        <button type="button" className="button secondary combat-reset" onClick={() => replace(initialArena(mode))}>
          <RotateCcw size={17} aria-hidden="true" />Reiniciar
        </button>
      </div>
      {arena.example && <p className="quiet combat-example-description">{arena.example.description}
        {arena.example.observed && <> {arena.example.observed}</>}
        {arena.example.source && isExternal(arena.example.source) && <> <a className="text-link"
          href={arena.example.source} target="_blank" rel="noopener noreferrer">Consultar el informe</a></>}
      </p>}
      <details className="combat-run-settings">
        <summary>Ajustes de simulación</summary>
        <div className="combat-upgrade-grid">
          <NumberField id="combat-max-rounds" label="Máximo de rondas" value={arena.maxRounds} min={1} max={70}
            onChange={(maxRounds) => edit({ maxRounds })} />
          <NumberField id="combat-seed" label="Semilla de la simulación" value={arena.seed} min={0} max={4294967295}
            onChange={(seed) => edit({ seed })} />
        </div>
        <p className="quiet">Mantén la semilla para repetir el resultado. Cámbiala para comparar otra distribución del daño.</p>
        {mode === 'land' && arena.wallLevel > 0 && <fieldset className="combat-unit-workshop">
          <legend>Estadísticas por sección de muralla</legend>
          <div className="combat-upgrade-grid">
            {([['hp', 'Puntos de vida', 1], ['armor', 'Armadura', 0], ['damage', 'Daño', 0]] as const).map(([stat, label, min]) =>
              <NumberField key={stat} id={'combat-wall-' + stat} label={label} min={min} max={10000000}
                optional value={arena.wallStats[stat]} placeholder="Estimación"
                onChange={(value) => edit({ wallStats: { ...arena.wallStats, [stat]: value } })} />)}
          </div>
        </fieldset>}
      </details>
      <ReinforcementEditor rows={arena.reinforcements} units={currentUnits}
        update={(reinforcements) => edit({ reinforcements })} />
    </section>

    <div className="combat-layout">
      <ArmyEditor key={mode + '-0'} side={0} mode={mode} state={arena.sides[0]} units={currentUnits} unitIndex={unitIndex} update={(value) => changeSide(0, value)} />
      <ArmyEditor key={mode + '-1'} side={1} mode={mode} state={arena.sides[1]} units={currentUnits} unitIndex={unitIndex} update={(value) => changeSide(1, value)} />
    </div>
    <div className="combat-run">
      <button type="button" className="button primary" onClick={run} disabled={!canRun}><Play size={18} aria-hidden="true" />Simular combate</button>
      {!canRun && <p className="quiet">{mode === 'land' ? 'Añade tropas a ambos bandos o al atacante y a la muralla.' : 'Añade barcos a ambos bandos.'}</p>}
    </div>
    {arena.error && <p className="panel field-message" role="alert">{arena.error}</p>}
    <div aria-live="polite" className="sr-only">{arena.result && ('Simulación completada en ' + arena.result.rounds.length + ' rondas. ' + arena.result.reason)}</div>
    {arena.result && <BattleResults result={arena.result} roundIndex={arena.round} selectRound={(round) => replace({ round })} units={unitIndex} />}
    {!arena.result && <CombatBoard mode={mode} field={battlefield(mode, preview?.openField ? 100 : arena.fieldLevel)}
      initial={initial} preview={preview} garrison={garrisonLimit(mode, arena.fieldLevel, scenario.wallLevel)} unitIndex={unitIndex} />}
    <UnitCatalog key={mode} units={currentUnits} mode={mode} />
    </>)}
  </div>;
}
