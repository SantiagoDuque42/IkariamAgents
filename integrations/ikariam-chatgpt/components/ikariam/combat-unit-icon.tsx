const sheets = {
  land: [
    'spearman', 'swordsman', 'hoplite', 'spartan',
    'steam-giant', 'slinger', 'archer', 'sulphur-carabineer',
    'battering-ram', 'catapult', 'mortar', 'gyrocopter',
    'bombardier', 'doctor', 'cook', 'muralla',
  ],
  naval: [
    'steam_ram', 'fire_ship', 'ram_ship', 'ballista_ship',
    'catapult_ship', 'mortar_ship', 'submarine', 'rocket_ship',
    'balloon_carrier', 'paddle_speedboat', 'tender', 'barbarian_deckwrecker',
    'barbarian_pyroboat', 'barbarian_boulder_catapult', 'barbarian_terror_of_the_deep', 'barbarian_nest',
  ],
  barbarian: [
    'barbarian-scout', 'barbarian-axe-swinger', 'barbarian-war-walker', 'barbarian-knifeman',
    'barbarian-axe-thrower', 'barbarian-ram', 'barbarian-catapult', 'barbarian-dirigible',
    'barbarian-fighter', 'barbarian_sail_shredder', 'barbarian_wedge_paddler', 'barbarian_powder_pitcher',
    'barbarian_dragonfire', 'barbarian_dirigible_igniter',
  ],
};

// Each sheet has four columns and four rows, with the tiles in catalogue order above.
const icons = new Map(Object.entries(sheets).flatMap(([sheet, units]) =>
  units.map((unitId, tile) => [unitId, { sheet, tile }] as const)));

export function CombatUnitIcon({ unitId }: { unitId: string }) {
  const icon = icons.get(unitId);
  if (!icon) return null;
  const column = (icon.tile % 4) * 100 / 3;
  const row = Math.floor(icon.tile / 4) * 100 / 3;

  return <span aria-hidden="true" className="combat-unit-icon"
    style={{
      backgroundImage: `url(/combat/units-${icon.sheet}.webp)`,
      backgroundPosition: `${column}% ${row}%`,
    }} />;
}
