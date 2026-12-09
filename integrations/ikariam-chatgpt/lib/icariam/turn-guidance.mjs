import registry from '../../plugin-src/skills/operativo-orquestador/references/modulos.json' with {type:'json'};

const guides = {
  upgrade_building:'operativo-planificacion/SKILL.md',
  transport:'operativo-shipper/references/flota-y-recibos.md',
  transport_goods:'operativo-shipper/references/flota-y-recibos.md',
  buy_market_goods:'operativo-diplomat/references/tienda.md',
  sell_market_goods:'operativo-diplomat/references/tienda.md',
  offer_cultural_treaty:'operativo-diplomat-cultural/references/procedimiento.md',
  accept_cultural_treaty:'operativo-diplomat/references/bandeja-diplomatica.md',
  recruit_units:'operativo-general/references/reclutamiento-militar.md',
  build_warships:'operativo-general/references/reclutamiento-militar.md',
  attack_barbarian_fleet:'operativo-general/references/incursion-naval-barbara.md',
  use_item:'operativo-mayor/references/inventario-objetos.md',
};
const ledger = (account_id, args) => ({tool:'get_account', arguments:{account_id,...args}});
const note = (account_id, record_id) => ledger(account_id,{record:{kind:'note',record_id},fields:['content']});

export function turnGuidance(account_id, step, action, policy) {
  if (step === 'arbitrate') {
    return {reference:'operativo-estado/SKILL.md',
      next_reads:[ledger(account_id,{view:'summary',kinds:['account','city'],fields:['name','world','observed_at'],limit:20}),
        ledger(account_id,{record:{kind:'note',record_id:'ops-state-v1'},fields:['title']}),
        {tool:'get_operational_plan',arguments:{account_id,turn_open:true}}],
      opening_reference:'operativo-mayor/references/inicio-turno.md'};
  }
  if (!action) return step === 'close_turn'
    ? {reference:'operativo-orquestador/references/cierre-turno.md'} : null;
  const owner = registry.domain_routing[action.domain];
  const reference = Object.hasOwn(guides,action.action_type) ? guides[action.action_type] :
    owner ? owner+'/SKILL.md' : 'operativo-ejecucion/references/entrega-y-confirmacion.md';
  const next_reads = [];
  if (action.city_id) {
    const fields = action.domain === 'construction' ? ['name','buildings','stocks','observed_at'] :
      action.domain === 'logistics' ? ['name','stocks','capacity','protected','observed_at'] :
        ['name','coordinates','observed_at'];
    next_reads.push(ledger(account_id,{record:{kind:'city',record_id:action.city_id},fields,include_metadata:true}));
  }
  if (action.action_type === 'offer_cultural_treaty') next_reads.push(note(account_id,'ops-module-diplomat-cultural-v1'));
  if (['sell_market_goods','buy_market_goods'].includes(action.action_type)) next_reads.push(note(account_id,'ops-diplomat-tienda-v1'));
  const guidance = {reference,next_reads};
  if (step === 'record_receipt') guidance.evidence_required = action.evidence_required;
  if (action.approval_requirement) guidance.approval_requirement = action.approval_requirement;
  if (policy?.execution_mode === 'authorized' && step === 'preflight') guidance.authorization_ref = policy.authorization_ref;
  return guidance;
}
