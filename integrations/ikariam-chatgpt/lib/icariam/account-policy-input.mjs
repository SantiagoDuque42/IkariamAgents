import {z} from 'zod';

export const id=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const instant=z.string().datetime({offset:true});
const sections=z.enum(['construction','premium_trader','logistics','investment_planning','turn_closing','daily_tasks','barbarian_farming','turn_objective']);
const rule=z.object({
  id, kind:z.enum(['city_priority','market_order','cultural_outreach','module_task']),
  status:z.enum(['active','inactive']), record_id:id, starts_at:instant.optional(), expires_at:instant,
}).strict().refine(r=>!r.starts_at || Date.parse(r.starts_at)<Date.parse(r.expires_at),'El inicio debe preceder a la caducidad.');
export const operationalRules=z.array(rule).max(100).refine(
  rules=>new Set(rules.map(item=>item.id)).size===rules.length, 'Cada regla necesita un ID único.');
const change=z.discriminatedUnion('type',[
  z.object({type:z.literal('upsert_rule'),rule}).strict(),
  z.object({type:z.literal('remove_rule'),id}).strict(),
  z.object({type:z.literal('set_preference'),section:sections,path:z.array(id).min(1).max(3),
    value:z.union([z.boolean(),z.number().finite(),z.string().max(200)]).nullable()}).strict(),
]);
export const accountPolicyInput=z.object({
  account_id:id, operation:z.enum(['read','patch']).default('read'),
  preferences:z.array(sections).max(sections.options.length).optional(), rule_id:id.optional(),
  expected_revision:z.number().int().min(0).optional(), changes:z.array(change).min(1).max(20).optional(),
}).strict().superRefine((args,ctx)=>{
  const patch=args.operation==='patch';
  if(patch ? (!args.changes || args.expected_revision===undefined || args.preferences || args.rule_id)
    : (args.changes || args.expected_revision!==undefined))
    ctx.addIssue({code:'custom',message:'Lee preferencias o aporta changes y expected_revision para modificarlas.'});
});
