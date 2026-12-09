import catalog from '../../data/strategist-costs.json' with {type: 'json'};
import { ledgerBuildingIds } from './building-ids.mjs';

const materials = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];
const byLedgerId = new Map(Object.entries(ledgerBuildingIds).map(([game, ledger]) => [ledger, game]));
export function lookupBuildingCost(building, targetLevel) {
  const key = byLedgerId.get(building) ?? building;
  const levels = Object.hasOwn(catalog.table, key) ? catalog.table[key] : undefined;
  const row = Number.isSafeInteger(targetLevel) && targetLevel > 0 ? levels?.[targetLevel - 1] : undefined;
  if (!row) return null;
  return {building: ledgerBuildingIds[key] ?? key, game_building: key, target_level: targetLevel,
    cost: Object.fromEntries(materials.map((material, i) => [material, row[i]])), quality: 'reference',
    source: catalog.source, source_sha256: catalog.sha256};
}

export function baseBuildingCost(building, targetLevel) {
  const quote = lookupBuildingCost(building, targetLevel);
  if (!quote) throw new Error('Edificio o nivel sin referencia de coste.');
  return quote;
}
