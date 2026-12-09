export const HORIZONS: readonly [24, 168, 720];
export const MATERIALS: readonly ['wood', 'wine', 'marble', 'crystal', 'sulfur'];
export const DEFAULT_MAX_STORAGE_BUILDINGS: 4;
export function storageBuildingKey(building: unknown): string | null;
export function storageBuildingKeys(buildings?: Record<string, number>): Set<string>;
export function storageBuildingLimit(exceptions: Record<string, unknown> | undefined, cityId: string): number;
export type Material = (typeof MATERIALS)[number];
export type Cargo = Partial<Record<Material, number>>;
export type Quote = {
  cost: Cargo;
  durationSeconds: number | null;
  source: string;
  quality: 'verified' | 'reference';
  validUntil?: string;
};
export type Milestone = {
  id: string;
  projectId: string;
  projectTitle: string;
  cityId: string;
  cityName: string;
  building?: string;
  level?: number;
  title: string;
  priority: number;
  sequence: number;
  after: string[];
  dueAt?: string;
  phase?: 'done' | 'active' | 'queued';
  queuedStartAt?: string | null;
  queuedFinishAt?: string | null;
  quote?: Quote;
  needsLevelCheck?: boolean;
};
export type ResourceSeries = {
  cityId: string;
  material: Material;
  observedAt: string;
  validUntil: string;
  stock: number;
  capacity: number;
  floor: number;
  rate: number;
  receivingReserved?: number;
};
export type ResourceEvent = { id: string; cityId: string; at: string; delta: Cargo };
export function freeInvestmentResources(input: {
  asOf: string; series: ResourceSeries[]; events: ResourceEvent[]; tradeReserve?: Record<string, Cargo>;
}): Record<string, Cargo>;
export function assessWineAutonomy(input: {
  asOf: string; cityIds: string[]; series: ResourceSeries[]; events: ResourceEvent[];
}): {
  covered: boolean;
  cities: { cityId: string; status: 'covered' | 'shortfall' | 'capacity_limited' | 'unverified'; target: number | null; shortfall: number | null }[];
};
export function planPremiumIntake(input: {
  cityId: string; at: string; targetFraction: number; capacity?: Cargo;
  series: ResourceSeries[]; events: ResourceEvent[]; tradeReserve?: Record<string, Cargo>;
  routes?: Route[]; fleet?: Fleet; occupiedRoutes?: Route[]; earliestDispatchAt?: string; allowWine?: boolean;
}): {
  target: number | null; gathered: number | null; inbound: number; missing: number | null;
  candidates: { originId: string; material: Material; amount: number }[];
  routeCandidates: Pick<Route, 'id' | 'originId' | 'cargo' | 'departAt' | 'arriveAt' | 'returnAt' | 'source'>[];
  routeCommitments: ResourceEvent[];
};
export type Route = {
  id: string;
  originId: string;
  destinationId: string;
  departAt: string;
  portReleaseAt: string;
  arriveAt: string;
  returnAt: string;
  cargo: Cargo;
  ships: number;
  source: string;
};
export type Fleet = {
  observedAt: string;
  validUntil: string;
  free: number;
  total: number;
  returns?: { at: string; ships: number }[];
};
export type PlanInput = {
  asOf: string;
  nextTurnAt?: string | null;
  milestones: Milestone[];
  queueFreeAt: Record<string, string>;
  series: ResourceSeries[];
  events: ResourceEvent[];
  routes: Route[];
  fleet?: Fleet;
  storage?: { buildingsByCity: Record<string, Record<string, number>>; manualExceptions?: Record<string, unknown> };
};
export type MilestoneStatus = 'done' | 'queued' | 'planned' | 'estimate' | 'quote_pending' | 'queue_pending'
  | 'stock_pending' | 'supply_pending' | 'dependency_pending' | 'level_pending' | 'window_pending'
  | 'storage_limit' | 'storage_pending' | 'deadline_unreachable';
export type Budget = { available: Cargo; missing: Cargo; unknown: Material[] };
export type PlannedMilestone = Milestone & {
  status: MilestoneStatus;
  cost: Cargo | null;
  budget: Budget | null;
  startAt: string | null;
  finishAt: string | null;
  materialDeadline: string | null;
  latestLaunchAt: string | null;
  latestFinishAt: string | null;
  ships: string[];
};
export type PlanAction = {
  id: string;
  kind: 'inspect' | 'fund' | 'verify' | 'ship' | 'build';
  milestoneId: string;
  projectId: string;
  cityId: string;
  at: string;
  latestAt: string | null;
  timing: 'on_time' | 'late' | 'unbounded';
  reason?: MilestoneStatus;
  missing?: Cargo;
  routeId?: string;
  originId?: string;
  cargo?: Cargo;
  arriveAt?: string;
  returnAt?: string;
  source?: string;
  afterArrival?: string[];
};
export type OperationalPlan = {
  asOf: string;
  nextTurnAt: string | null;
  milestones: PlannedMilestone[];
  actions: PlanAction[];
  commitments: ResourceEvent[];
  reservedRoutes: Route[];
  horizons: { hours: 24 | 168 | 720; endsAt: string; actionIds: string[]; finishIds: string[]; dueIds: string[] }[];
};
export function planOperations(input: PlanInput): OperationalPlan;
