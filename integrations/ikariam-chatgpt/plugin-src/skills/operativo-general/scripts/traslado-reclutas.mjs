import { prepararTrasladoMilitar } from './traslado-militar.mjs';

const MODULO = 'operativo-general';
const TIPO = 'military_recruit_transport';
const ESTADOS_FINALES = new Set(['entregado', 'incorporado']);
const entero = cantidad => Number.isSafeInteger(cantidad) && cantidad >= 0;
const instante = fecha => typeof fecha === 'string' && Number.isFinite(Date.parse(fecha));
const igualCantidad = (a, b) => !!a && !!b && Object.keys(a).length === Object.keys(b).length
  && Object.entries(a).every(([id, cantidad]) => entero(cantidad) && cantidad > 0 && b[id] === cantidad);

function evidenciaDeLote(prueba, orden, desde) {
  return prueba?.origenId === orden.origenId && typeof prueba.referencia === 'string' && !!prueba.referencia
    && instante(desde) && instante(prueba.observadoEn) && Date.parse(prueba.observadoEn) >= Date.parse(desde)
    && igualCantidad(orden.unidades, prueba.unidades);
}

export function crearPlanTrasladoReclutas(recibo, aceptacion) {
  const orden = recibo?.orden;
  if (!['dispatch_pending', 'por_conciliar'].includes(recibo?.estado) || !orden
      || !evidenciaDeLote(aceptacion, orden, recibo.intentoEn)) return null;
  const aceptada = { referencia: aceptacion.referencia, observadoEn: aceptacion.observadoEn };
  const prefijo = orden.modo === 'naval' ? 'refuerzo-flota-' : 'refuerzo-reclutas-';
  return { id: prefijo + orden.id, project_type: TIPO, module: MODULO, estado: 'en_formacion',
    prioridad: 'high', orden, aceptacion: aceptada,
    finEstimado: instante(aceptacion.finEstimado) && Date.parse(aceptacion.finEstimado) >= Date.parse(aceptacion.observadoEn)
      ? aceptacion.finEstimado : null,
    ...(aceptacion.terminado === true ? { formacion: aceptada } : {}),
  };
}

export function entradaPlanTrasladoReclutas(plan, observed_at) {
  return { account_id: plan.orden.cuentaId, kind: 'plan', entry_id: plan.id, data: {
    title: plan.orden.modo === 'naval' ? 'Traslado de barcos de guerra' : 'Traslado de reclutas',
    priority: plan.prioridad, content: JSON.stringify(plan),
    status: ESTADOS_FINALES.has(plan.estado) ? 'done' : plan.estado === 'en_traslado' ? 'in_progress' : 'pending',
    ...(observed_at ? { observed_at } : {}),
  } };
}

function ciudadObjetivo(plan, seccion, destinoNecesario) {
  const { origenId, destinoId, unidades } = plan.orden;
  const especifico = destinoId ?? destinoNecesario;
  if (especifico) return seccion.ciudades.some(c => c.id === String(especifico)) ? String(especifico) : null;
  if (seccion.cobertura !== 'completa') return null;
  const lote = Object.values(unidades).reduce((suma, cantidad) => suma + cantidad, 0);
  const ciudades = seccion.ciudades.map(({ id, unidades: guarnicion }) => ({ id,
    cantidad: Object.values(guarnicion).reduce((suma, n) => suma + n, 0) - (id === origenId ? lote : 0) }));
  ciudades.sort((a, b) => b.cantidad - a.cantidad || Number(b.id === origenId) - Number(a.id === origenId) || a.id.localeCompare(b.id));
  return ciudades[0]?.cantidad > 0 ? ciudades[0].id : null;
}

/** Avanza el plan con evidencia fechada y emite una propuesta para el turno. */
export function evaluarTrasladoReclutas(plan, { finFormacion, inventario, destinoNecesario, reservasPorCiudad,
  movimiento, intentoPendiente = false } = {}) {
  const { orden } = plan;
  const naval = orden.modo === 'naval';
  const tipo = naval ? 'barcos' : 'tropas';
  const salida = (cambios, propuesta = null, motivo = null) => ({ plan: { ...plan, ...cambios }, propuesta, motivo });
  if (ESTADOS_FINALES.has(plan.estado)) return salida({});

  if (movimiento?.idOrden === plan.id && movimiento.destinoId === plan.destino && plan.formacion
      && (movimiento.tipo ?? 'tropas') === tipo
      && evidenciaDeLote(movimiento, orden, plan.formacion.observadoEn)
      && (movimiento.estado === 'salida' || movimiento.estado === 'llegada')
      && (plan.movimiento == null || plan.movimiento.referencia === movimiento.referencia)) {
    return salida({ estado: movimiento.estado === 'llegada' ? 'entregado' : 'en_traslado', movimiento });
  }
  if (plan.estado === 'en_traslado' || intentoPendiente) return salida({}, null, 'Verificar el movimiento pendiente en Milicia.');

  const formacion = plan.formacion ?? (finFormacion?.loteRef === plan.aceptacion.referencia
      && evidenciaDeLote(finFormacion, orden, plan.aceptacion.observadoEn)
    ? { referencia: finFormacion.referencia, observadoEn: finFormacion.observadoEn } : null);
  if (!formacion) return salida({}, null, naval ? 'Verificar que terminó el lote del Astillero.' : 'Verificar que terminó el lote del Cuartel.');
  const listo = { estado: 'pendiente_traslado', formacion };
  const seccion = inventario?.secciones?.[tipo];
  if (inventario?.account_id !== orden.cuentaId || inventario?.servidor !== orden.servidor || inventario?.jugador !== orden.jugador
      || !Array.isArray(seccion?.ciudades) || !instante(seccion.observed_at)
      || Date.parse(seccion.observed_at) < Date.parse(formacion.observadoEn)) {
    return salida(listo, null, 'Actualizar el inventario militar después del final del lote.');
  }
  const guarnicion = seccion.ciudades.find(c => c.id === orden.origenId && c.completa);
  if (!guarnicion || Object.entries(orden.unidades).some(([id, cantidad]) => (guarnicion.unidades[id] ?? 0) < cantidad)) {
    return salida(listo, null, naval ? 'Acreditar los barcos libres en el puerto de origen.' : 'Acreditar que los reclutas están en la guarnición del origen.');
  }
  const destino = ciudadObjetivo(plan, seccion, destinoNecesario);
  if (!destino) return salida(listo, null, naval ? 'Identificar el refuerzo solicitado o el grueso de la flota.'
    : 'Identificar el refuerzo solicitado o el grueso del ejército.');
  if (destino === orden.origenId) return salida({ ...listo, estado: 'incorporado', destino });
  const reservas = reservasPorCiudad?.[orden.origenId];
  if (!reservas || Object.entries(orden.unidades).some(([id, cantidad]) => !entero(reservas[id] ?? 0)
      || guarnicion.unidades[id] - (reservas[id] ?? 0) < cantidad)) {
    return salida({ ...listo, destino }, null, 'Comprobar el excedente sobre la guarnición reservada.');
  }
  return salida({ ...listo, destino }, { prioridad: plan.prioridad, module: MODULO, planId: plan.id,
    orden: { id: plan.id, servidor: orden.servidor, jugador: orden.jugador, origenId: orden.origenId,
      destinoId: destino, tipo, unidades: orden.unidades }, unidadesReservadas: reservas });
}

export function prepararTrasladoReclutas(vista, propuesta, { mercantesReservados = 0 } = {}) {
  return prepararTrasladoMilitar(vista, propuesta.orden, { mercantesReservados, unidadesReservadas: propuesta.unidadesReservadas });
}
