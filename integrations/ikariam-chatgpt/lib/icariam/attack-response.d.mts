import type { BattleResult, CombatInput, CombatMode } from './combat.mjs';

export type Force = CombatInput['sides'][number];
export type Mission = 'unknown' | 'piracy' | 'pillage' | 'occupation' | 'blockade';
export type MilitaryMission = Exclude<Mission, 'unknown' | 'piracy'>;
export type Resource = 'wood' | 'wine' | 'marble' | 'crystal' | 'sulfur';
export type Stock = Partial<Record<Resource, number>>;
export type Movement<T = Record<string, number>> = {
  id: string;
  origin: string;
  status: 'pending' | 'available' | 'inTransit' | 'blocked';
  army: T;
  minutes: number | null;
  observedAt: number;
};
export type TimedMovement = Movement & { arrivesAt: number | null; timing: 'pending' | 'timely' | 'late' | 'verifyArrival' | 'blocked' };
type DefenseSample = { wins: number; complete: boolean; losses: [number, number]; report: BattleResult };
export type DefenseComparison = { local: DefenseSample; reinforced: DefenseSample | null };
export type Inventory = Partial<Record<Resource, { stock?: number; protectedAmount?: number }>>;
export type ResourceAction = { id: string; available: boolean; waitMinutes: number | null; cost: Stock };
export type Transport = {
  destination: string;
  available: boolean;
  ships?: number;
  capacity: number;
  loadingRate?: number;
  waitMinutes: number | null;
};

export const DEFENSE_SEEDS: readonly number[];
export const ATTACK_MISSIONS: Record<MilitaryMission, { label: string; mode: CombatMode }> & { piracy: { label: string } };
export const DEFENSE_RESOURCES: readonly Resource[];
export function identifyAttackMission(text: string): Mission;
export function hostileAlert(input: { red: boolean; mission: Mission; now: number; attackAt: number | null }):
  'unconfirmed' | 'ignored' | 'identify' | 'active' | 'expired';
export function attackHypothesis(input: Pick<CombatInput, 'mode' | 'units' | 'fieldLevel'> & {
  quantity: number;
}): Record<string, number>;
export function reliefSchedule(input: { movements: Movement[]; attackAt: number | null; now: number }): TimedMovement[];
export function compareDefenses(input: Pick<CombatInput, 'mode' | 'units' | 'fieldLevel' | 'wallLevel'> & {
  attacker: Force; defender: Force; timely: TimedMovement[];
}): DefenseComparison;
export function protectionPlan(input: {
  now: number; attackAt: number | null; inventory: Inventory; actions: ResourceAction[]; transport: Transport;
}): {
  rows: { resource: Resource; stock: number | null; protectedAmount: number | null; exposed: number | null;
    spent: number; shipped: number; remaining: number | null }[];
  actions: { id: string; status: 'ready' | 'late' | 'pending' | 'insufficient' }[];
  shippingBudget: number | null;
  shipsNeeded: number;
  exposed: number;
  remaining: number;
  complete: boolean;
};
