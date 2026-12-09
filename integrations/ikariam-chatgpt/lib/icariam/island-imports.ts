import type { Coordinate, Resource, Stock } from './dashboard-types';
import type { OperationalPlan } from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';

type Need = { cityId: string; projectId: string; milestoneId: string; material: Resource; amount: number; neededAt: string | null };
export type IslandImport = Coordinate & { key: string; resources: Stock; needs: Need[] };

export function islandImports(
  plan: Pick<OperationalPlan, 'asOf' | 'actions' | 'milestones'>,
  coordinates: ReadonlyMap<string, Coordinate>,
) {
  const end = Date.parse(plan.asOf) + 86_400_000;
  const pending = new Map<string, Stock>();
  const observed = new Set<string>();
  for (const action of plan.actions) {
    const cargo = action.kind === 'fund' ? action.missing : action.kind === 'ship' ? action.cargo : null;
    if (!cargo || !(Date.parse(action.at) <= end) || observed.has(action.id)) continue;
    observed.add(action.id);
    const total = pending.get(action.milestoneId) ?? {};
    for (const [material, quantity] of Object.entries(cargo) as [Resource, number][]) {
      if (quantity > 0) total[material] = (total[material] ?? 0) + quantity;
    }
    pending.set(action.milestoneId, total);
  }

  const islands = new Map<string, IslandImport>();
  const nextPerMaterial = new Set<string>();
  const milestones = plan.milestones.filter((item) => pending.has(item.id)).sort((a, b) =>
    (Date.parse(a.materialDeadline ?? '') || Infinity) - (Date.parse(b.materialDeadline ?? '') || Infinity)
      || a.priority - b.priority || a.sequence - b.sequence);
  for (const item of milestones) {
    const position = coordinates.get(item.cityId);
    if (!position || item.status === 'done') continue;
    const key = position.x + ':' + position.y;
    const island = islands.get(key) ?? { ...position, key, resources: {}, needs: [] };
    for (const [material, amount] of Object.entries(pending.get(item.id)!) as [Resource, number][]) {
      const field = item.cityId + ':' + material;
      if (nextPerMaterial.has(field)) continue;
      nextPerMaterial.add(field);
      island.resources[material] = (island.resources[material] ?? 0) + amount;
      island.needs.push({ cityId: item.cityId, projectId: item.projectId, milestoneId: item.id, material, amount,
        neededAt: item.materialDeadline });
    }
    if (island.needs.length) islands.set(key, island);
  }
  return [...islands.values()].sort((a, b) => a.x - b.x || a.y - b.y);
}
