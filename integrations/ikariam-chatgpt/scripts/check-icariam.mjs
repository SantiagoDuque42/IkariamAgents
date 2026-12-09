import {execFileSync} from 'node:child_process';
import {buildSync} from 'esbuild';
import {mkdirSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
mkdirSync(new URL('../outputs/',import.meta.url),{recursive:true});
execFileSync(process.execPath,['scripts/verify-ik-release.mjs'],{cwd:root,stdio:'inherit'});
buildSync({absWorkingDir:root,stdin:{
 contents:"export {savedSnapshot} from './lib/icariam/turn-sources.mjs'; export {readDashboardLedger,runTool} from './lib/icariam/service.ts'; export {savePlanning} from './lib/icariam/planning-write.ts'; export {buildSpyOverview} from './lib/icariam/spy-overview.ts'; export {buildDiplomacyOverview} from './lib/icariam/diplomacy-overview.ts'; export {rankOtherAlliances} from './lib/icariam/diplomacy-alliances.ts'; export {readEmbassy} from './lib/icariam/diplomacy-embassy.ts'; export {islandImports} from './lib/icariam/island-imports.ts';",
 resolveDir:root,
},bundle:true,platform:'node',format:'esm',packages:'external',outfile:'outputs/service-test.mjs'});
const tests=readdirSync(new URL('../tests/',import.meta.url)).filter(f=>f.endsWith('.test.mjs')).sort().map(f=>'tests/'+f);
execFileSync(process.execPath,['--test',...tests],{cwd:root,stdio:'inherit'});
