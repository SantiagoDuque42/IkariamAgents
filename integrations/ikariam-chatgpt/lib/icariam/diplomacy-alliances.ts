import type { Coordinate, LedgerRecord, City } from './dashboard-types';
import type { AllianceConnection } from './diplomacy-overview';

type IslandPresence = [x: number, y: number, count: number];
export type AllianceCensus = {
  tag: string; rankedMembers: number; mapMembers: number; points: number | null; islands: IslandPresence[];
};
type AllianceDirectory = {
  alliances: AllianceCensus[]; ownTag: string | null; cities: LedgerRecord<City>[];
  connections: AllianceConnection[];
};

function tagKey(tag: string) {
  return tag.trim().normalize('NFC').toLocaleLowerCase('es');
}

function coordinatesKey({ x, y }: Coordinate) {
  return x + ':' + y;
}

function validCoordinate(point: Coordinate) {
  return [point.x, point.y].every((value) => Number.isInteger(value) && value >= 1 && value <= 100);
}

export function rankOtherAlliances({ alliances, ownTag, cities, connections }: AllianceDirectory) {
  const ownKey = ownTag ? tagKey(ownTag) : null;
  const friendly = ownKey ? alliances.find((entry) => tagKey(entry.tag) === ownKey) : undefined;
  const home = new Map<string, Coordinate>();
  if (ownKey) {
    for (const [x, y] of friendly?.islands ?? []) home.set(coordinatesKey({ x, y }), { x, y });
    for (const city of cities) {
      const point = city.data.coordinates;
      if (point && validCoordinate(point)) home.set(coordinatesKey(point), point);
    }
  }
  const homeIslands = [...home.values()].sort((a, b) => a.x - b.x || a.y - b.y);
  const directory = new Map(alliances.map((row) => [tagKey(row.tag), row]));
  const relations = new Map<string, AllianceConnection[]>();
  for (const entry of connections) {
    const key = tagKey(entry.tag);
    if (key === ownKey) continue;
    const list = relations.get(key);
    if (list) list.push(entry);
    else relations.set(key, [entry]);
    if (!directory.has(key)) {
      directory.set(key, { tag: entry.tag, rankedMembers: 0, mapMembers: 0, points: null, islands: [] });
    }
  }

  const ranked = [...directory.entries()].filter(([key]) => key !== ownKey).map(([key, alliance]) => {
    let nearest: { distanceSquared: number; origin: Coordinate; destination: Coordinate } | null = null;
    const shared = [];
    let observedCities = 0;
    for (const [x, y, count] of alliance.islands) {
      const destination = { x, y };
      observedCities += count;
      if (home.has(coordinatesKey(destination))) shared.push(destination);
      for (const origin of homeIslands) {
        const distanceSquared = (x - origin.x) ** 2 + (y - origin.y) ** 2;
        if (!nearest || distanceSquared < nearest.distanceSquared) nearest = { distanceSquared, origin, destination };
      }
    }
    const ties = relations.get(key) ?? [];
    return {
      tag: alliance.tag, name: ties.find((entry) => entry.allianceName)?.allianceName ?? null,
      ties, rankedMembers: alliance.rankedMembers, mapMembers: alliance.mapMembers, points: alliance.points,
      observedCities, observedIslands: alliance.islands.length, nearest, shared,
    };
  }).sort((a, b) => {
    const distanceA = a.nearest?.distanceSquared ?? Number.MAX_SAFE_INTEGER;
    const distanceB = b.nearest?.distanceSquared ?? Number.MAX_SAFE_INTEGER;
    return distanceA - distanceB || b.shared.length - a.shared.length || a.tag.localeCompare(b.tag, 'es');
  });
  return { homeIslands: homeIslands.length, ranked };
}

export type RankedAlliance = ReturnType<typeof rankOtherAlliances>['ranked'][number];
