import {z} from 'zod';

const token = z.string().regex(/^[a-z0-9][a-z0-9:._-]{0,127}$/);
const base = {account_id:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)};
const keyed = {...base, turn_id:token};
const revision = z.number().int().min(0).max(1e9);
const change = {...keyed, expected_revision:revision};
const ref = z.string().trim().min(1).max(600);
const snapshotRef = z.object({kind:z.enum(['report','note']),record_id:base.account_id,revision:revision.min(1)}).strict();
const document = z.record(z.unknown());
const evidence = {
  action_id:token, authorization_ref:ref.optional(), specific_authorization_ref:ref.optional(),
  verified_preconditions:z.array(ref).max(40).optional(),
  storage_preflight:document.optional(), game_session:document.optional(),
};
const page = {after:token.optional(), limit:z.number().int().min(1).max(50).optional()};
export const turnToolSchemas = {
  open_turn:z.object({...keyed,turn_kind:z.enum(['interactive_turns','scheduled_turns']).optional()}).strict(),
  get_turn_context:z.object({...base,turn_id:token.optional(), action_id:token.optional(),...page}).strict(),
  arbitrate:z.object({...change,snapshot:document.optional(),snapshot_ref:snapshotRef.optional(),request:document}).strict()
    .refine(x=>Boolean(x.snapshot)!==Boolean(x.snapshot_ref),'Incluye un snapshot o su referencia con revisión.'),
  preflight:z.object({...change,...evidence}).strict(),
  record_attempt:z.object({...change,...evidence}).strict(),
  record_receipt:z.object({...change,action_id:token,status:z.enum(['issued','unknown','confirmed','failed_no_effect','cancelled_without_effect']),
    evidence_ref:ref,observed_at:z.string().datetime({offset:true}).optional(),
    milestone:z.enum(['queued','started','completed','loading','sailing','delivered','returned']).optional()}).strict(),
  close_turn:z.object(change).strict(),
  review_turn_module:z.object({...base,module_id:token,record_id:token.optional(),expected_revision:revision.optional(),
    operation:z.enum(['list','read','debug','learn','mark_asked','answer','apply','resume']),parameters:document.optional()}).strict(),
};
export const turnToolDescriptions = {
  open_turn:'Abre o recupera un turno con un ID estable. Devuelve revisión y siguiente paso.',
  get_turn_context:'Consulta turno, acción detallada, instrucciones y pendientes de conciliación.',
  arbitrate:'Selecciona propuestas v1 contra un snapshot v1 fechado o su referencia y conserva la decisión con CAS.',
  preflight:'Verifica presupuesto, vigencia, dependencias, autorización y evidencias antes de la entrega.',
  record_attempt:'Revalida y reserva atómicamente antes de entregar una orden. Un reintento requiere conciliación.',
  record_receipt:'Registra evidencia observada y concilia una acción, también tras el cierre.',
  close_turn:'Cierra el turno; conserva compromisos inciertos para la siguiente apertura.',
  review_turn_module:'Lee o actualiza con CAS un Debugger o un caso de aprendizaje de la cuenta.',
};
