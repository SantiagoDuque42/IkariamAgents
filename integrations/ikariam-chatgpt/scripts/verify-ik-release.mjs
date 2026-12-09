import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const json = (path) => JSON.parse(read(path));
const manifest = 'data/ik-release.json';
const pack = json('plugin-src/plugin.json');
const mirror = json('plugin-src/.codex-plugin/plugin.json');
if (pack.name !== mirror.name || pack.version !== mirror.version) throw Error('Package identity/version drift');
const retained = 'plugin-src/';
const shared = [
  'skills/account-ledger/SKILL.md',
  'skills/operativo-orquestador/SKILL.md',
  'skills/operativo-orquestador/references/modulos.json',
  'skills/operativo-orquestador/scripts/kernel/arbitration.mjs',
  'skills/operativo-orquestador/scripts/kernel/executor.mjs',
  'skills/operativo-orquestador/scripts/kernel/upgraders.mjs',
  'skills/operativo-orquestador/scripts/check-turn-continuity.d.mts',
  'skills/operativo-orquestador/scripts/check-turn-continuity.mjs',
  'skills/operativo-planificacion/scripts/plan-operativo.d.mts',
  'skills/operativo-planificacion/scripts/plan-operativo.mjs',
];
const sha = (path) => createHash('sha256').update(read(retained + path)).digest('hex');
const skills = Object.fromEntries(shared.map((p) => [p, sha(p)]));
const bundle = createHash('sha256').update(JSON.stringify(skills)).digest('hex');
const content = JSON.stringify({
  service_release: pack.version,
  skill_release_target: pack.version,
  knowledge_version: json('data/knowledge.json').version,
  shared_digest: bundle,
  shared_sha256: skills,
  source: 'plugin-src',
  packaging: { site_only: ['app','components','lib','worker'], excluded_from_public_example: ['data','operator credentials','live ledgers and receipts'] },
}, null, 2) + '\n';
if (process.argv.includes('--write')) writeFileSync(new URL(manifest, root), content);
else if (read(manifest).toString() !== content) throw Error('Ikariam release mismatch: regenerate the manifest and verify the corresponding plugin paths.');
if (process.argv.includes('--files')) console.log(shared.join('\n'));
else console.log('Ikariam ' + pack.version + ' · shared ' + bundle.slice(0, 12) + ' · ' + shared.length + ' canonical files');
