'use client';

import { Plus, Shield, Swords, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { BattleUnit, CombatMode } from './combat';
import { bounded, NumberField } from './combat-number-field';
import { CombatUnitIcon } from './combat-unit-icon';

export type Role = 'front' | 'flank' | 'ranged' | 'artillery' | 'air' | 'antiAir' | 'healer' | 'morale' | 'wall' | 'reserve';
export type SideIndex = 0 | 1;
export type CountMap = Record<string, number>;
export type Workshop = { weapon?: number; defense?: number };
export type EditableSide = Required<Workshop> & { army: Record<string, string>; forge: number; upgrades: Record<string, Workshop> };

const ROLES: Role[] = ['front', 'flank', 'ranged', 'artillery', 'air', 'antiAir', 'healer', 'morale', 'wall', 'reserve'];
export const ROLE_LABEL: Record<Role, string> = {
  front: 'Primera línea',
  flank: 'Flancos',
  ranged: 'Larga distancia',
  artillery: 'Artillería',
  air: 'Bombardeo',
  antiAir: 'Defensa aérea',
  healer: 'Curación y apoyo',
  morale: 'Apoyo de moral',
  wall: 'Muralla',
  reserve: 'Reserva',
};
export const SIDES = ['Atacante', 'Defensor'] as const;
const n = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
export const format = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? '—' : n.format(value);
export const counts = (side: EditableSide): CountMap => Object.fromEntries(Object.entries(side.army)
  .map(([id, quantity]) => [id, bounded(Number(quantity), 0, 100000)] as const).filter(([, quantity]) => quantity > 0));
export const total = (army: CountMap) => Object.values(army).reduce((sum, count) => sum + count, 0);
export const roleOf = (value: string): Role => ROLES.includes(value as Role) ? value as Role : 'reserve';
export const isBarbarian = (unit: BattleUnit) => /barbar|bárbar/i.test(unit.faction ?? '') || /^barbarian[-_]/.test(unit.id);

export function emptyCombatArmy(): EditableSide {
  return { army: {}, weapon: 0, defense: 0, forge: 0, upgrades: {} };
}

export function ArmyEditor({ side, mode, state, units, unitIndex, update, scope = 'combat', heading, equipment = true }: {
  side: SideIndex; mode: CombatMode; state: EditableSide; units: BattleUnit[];
  unitIndex: Map<string, BattleUnit>; update: (side: EditableSide) => void;
  scope?: string; heading?: string; equipment?: boolean;
}) {
  const [selection, setSelection] = useState('');
  const others = units.filter((unit) => unit.id !== 'muralla');
  const available = others.filter((unit) => !Object.hasOwn(state.army, unit.id));
  const core = available.filter((unit) => !isBarbarian(unit));
  const barbarians = available.filter(isBarbarian);
  const listId = scope + '-picker-' + side;
  const title = heading ?? SIDES[side];
  const active = available.find((unit) => unit.id === selection);
  const entries = Object.entries(state.army).sort(([a], [b]) =>
    ROLES.indexOf(roleOf(unitIndex.get(a)?.role ?? 'reserve')) - ROLES.indexOf(roleOf(unitIndex.get(b)?.role ?? 'reserve')));
  const Icon = side === 0 ? Swords : Shield;
  const militaryWord = mode === 'naval' ? 'barcos' : 'unidades';

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) return;
    update({ ...state, army: { ...state.army, [active.id]: '1' } });
    setSelection('');
    requestAnimationFrame(() => document.getElementById(scope + '-quantity-' + side + '-' + active.id)?.focus());
  }

  function remove(id: string) {
    const army = { ...state.army };
    const upgrades = { ...state.upgrades };
    delete army[id];
    delete upgrades[id];
    update({ ...state, army, upgrades });
    document.getElementById(listId)?.focus();
  }

  return <section className={'panel combat-army combat-army-' + side} aria-labelledby={scope + '-army-title-' + side}>
    <div className="combat-army-head">
      <span className="combat-emblem"><Icon size={23} aria-hidden="true" /></span>
      <div><h3 id={scope + '-army-title-' + side}>{title}</h3>
        <p>{format(total(counts(state)))} {militaryWord}</p></div>
    </div>
    <form className="combat-add-row" onSubmit={add}>
      <label className="field">
        <span className="sr-only">Unidad del bando {title.toLocaleLowerCase('es')}</span>
        <span className="combat-unit-picker">
          {active && <CombatUnitIcon unitId={active.id} />}
          <select id={listId} value={active?.id ?? ''} onChange={(event) => setSelection(event.target.value)}>
            <option value="">{available.length ? 'Elegir unidad' : 'Todas las unidades añadidas'}</option>
            {ROLES.map((role) => {
              const list = core.filter((unit) => roleOf(unit.role) === role);
              return list.length > 0 && <optgroup key={role} label={ROLE_LABEL[role]}>{list.map((unit) =>
                <option key={unit.id} value={unit.id}>{unit.name}</option>)}</optgroup>;
            })}
            {barbarians.length > 0 && <optgroup label="Bárbaros">{barbarians.map((unit) =>
              <option key={unit.id} value={unit.id}>{unit.name}</option>)}</optgroup>}
          </select>
        </span>
      </label>
      <button className="button secondary" type="submit" disabled={!active}><Plus size={17} aria-hidden="true" />Añadir</button>
    </form>
    {entries.length > 0 ? <ul className="combat-unit-list">{entries.map(([id, quantity]) => {
      const unit = unitIndex.get(id);
      const name = unit?.name ?? id;
      const idInput = scope + '-quantity-' + side + '-' + id;
      return <li key={id}>
        <label className="combat-unit-label" htmlFor={idInput}>
          <CombatUnitIcon unitId={id} />
          <span className="combat-army-unit"><strong>{name}</strong><span>{ROLE_LABEL[roleOf(unit?.role ?? 'reserve')]}</span></span>
        </label>
        <input id={idInput} aria-label={name + ', cantidad del bando ' + title.toLocaleLowerCase('es')}
          value={quantity} type="number" inputMode="numeric" min={0} max={100000}
          onChange={(event) => {
            const raw = event.target.value;
            update({ ...state, army: { ...state.army, [id]: raw ? String(bounded(Number(raw), 0, 100000)) : '' } });
          }} />
        <button type="button" className="combat-remove" aria-label={'Quitar ' + name + ' del bando ' + title.toLocaleLowerCase('es')} onClick={() => remove(id)}>
          <X size={17} aria-hidden="true" />
        </button>
      </li>;
    })}</ul> : <p className="combat-unit-empty">Añade las unidades de este bando.</p>}
    {equipment && <details className="combat-upgrades">
      <summary>Mejoras y milagro</summary>
      <div className="combat-upgrade-grid">
        <NumberField id={scope + '-weapon-' + side} label="Nivel de armamento" value={state.weapon} min={0} max={600} onChange={(weapon) => update({ ...state, weapon })} />
        <NumberField id={scope + '-defense-' + side} label="Nivel de armadura" value={state.defense} min={0} max={600} onChange={(defense) => update({ ...state, defense })} />
        <label className="field"><span>Fragua de Hefesto</span>
          <select value={state.forge} onChange={(event) => update({ ...state, forge: Number(event.target.value) })}>
            <option value={0}>Desactivada</option>
            {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>Nivel {level}</option>)}
          </select>
        </label>
      </div>
      <p className="quiet">Valores de taller por defecto para este bando.</p>
      {entries.length > 0 && <details className="combat-unit-upgrades">
        <summary>Ajustes por unidad</summary>
        {entries.map(([id]) => {
          const upgrade = state.upgrades[id] ?? {};
          function change(key: keyof Workshop, value: number | undefined) {
            update({ ...state, upgrades: { ...state.upgrades, [id]: { ...upgrade, [key]: value } } });
          }
          return <fieldset key={id} className="combat-unit-workshop">
            <legend>{unitIndex.get(id)?.name ?? id}</legend>
            <div className="combat-upgrade-grid">
              <NumberField id={scope + '-unit-weapon-' + side + '-' + id} label="Armamento" min={0} max={600}
                optional value={upgrade.weapon} placeholder={String(state.weapon)} onChange={(value) => change('weapon', value)} />
              <NumberField id={scope + '-unit-defense-' + side + '-' + id} label="Armadura" min={0} max={600}
                optional value={upgrade.defense} placeholder={String(state.defense)} onChange={(value) => change('defense', value)} />
            </div>
          </fieldset>;
        })}
      </details>}
    </details>}
  </section>;
}
