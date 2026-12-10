import atlasMap from '../../data/atlas-map.json';
import nearbyPlayers from '../../data/atlas-players.json';
import worldlord from '../../data/worldlord-trade-atlas.json';
import type { Account, JournalEntry, LedgerRecord } from './dashboard-types';
import { contentFields, text } from './planning';
import type { TradeCity, TradeDirectory, TradePlayer, TradeQuery } from './trade-types';

type Observation = { observedAt: string | null; cities: Map<string, TradeCity> } & Omit<TradePlayer, 'cities' | 'observedAt'>;
type CityObservation = Omit<TradeCity, 'key' | 'needsReview'>;

export function tradePlayerKey(name: string) {
  return 'name:' + name.trim().normalize('NFC');
}

function searchKey(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
}

export function sameAlliance(a: string | null, b: string | null) {
  return Boolean(a && b && a.toUpperCase() === b.toUpperCase());
}

function stamp(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function newer(left: string | null, right: string | null) {
  return left != null && (right == null || Date.parse(left) > Date.parse(right));
}

function observePlayer(
  players: Map<string, Observation>, name: string, alliance: string | null, observedAt: string | null,
  requireLatest = false,
) {
  const key = tradePlayerKey(name);
  let player = players.get(key);
  if (!player) {
    player = { key, name, alliance, observedAt, cities: new Map() };
    players.set(key, player);
  } else {
    if (newer(observedAt, player.observedAt) || (!requireLatest && player.alliance == null)) {
      if (requireLatest || alliance != null) player.alliance = alliance;
    }
    if (newer(observedAt, player.observedAt)) player.observedAt = observedAt;
  }
  return player;
}

function observeCity(player: Observation, city: CityObservation, countDuplicates = false) {
  const label = `${city.x}:${city.y}:${city.name.normalize('NFC')}`;
  const provisionalKey = 'name:' + label;
  const key = city.gameCityId ? 'id:' + city.gameCityId : provisionalKey;
  const prior = player.cities.get(key);

  if (city.gameCityId) player.cities.delete(provisionalKey);
  else if ([...player.cities.values()].some((other) =>
    other.gameCityId && other.x === city.x && other.y === city.y && other.name === city.name)) return;

  if (!prior || newer(city.observedAt, prior.observedAt)) player.cities.set(key, { ...city, key, needsReview: false });
  else if (countDuplicates && prior.observedAt === city.observedAt && !city.gameCityId) {
    // Equal labels on the same island can refer to distinct towns.
    player.cities.set(key, { ...prior, needsReview: true });
  }
}

function seedAtlas() {
  const players = new Map<string, Observation>();
  for (const [name, alliance] of worldlord.players) {
    if (name) observePlayer(players, name, alliance, null);
  }
  for (const [name, alliance, city, x, y, observedAt] of worldlord.cities) {
    if (typeof name !== 'string' || typeof city !== 'string' || typeof x !== 'number' || typeof y !== 'number') continue;
    const date = stamp(observedAt) ?? worldlord.observedAt;
    const player = observePlayer(players, name, text(alliance), date);
    observeCity(player, { name: city, x, y, observedAt: date, gameCityId: null }, true);
  }
  for (const island of atlasMap.islands) {
    const date = island.citiesObservedAt || atlasMap.observedAt;
    for (const city of [...(island.cities ?? []), ...(island.sacCities ?? [])]) {
      if (!city.player || !city.name) continue;
      const player = observePlayer(players, city.player, city.alliance || null, date);
      observeCity(player, { name: city.name, x: island.x, y: island.y, observedAt: date, gameCityId: null });
    }
  }
  for (const entry of nearbyPlayers.players) {
    const player = observePlayer(players, entry.name, entry.alliance, nearbyPlayers.observedAt);
    for (const city of entry.cities) observeCity(player, {
      name: city.name, x: city.x, y: city.y, observedAt: nearbyPlayers.observedAt, gameCityId: null,
    });
  }
  return players;
}

const atlasPlayers = seedAtlas();

function worldlordProfiles(entries: LedgerRecord<JournalEntry>[], server: string | null) {
  return entries.flatMap((entry) => {
    if (entry.kind !== 'note' || !entry.record_id.startsWith('worldlord-jugador-') || entry.data.status === 'cancelled') return [];
    const data = contentFields(entry.data.content);
    const name = text(data.name);
    const observedAt = stamp(data.observedAt);
    if (data.type !== 'worldlord_player' || data.server !== server || !name || !observedAt) return [];
    return [{ name, alliance: text(data.alliance), observedAt, cities: Array.isArray(data.cities) ? data.cities : [] }];
  }).sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
}

export function createTradeDirectory(account: LedgerRecord<Account>, entries: LedgerRecord<JournalEntry>[]) {
  const server = text(account.data.server_settings?.server_code);
  const atlas = server === worldlord.server;
  const players = new Map(atlas ? atlasPlayers.entries() : []);
  const diplomacy = entries.find((entry) => entry.kind === 'note' && entry.record_id === 'ops-module-diplomat-v1');
  const config = contentFields(contentFields(diplomacy?.data.content).config);
  const accountAlliance = text(config.alliance) ?? text(account.data.server_settings?.alliance);
  const ownKey = tradePlayerKey(account.data.player_name ?? account.data.alias ?? '');
  let observedAt = atlas ? worldlord.observedAt : null;

  for (const profile of worldlordProfiles(entries, server)) {
    const key = tradePlayerKey(profile.name);
    const record = players.get(key);
    if (record && record === atlasPlayers.get(key)) players.set(key, { ...record, cities: new Map(record.cities) });
    if (record && newer(record.observedAt, profile.observedAt)) continue;
    const player = observePlayer(players, profile.name, profile.alliance, profile.observedAt, true);
    if (profile.observedAt === player.observedAt) player.alliance = profile.alliance;
    if (newer(profile.observedAt, observedAt)) observedAt = profile.observedAt;
    for (const raw of profile.cities) {
      const city = contentFields(raw);
      const name = text(city.name);
      const { x, y } = city;
      const id = text(city.gameCityId);
      if (!name || typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y)
        || x < 0 || x > 100 || y < 0 || y > 100) continue;
      observeCity(player, { name, x, y, observedAt: profile.observedAt, gameCityId: id && /^\d+$/.test(id) ? id : null }, true);
    }
  }

  players.delete(ownKey);
  function pack(player: Observation): TradePlayer {
    return {
      key: player.key, name: player.name, alliance: player.alliance, observedAt: player.observedAt,
      cities: [...player.cities.values()].sort((a, b) => a.x - b.x || a.y - b.y || a.name.localeCompare(b.name, 'es')),
    };
  }
  function find(key: string) {
    const player = players.get(key);
    return player ? pack(player) : null;
  }
  function findByName(name: string) {
    const key = tradePlayerKey(name);
    const exact = find(key);
    if (exact) return exact;
    const alternatives = [...players.values()].filter((player) => player.key.toLowerCase() === key.toLowerCase());
    return alternatives.length === 1 ? pack(alternatives[0]) : null;
  }
  function findByCityId(id: string) {
    const matches = [...players.values()].filter(player => player.cities.get('id:' + id)?.needsReview === false);
    if (matches.length !== 1) return null;
    const { key, name, alliance } = matches[0];
    return { key, name, alliance };
  }
  function query(input: TradeQuery): TradeDirectory {
    const needle = searchKey(input.search ?? '');
    const allies = [...players.values()].filter((player) => sameAlliance(player.alliance, accountAlliance));
    const source = input.allies_only ? allies : [...players.values()];
    const matches = input.player_key
      ? source.filter((player) => player.key === input.player_key)
      : source.filter((player) => searchKey(player.name).includes(needle));
    const rank = (name: string) => {
      const term = searchKey(name);
      return term === needle ? 0 : term.startsWith(needle) ? 1 : 2;
    };
    matches.sort((a, b) => rank(a.name) - rank(b.name)
      || Number(sameAlliance(b.alliance, accountAlliance)) - Number(sameAlliance(a.alliance, accountAlliance))
      || a.name.localeCompare(b.name, 'es'));
    const offset = input.offset ?? 0;
    return {
      players: matches.slice(offset, offset + (input.limit ?? 16)).map(pack),
      total: matches.length, catalogSize: players.size, allyCount: allies.length, accountAlliance, observedAt, complete: false,
    };
  }
  return { find, findByName, findByCityId, query, accountAlliance };
}
