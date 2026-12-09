/**
 * Bind a game-UI helper's leer/reservar/guardar interface to a selected MCP action.
 * llamar(name, args) is supplied by the host. This module has no game or network access.
 */
export function crearDiarioTurno({llamar, account_id, turn_id, action_id, evidencia}) {
  if (typeof llamar !== 'function' || typeof evidencia !== 'function' ||
      ![account_id,turn_id,action_id].every(value => typeof value === 'string' && value.length)) {
    throw new TypeError('Se requiere una acción del turno, el transporte MCP y la lectura de precondiciones.');
  }
  const action = {account_id,turn_id,action_id};
  async function call(name, args) {
    const reply = await llamar(name,args);
    if (!reply || reply.isError) throw new Error('La herramienta no ha confirmado '+name);
    const body = reply.structuredContent ?? (Array.isArray(reply.content)
      ? JSON.parse(reply.content.find(part=>part.type==='text')?.text ?? 'null') : reply);
    if (!body || body.code || body.turn_id!==turn_id || !Number.isInteger(body.revision)) {
      throw new Error('Respuesta de turno no verificable: '+name);
    }
    return body;
  }
  async function context(ref) {
    const key = typeof ref === 'string' ? ref :
      ref?.orden?.idempotency_key ?? ref?.idempotency_key ?? ref?.orden?.id;
    const value = await call('get_turn_context',action);
    const selected = value.details?.action;
    if (value.action?.action_id !== action_id || !selected || !key ||
        ![selected.id,selected.idempotency_key].includes(key)) {
      throw new Error('La clave del borrador no identifica la acción seleccionada.');
    }
    return value;
  }
  return {
    async leer(ref) {
      const current = await context(ref);
      if (current.action.status === 'selected') return null;
      return {id:action_id,status:current.action.status,estado:current.action.status,
        recibo:current.receipt,reenvioBloqueado:true};
    },
    async reservar(ref, intento) {
      const current = await context(ref);
      if (current.action.status !== 'selected') return false;
      const checks = await evidencia(current.details.action,intento ?? ref);
      const args = {...checks,...action,expected_revision:current.revision};
      const review = await call('preflight',args);
      if (review.verdict !== 'ready' || review.execution_mode !== 'authorized_adapter') return false;
      const saved = await call('record_attempt',args);
      return saved.action_id === action_id && saved.status === 'dispatch_pending' &&
        saved.execution_mode === 'authorized_adapter';
    },
    async guardar(ref, recibo) {
      const current = await context(ref);
      // Only a game observation tied to this order can confirm an external effect.
      const native = recibo?.status ?? recibo?.estado;
      const proof = recibo?.evidence_ref ?? recibo?.movimiento?.referencia;
      const supported = ['issued','confirmed','failed_no_effect','cancelled_without_effect'];
      const status = proof && supported.includes(native) ? native : 'unknown';
      if (current.action.status === 'selected') throw new Error('La acción carece de intento persistido.');
      const args = {...action,expected_revision:current.revision,status,
        evidence_ref:proof || 'turn:'+turn_id+'/attempt:'+action_id};
      if (proof && recibo.evidence_at) args.observed_at = recibo.evidence_at;
      return call('record_receipt',args);
    },
  };
}
