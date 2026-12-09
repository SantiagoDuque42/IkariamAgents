import { readFileSync } from 'node:fs';
import { project, compare } from './stock.mjs';
import { mirror } from './empire.mjs';
import { calibrate, feedback } from './feedback.mjs';
import { constructionPlan, timedEvents, stockRanges, effectiveCost } from './stock-planning.mjs';

const commands = new Map(Object.entries({project, compare, mirror, calibrate, feedback,
  'construction-plan': request => constructionPlan(request, mirror), 'timed-events': timedEvents,
  'stock-ranges': stockRanges, 'effective-cost': effectiveCost}));
try {
  const operation = commands.get(process.argv[2]);
  if (!operation) throw new Error('Elige una operación: ' + [...commands.keys()].join(', '));
  const path = process.argv[3];
  console.log(JSON.stringify(operation(JSON.parse(readFileSync(path && path !== '-' ? path : 0, 'utf8')))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
