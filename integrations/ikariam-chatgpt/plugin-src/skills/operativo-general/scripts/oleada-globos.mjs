const GLOBOS = 'bombardier';
const GIROCOPTEROS = 'gyrocopter';
const TROPAS_DE_FRENTE = new Set([
  'hoplite', 'spartan', 'steam-giant', 'swordsman', 'spearman', 'slinger', 'archer', 'sulphur-carabineer',
]);
export const DURACION_RONDA_SEGUNDOS = 900;

function entero(valor, min, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(valor) && valor >= min && valor <= max;
}

export function separarGlobos(modo, ejercito, girocopterosEscolta = 0) {
  if (modo !== 'land' || !(ejercito[GLOBOS] > 0)) return null;
  const { [GLOBOS]: globos, [GIROCOPTEROS]: girocopteros = 0, ...resto } = ejercito;
  if (!Object.values(ejercito).every((cantidad) => entero(cantidad, 0))
      || !entero(girocopterosEscolta, 0, girocopteros)) {
    throw new Error('Las cantidades de la oleada de globos deben corresponder al ejército disponible.');
  }
  const apertura = Object.fromEntries(Object.entries(resto).filter(([, cantidad]) => cantidad > 0));
  const refuerzo = { [GLOBOS]: globos };
  if (girocopteros > girocopterosEscolta) apertura[GIROCOPTEROS] = girocopteros - girocopterosEscolta;
  if (girocopterosEscolta) refuerzo[GIROCOPTEROS] = girocopterosEscolta;
  return { apertura, refuerzo };
}

export function prepararOleadasGlobos({
  modo, ejercito, ordenId, origenId, destinoId, girocopterosEscolta = 0, minimoGirocopterosApertura,
}) {
  const oleadas = separarGlobos(modo, ejercito, girocopterosEscolta);
  if (!oleadas) return null;
  if (typeof ordenId !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,117}$/.test(ordenId)
      || ![origenId, destinoId].every((id) => typeof id === 'string' && /^\d+$/.test(id))
      || origenId === destinoId) {
    throw new Error('Las oleadas requieren una orden estable y los IDs de origen y destino.');
  }
  if (!Object.keys(oleadas.apertura).some((unidad) => TROPAS_DE_FRENTE.has(unidad))) {
    throw new Error('La apertura necesita tropas capaces de mantener el frente.');
  }
  if ((girocopterosEscolta > 0 || minimoGirocopterosApertura != null)
      && !entero(minimoGirocopterosApertura, 0, oleadas.apertura[GIROCOPTEROS] ?? 0)) {
    throw new Error('Verifica la cobertura aérea de apertura antes de asignar escolta a los globos.');
  }
  const ruta = { origenId, destinoId };
  return {
    apertura: { ...ruta, clave: ordenId + ':apertura', ejercito: oleadas.apertura },
    refuerzo: { ...ruta, clave: ordenId + ':globos', ejercito: oleadas.refuerzo },
  };
}

function fecha(valor) {
  if (typeof valor !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(valor)) return NaN;
  return Date.parse(valor);
}

const iso = (milisegundos) => new Date(milisegundos).toISOString();

export function calcularVentanaGlobos({
  ahora, proximaRondaEn, viajeSegundos, proximaRonda = 2,
  rondaObjetivo = 2, rondaMaxima = rondaObjetivo,
  duracionRondaSegundos = DURACION_RONDA_SEGUNDOS, margenSegundos = 5,
}) {
  const presente = fecha(ahora);
  const siguiente = fecha(proximaRondaEn);
  if (!Number.isFinite(presente) || !Number.isFinite(siguiente) || siguiente <= presente
      || !entero(viajeSegundos, 0)
      || !entero(proximaRonda, 2, 70) || !entero(rondaObjetivo, 2, 70)
      || !entero(rondaMaxima, rondaObjetivo, 70)
      || !entero(duracionRondaSegundos, 1)
      || !entero(margenSegundos, 1) || 2 * margenSegundos >= duracionRondaSegundos) {
    throw new Error('La ventana de refuerzo requiere un reloj futuro, tiempos válidos y un intervalo de rondas.');
  }
  const duracion = duracionRondaSegundos * 1000;
  const viaje = viajeSegundos * 1000;
  const margen = margenSegundos * 1000;
  for (let ronda = Math.max(proximaRonda, rondaObjetivo); ronda <= rondaMaxima; ronda++) {
    const resuelveRonda = siguiente + (ronda - proximaRonda) * duracion;
    const salidaDesde = resuelveRonda - duracion + margen - viaje;
    const salidaHasta = resuelveRonda - margen - viaje;
    if (presente > salidaHasta) continue;
    const salida = Math.max(presente, salidaDesde);
    return {
      estado: salida === presente ? 'lista' : 'esperar',
      ronda,
      salidaEn: iso(salida),
      salidaHasta: iso(salidaHasta),
      llegadaEn: iso(salida + viaje),
    };
  }
  return { estado: 'ventana_perdida' };
}

function mismaRuta(a, b) {
  return a?.origenId === b.origenId && a?.destinoId === b.destinoId;
}

function mismoEjercito(a, b) {
  const unidades = Object.entries(a ?? {}).filter(([, cantidad]) => cantidad !== 0);
  return unidades.length === Object.keys(b).length && unidades.every(([id, cantidad]) => b[id] === cantidad);
}

export function evaluarOleadaGlobos({
  plan, ahora, movimientoApertura, intentoRefuerzo, cotizacion, combate,
  rondaObjetivo = 2, rondaMaxima = rondaObjetivo,
  duracionRondaSegundos = DURACION_RONDA_SEGUNDOS, margenSegundos = 5,
}) {
  if (intentoRefuerzo?.clave === plan.refuerzo.clave) {
    if (intentoRefuerzo.status === 'confirmed') return { estado: 'refuerzo_confirmado' };
    if (['dispatch_pending', 'manual_pending', 'issued', 'unknown'].includes(intentoRefuerzo.status)) {
      return { estado: 'conciliar_refuerzo' };
    }
    return { estado: 'replanificar_refuerzo' };
  }
  if (!movimientoApertura?.id || movimientoApertura.clave !== plan.apertura.clave
      || !mismaRuta(movimientoApertura, plan.apertura)
      || !mismoEjercito(movimientoApertura.ejercito, plan.apertura.ejercito)) {
    return { estado: 'pendiente_apertura' };
  }
  if (combate && (combate.destinoId !== plan.apertura.destinoId
      || combate.movimientoAperturaId !== movimientoApertura.id)) return { estado: 'revisar_combate' };
  if (combate?.estado === 'terminado' || movimientoApertura.estado === 'retirado') {
    return { estado: 'combate_terminado' };
  }
  if (!mismaRuta(cotizacion, plan.refuerzo) || !mismoEjercito(cotizacion.ejercito, plan.refuerzo.ejercito)
      || !entero(cotizacion.viajeSegundos, 0)) return { estado: 'revisar_formulario' };

  const presente = fecha(ahora);
  const llegada = fecha(movimientoApertura.llegadaEn);
  let reloj;
  if (combate?.estado === 'activo' && entero(combate.proximaRonda, 2, 70)
      && fecha(combate.proximaRondaEn) > presente) {
    reloj = { proximaRonda: combate.proximaRonda, proximaRondaEn: combate.proximaRondaEn };
  } else if (!combate && ['en_carga', 'en_camino'].includes(movimientoApertura.estado) && llegada > presente) {
    reloj = { proximaRonda: 2, proximaRondaEn: iso(llegada + duracionRondaSegundos * 1000) };
  } else {
    return { estado: 'revisar_combate' };
  }
  return calcularVentanaGlobos({
    ahora, ...reloj, viajeSegundos: cotizacion.viajeSegundos,
    rondaObjetivo, rondaMaxima, duracionRondaSegundos, margenSegundos,
  });
}
