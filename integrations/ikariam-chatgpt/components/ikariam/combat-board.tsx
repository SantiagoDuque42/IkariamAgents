'use client';

import { Anchor, Flag, Shield, Swords } from 'lucide-react';
import { useState } from 'react';
import { CombatUnitIcon } from './combat-unit-icon';
import './combat-board.css';

type Role = 'front' | 'flank' | 'ranged' | 'artillery' | 'air' | 'antiAir';
type Counts = Readonly<Record<string, number>>;
type Field = { label: string; lanes: Readonly<Record<string, { slots: number; capacity: number }>> };
type UnitIndex = ReadonlyMap<string, { name: string; role: string }>;
type BattleSlot = {
  role: string;
  position: number;
  unitId: string;
  deployed: number;
  remaining: number;
  losses: number;
};
type BoardSide = {
  formations?: Partial<Record<string, Counts>>;
};
type Mode = 'land' | 'naval';

export type BoardRound = {
  number: number;
  openField?: boolean;
  wallRemaining?: number;
  slots?: readonly [readonly BattleSlot[], readonly BattleSlot[]];
  sides: readonly [BoardSide, BoardSide];
};

type Props = {
  mode: Mode;
  field: Field;
  initial?: readonly [Counts, Counts];
  round?: BoardRound;
  preview?: BoardRound;
  garrison?: number;
  unitIndex: UnitIndex;
};

type SelectedSlot = { round?: BoardRound; side: number; id: string; slot: BattleSlot };

const LABELS: Record<Role, string> = {
  front: 'Primera línea',
  flank: 'Flanco',
  ranged: 'Larga distancia',
  artillery: 'Artillería',
  air: 'Bombardeo',
  antiAir: 'Defensa aérea',
};
const SIDE_LABELS = ['Atacante', 'Defensor'] as const;
const number = new Intl.NumberFormat('es-ES');

function positions(count: number, role: Role) {
  const all = Array.from({ length: count }, (_, i) => i);
  if (role === 'air') return all;
  if (role === 'antiAir') return all.reverse();
  const parity = role === 'artillery' ? 0 : 1;
  // Positions alternate outwards from the center, starting on the right for artillery.
  const left = all.filter((value) => value > 0 && value % 2 === parity).reverse();
  const right = all.filter((value) => value > 0 && value % 2 !== parity);
  return count ? [...left, 0, ...right] : [];
}

function nameOf(id: string, units: UnitIndex) {
  return id === 'muralla' ? 'Muralla' : units.get(id)?.name ?? id;
}

function TroopList({ counts, units }: { counts?: Counts; units: UnitIndex }) {
  const entries = Object.entries(counts ?? {}).filter(([, quantity]) => quantity > 0);
  if (entries.length === 0) return null;
  return <ul className="combat-formation__troop-list">
    {entries.map(([id, count]) => <li key={id}>
      <CombatUnitIcon unitId={id} />
      <span><strong>{number.format(count)}</strong> {nameOf(id, units)}</span>
    </li>)}
  </ul>;
}

export function CombatBoard({ mode, field, initial, round, preview, garrison, unitIndex }: Props) {
  const [selection, setSelection] = useState<SelectedSlot | null>(null);
  const snapshot = round ?? preview;
  const selected = selection?.round === snapshot ? selection : null;
  const naval = mode === 'naval';
  const showWalls = round?.slots?.[1].some((slot) => slot.role === 'wall');
  const icon = naval ? <Anchor size={14} aria-hidden="true" /> : <Swords size={14} aria-hidden="true" />;

  function renderSide(side: 0 | 1) {
    const slots = snapshot?.slots?.[side] ?? [];
    const formations = snapshot?.sides[side].formations;
    const reserve = formations?.reserve;
    const support = { ...formations?.healer, ...formations?.morale };
    const shownArmy = snapshot?.slots ? reserve : initial?.[side];
    const hasArmy = Object.keys(shownArmy ?? {}).length > 0;
    const sideLabel = SIDE_LABELS[side];
    const orientation = side === 0 ? 'attack' : 'defense';
    const flankPositions = positions(field.lanes.flank.slots, 'flank');

    function formationLine(role: Role, indexes = positions(field.lanes[role].slots, role), suffix = '') {
      if (!indexes.length) return <div className="combat-formation__line-placeholder" aria-hidden="true" />;
      const label = role === 'front' && slots.some((slot) => slot.role === 'wall')
        ? 'Primera línea y muralla' : LABELS[role] + suffix;
      return <div className="combat-formation__line" role="group" aria-label={sideLabel + ' · ' + label}
        data-line={role}>
        <span className="combat-formation__line-label">{label}</span>
        <div className="combat-formation__slots">
          {indexes.map((position, index) => {
            const slot = slots.find((entry) => entry.position === position
              && (entry.role === role || (role === 'front' && entry.role === 'wall')));
            if (!slot) return <span key={position} className="combat-formation__empty-slot" aria-hidden="true" />;
            const name = nameOf(slot.unitId, unitIndex);
            const count = round ? slot.remaining : slot.deployed;
            const id = role + '-' + position;
            const detail = round
              ? number.format(count) + ' restantes, ' + number.format(slot.losses) + ' bajas'
              : number.format(count) + ' al inicio';
            const description = sideLabel + ' · ' + label + ', casilla ' + (index + 1)
              + ' · ' + name + ' · ' + detail;
            const gone = round && slot.remaining === 0;
            return <button key={position} type="button"
              className={'combat-formation__slot' + (gone ? ' combat-formation__slot--gone' : '')}
              data-position={position}
              aria-label={description} aria-pressed={selected?.side === side && selected.id === id}
              title={description} aria-controls="combat-formation-detail"
              onClick={() => setSelection(selected?.side === side && selected.id === id ? null : { round: snapshot, side, id, slot })}>
              <CombatUnitIcon unitId={slot.unitId} />
              <span className="combat-formation__unit-name">{name}</span>
              <span className="combat-formation__counts">
                <strong>{number.format(count)}</strong>
                {round && slot.losses > 0 && <span className="combat-formation__loss">−{number.format(slot.losses)}</span>}
              </span>
            </button>;
          })}
        </div>
      </div>;
    }

    const rear = <div className="combat-formation__band combat-formation__band--rear">
      {formationLine('air')}
      {formationLine('artillery')}
      {formationLine('antiAir')}
    </div>;
    const middle = <div className="combat-formation__band combat-formation__band--middle">
      {formationLine('ranged')}
    </div>;
    const front = <div className="combat-formation__band combat-formation__band--front">
      {formationLine('flank', flankPositions.filter((position) => position % 2 === 1), ' izquierdo')}
      {formationLine('front')}
      {formationLine('flank', flankPositions.filter((position) => position % 2 === 0), ' derecho')}
    </div>;

    return <div className={`combat-formation__side combat-formation__side--${orientation}`}>
      <aside className="combat-formation__camp" aria-label={sideLabel}>
        <h4>{side === 0 ? <Swords size={17} aria-hidden="true" /> : <Shield size={17} aria-hidden="true" />}{sideLabel}</h4>
        <div className="combat-formation__camp-groups">
          <div>
            <h5>{snapshot?.slots ? 'Reservas al inicio' : 'Fuerza inicial'}</h5>
            {hasArmy ? <TroopList counts={shownArmy} units={unitIndex} /> : <span className="combat-formation__no-units">—</span>}
          </div>
          {Object.keys(support).length > 0 && <div>
            <h5>Apoyo</h5>
            <TroopList counts={support} units={unitIndex} />
          </div>}
        </div>
      </aside>
      <div className="combat-formation__field">
        {side === 0 ? <>{rear}{middle}{front}</> : <>{front}{middle}{rear}</>}
      </div>
    </div>;
  }

  return <section className={`combat-formation combat-formation--${mode}`} aria-labelledby="combat-formation-title">
    <header className="combat-formation__header">
      <div>
        <h3 id="combat-formation-title">Campo de batalla</h3>
        <p>{round ? 'Fin de la ronda ' + round.number : 'Despliegue inicial'}</p>
      </div>
      <span className="combat-formation__terrain">{icon}
        {snapshot?.openField ? (naval ? 'Mar abierto' : 'Campo abierto') : 'Campo ' + field.label.toLocaleLowerCase('es')}
      </span>
    </header>
    <div className="combat-formation__viewport" role="region" aria-label="Formaciones de ambos bandos" tabIndex={0}>
      <div className="combat-formation__surface">
        {renderSide(0)}
        <div className="combat-formation__contact"><span><Flag size={12} aria-hidden="true" /> Línea de contacto</span></div>
        {renderSide(1)}
      </div>
    </div>
    <footer className="combat-formation__footer">
      <p>{showWalls && round?.wallRemaining !== undefined && <>Tramos de muralla en pie <strong>{number.format(round.wallRemaining)}</strong><span aria-hidden="true"> · </span></>}
        {round ? <>Las cifras muestran supervivientes y <span className="combat-formation__loss-key">−bajas</span> por casilla.</>
          : garrison !== undefined && <>Límite de guarnición <strong>{number.format(garrison)}</strong></>}
      </p>
      <div id="combat-formation-detail" aria-live="polite">
        {selected && <p>
          <strong>{nameOf(selected.slot.unitId, unitIndex)}</strong>
          <span aria-hidden="true"> · </span>{SIDE_LABELS[selected.side]}<span aria-hidden="true"> · </span>
          {number.format(selected.slot.deployed)} al inicio
          {round && <><span aria-hidden="true"> · </span>{number.format(selected.slot.remaining)} al cierre
            <span aria-hidden="true"> · </span>{number.format(selected.slot.losses)} bajas</>}
        </p>}
      </div>
    </footer>
  </section>;
}
