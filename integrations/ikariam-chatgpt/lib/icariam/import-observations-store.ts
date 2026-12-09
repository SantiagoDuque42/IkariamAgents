import { adaptObservations, persistObservationPage } from './import-observations.mjs';
import { ToolError } from './tool-error';
import type { Account } from './dashboard-types';

type Input = {account_id:string; envelope:Record<string,unknown>; offset?:number; limit?:number};
type Stored = {record_id:string; revision:number; data:string};
type Observation = {record_id:string;kind:string;data:{name?:string;coordinates?:{x:number;y:number}}};
const select = 'SELECT record_id,revision,data FROM icariam_records WHERE owner_id=? AND account_id=? AND kind=?';

export async function importObservationPage(input:Input, account:Account, owner:string, db:D1Database,
  save:(name:string,args:unknown)=>Promise<unknown>) {
  let rows;
  try { rows = await adaptObservations(input.envelope,account); }
  catch (error) { throw new ToolError('invalid_observation',error instanceof Error ? error.message : 'Captura inválida.'); }
  if ((input.offset ?? 0) > rows.length) throw new ToolError('invalid_input','El desplazamiento supera el número de observaciones.');
  async function read(row:Observation) {
    let found = await db.prepare(select+' AND record_id=?').bind(owner,input.account_id,row.kind,row.record_id).first<Stored>();
    // Older ledgers may key cities by an alias. Match only a unique exact name and island.
    if (!found && row.kind === 'city') {
      const point = row.data.coordinates!;
      const candidates = await db.prepare(select+" AND json_extract(data,'$.name')=? AND json_extract(data,'$.coordinates.x')=? AND json_extract(data,'$.coordinates.y')=? LIMIT 2")
        .bind(owner,input.account_id,'city',row.data.name!,point.x,point.y).all<Stored>();
      if (candidates.results.length > 1) throw new ToolError('ambiguous_city','Hay varias ciudades con el mismo nombre y coordenadas.');
      found = candidates.results[0] ?? null;
    }
    return found && {...found,data:JSON.parse(found.data)};
  }
  return persistObservationPage(rows,input,read,save);
}
