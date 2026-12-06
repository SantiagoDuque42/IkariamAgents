import type { Stock } from './dashboard-types';
import type { CombatInput } from './combat.mjs';

type Army = Record<string, number>;
type StageWindow = { from: number; to: number; reviewAt: number | null };
export type CampaignStage = StageWindow & {
  army: Army; through: number; losses: number | null; lossesByUnit: Army; worstRounds: number | null;
};
type Transfer = {
  originCityId: string; baseCityId: string; troops: Army; weight: number | null;
  estimatedShips: number | null; travelSeconds: number | null;
};
export type CampaignOrder = {
  id: string; through: number; units: Army; transfers: Transfer[]; remaining: Army;
};
export type CampaignRaid = {
  status: 'waiting_village' | 'waiting_reinforcements' | 'candidate' | 'partial_candidate' | 'needs_checks';
  army: Army | null; readyThrough?: number | null; loot: number; losses: number | null; rounds: number | null;
  fleet: { lootShips: number; required: number | null; deficit: number | null; lootInOneTrip: number | null };
};
export type BarbarianCampaign = {
  id: string; islandKey: string; baseCityId: string; targetLevel: number; allowPartial: boolean;
  status: 'active' | 'paused' | 'done'; createdAt: string;
  observedAt?: string; observationRef?: string | null;
  firstLevel: number | null; level: number | null; incoming: Army;
  stage: CampaignStage | null; upcoming: CampaignStage | null; order: CampaignOrder | null; raid: CampaignRaid | null;
};
export type CampaignObservation = {
  observed_at: string; evidence?: string; level: number; attackable?: boolean;
  wall_level?: number; field_level?: number; defenders?: Army; defeated_level?: number; loot?: Stock;
  base_army?: Army; incoming_army?: Army; combat?: Omit<CombatInput['sides'][number], 'army'>;
  donors?: Array<{ city_id: string; army: Army; sameIsland?: boolean; travel_seconds?: number }>;
  available_ships?: number; fleet_total?: number; merchant_capacity?: number; warehouse_space?: Stock;
};
export const CAMPAIGN_LIMIT: number;
export function barbarianStage(firstLevel: number, level: number, targetLevel?: number): StageWindow;
export function designBarbarianStage(stage: StageWindow, options?: { combat?: CampaignObservation['combat']; stock?: Army; from?: number }): CampaignStage;
export function draftBarbarianCampaign(id: string, level: number | null, targetLevel: number): Pick<BarbarianCampaign, 'firstLevel' | 'level' | 'stage' | 'upcoming' | 'order' | 'raid' | 'incoming'>;
export function evaluateBarbarianCampaign(campaign: BarbarianCampaign, observation: CampaignObservation): BarbarianCampaign;
