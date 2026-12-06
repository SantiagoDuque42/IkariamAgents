import type { BattleResult, BattleUnit, CombatInput } from './combat.mjs';

type Counts = Record<string, number>;
type Resource = 'wood' | 'wine' | 'marble' | 'crystal' | 'sulfur';
export type BarbarianVillage = {
  level: number;
  rebuildMinutes: number;
  wallLevel: number;
  fieldLevel: number;
  loot: Record<Resource, number>;
  army: Counts;
};
export type ExpeditionScenario = {
  village: BarbarianVillage;
  attacker: CombatInput['sides'][number];
  units: BattleUnit[];
};
export type ExpeditionResult = {
  wins: number;
  complete: boolean;
  rounds: [number, number];
  losses: [number, number];
  lossesByUnit: Counts;
  report: BattleResult;
};
export type ExpeditionProfile = 'rams' | 'catapults' | 'mortars';
export type ExpeditionSuggestion = { army: Counts; additions: Counts; result: ExpeditionResult };

export const barbarianVillages: readonly BarbarianVillage[];
export const barbarianSources: {
  levels: string[];
  lootCrosscheck: string;
  reconstruction: string;
  level50Crosscheck: string;
  merchantCapacity: string;
  troopWeights: string;
  troopCargo: string;
};
export const MERCHANT_CAPACITY: number;
export const BARBARIAN_SEEDS: readonly number[];
export function barbarianVillage(level: number, winsAt50?: number): BarbarianVillage;
export function barbarianSourceFor(level: number): string;
export function rebuildingEnds(input: {
  observedEnd: number;
  victoryAt: number;
  defeatedLevel: number;
  now: number;
}): { at: number; observed: boolean } | null;
export function barbarianCargoWeight(army: Counts): number | null;
export function barbarianFleet(input: {
  loot: number;
  troopWeight: number | null;
  capacity: number;
  available: number | null;
}): { lootShips: number; required: number | null; deficit: number | null; lootInOneTrip: number | null };
export function simulateBarbarianExpedition(input: ExpeditionScenario & { includeSlots?: boolean }): ExpeditionResult;
export function swordsmenForFlanks(village: BarbarianVillage, units: BattleUnit[]): number;
export function suggestBarbarianArmy(input: ExpeditionScenario & { profile: ExpeditionProfile }): ExpeditionSuggestion | null;
