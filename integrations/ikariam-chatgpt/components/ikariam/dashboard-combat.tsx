'use client';

import type { ComponentProps } from 'react';
import combatUnits from '../../data/combat-units.json';
import combatExamples from '../../data/combat-examples.json';
import { Combat, type CombatCatalog, type CombatExample } from './combat';

export default function DashboardCombat(props: Pick<ComponentProps<typeof Combat>, 'cities' | 'merchantCapacity'>) {
  return <Combat {...props} units={combatUnits as CombatCatalog} examples={combatExamples as unknown as CombatExample[]} />;
}
