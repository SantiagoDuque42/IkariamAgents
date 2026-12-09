import { BLOQUE_CARGA, normalizar, normalizarRecursos, segundosDeRuta, instantePlanificado, normalizarPrevision } from "./recursos-mercantes.mjs";

/**
 * Presupuesta por orden de prioridad de la solicitud.
 * El origen descuenta sus reservas. El espacio procede de la previsión de SIMULADOR.
 */
export function planificarCarga(solicitud, { disponibleOrigen, espacioDestino, capacidadFlota, capacidadPorMercante = BLOQUE_CARGA } = {}) {
  const pedido = normalizarRecursos(solicitud, "la solicitud");
  const origen = normalizarRecursos(disponibleOrigen, "disponibilidad de origen");
  const destino = normalizarRecursos(espacioDestino, "espacio previsto de destino", true);
  if (!Number.isSafeInteger(capacidadFlota) || capacidadFlota < 0
      || !Number.isSafeInteger(capacidadPorMercante) || capacidadPorMercante < 1) {
    throw new Error("Indica la capacidad disponible de la flota");
  }
  const recursos = {};
  const pendientes = {};
  let restante = capacidadFlota;
  for (const [recurso, cantidad] of Object.entries(pedido)) {
    const maximo = Math.min(origen[recurso] ?? 0, destino[recurso] ?? 0, restante);
    const bloques = Math.min(Math.ceil(cantidad / capacidadPorMercante), Math.floor(maximo / capacidadPorMercante));
    const carga = bloques * capacidadPorMercante;
    if (carga > 0) recursos[recurso] = carga;
    if (cantidad > carga) pendientes[recurso] = cantidad - carga;
    restante -= carga;
  }
  return { recursos, pendientes, total: capacidadFlota - restante };
}
function normalizarOrigenes(origenes, destinoId) {
  if (!Array.isArray(origenes)) throw new Error("Indica los orígenes con una ruta y un excedente conocidos");
  const vistos = new Set();
  return origenes.map(origen => {
    const id = String(origen.id ?? "");
    if (!/^\d+$/.test(id) || id === destinoId || vistos.has(id)) {
      throw new Error("ID de origen repetido, inválido o igual al destino: " + id);
    }
    vistos.add(id);
    const isla = normalizar(origen.isla).replace(/^\[(.*)\]$/, "$1");
    if (!/^\d+:\d+$/.test(isla)) throw new Error("Indica las coordenadas de la isla de " + id);
    if (!Number.isFinite(origen.bienesPorMinuto) || origen.bienesPorMinuto <= 0) {
      throw new Error("Indica la velocidad combinada del puerto de " + id);
    }
    const viajeSegundos = segundosDeRuta(origen.viajeSegundos, "el viaje desde " + id);
    const trasLlegada = segundosDeRuta(origen.liberacion?.segundos ?? viajeSegundos, "la disponibilidad de " + id);
    const conservador = segundosDeRuta(
      origen.liberacion?.conservadorSegundos ?? Math.max(viajeSegundos, trasLlegada), "el margen de flota de " + id
    );
    if (conservador < trasLlegada) throw new Error("El margen de flota de " + id + " es inferior a la estimación");
    return {
      id,
      isla: isla.split(":").map(Number).join(":"),
      bienesPorMinuto: origen.bienesPorMinuto,
      viajeSegundos,
      trasLlegada,
      conservador,
      fuenteLiberacion: origen.liberacion?.fuente ?? "referencia de viaje",
      esperaSegundos: segundosDeRuta(origen.esperaSegundos ?? 0, "la espera de " + id),
      disponibleOrigen: normalizarRecursos(origen.disponibleOrigen, "excedente de " + id, true),
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

function cabeEnHitos(rutas, candidata, barcos, liberacion, hitos) {
  return hitos.every(hito => {
    const ocupados = rutas.reduce((total, ruta) => {
      if (ruta === candidata) return total + (liberacion >= hito.segundos ? barcos : 0);
      return total + (ruta.liberacionConservadora >= hito.segundos ? ruta.mercantes : 0);
    }, 0);
    return ocupados <= hito.maxOcupados;
  });
}

function asignarRutas(origenes, objetivos, contexto, pesos) {
  const rutas = origenes.map(origen => ({ ...origen, recursos: {}, total: 0, mercantes: 0 }));
  const porIsla = new Map();
  const cubierto = {};
  let mercantes = 0;
  let totalAsignado = 0;
  for (const [material, objetivo] of Object.entries(objetivos)) {
    let cantidad = 0;
    while (cantidad < objetivo && totalAsignado < contexto.cargaObjetivo) {
      let mejor;
      const tanda = Math.min(contexto.capacidadPorMercante, objetivo - cantidad, contexto.cargaObjetivo - totalAsignado);
      for (const ruta of rutas) {
        const libre = (ruta.disponibleOrigen[material] ?? 0) - (ruta.recursos[material] ?? 0);
        const huecoFlota = (ruta.mercantes + contexto.mercantesLibres - mercantes) * contexto.capacidadPorMercante - ruta.total;
        const huecoPlazo = Math.floor((contexto.hasta - ruta.esperaSegundos - ruta.viajeSegundos) * ruta.bienesPorMinuto / 60) - ruta.total;
        const carga = Math.min(tanda, libre, huecoFlota, huecoPlazo);
        if (carga <= 0) continue;
        const saldo = libre - carga;
        const total = ruta.total + carga;
        const barcos = Math.ceil(total / contexto.capacidadPorMercante);
        const adicionales = barcos - ruta.mercantes;
        if (mercantes + adicionales > contexto.mercantesLibres) continue;
        const cargaSegundos = Math.ceil(60 * total / ruta.bienesPorMinuto);
        const llegada = Math.max(contexto.desde, ruta.esperaSegundos + cargaSegundos + ruta.viajeSegundos);
        if (llegada > contexto.hasta) continue;
        const liberacion = llegada + ruta.trasLlegada;
        const liberacionConservadora = llegada + ruta.conservador;
        if (!cabeEnHitos(rutas, ruta, barcos, liberacionConservadora, contexto.hitos)) continue;
        const concentracion = ((porIsla.get(ruta.isla) ?? 0) + carga) / contexto.cargaObjetivo;
        const presionStock = objetivo / (objetivo + saldo);
        const coste = llegada + pesos.isla * concentracion + pesos.excedente * presionStock
          + pesos.ocupacion * liberacion;
        if (!mejor || carga > mejor.carga || (carga === mejor.carga && (coste < mejor.coste
            || (coste === mejor.coste && adicionales < mejor.adicionales)))) {
          mejor = { ruta, carga, total, barcos, adicionales, cargaSegundos, llegada, liberacion, liberacionConservadora, coste };
        }
      }
      if (!mejor) break;
      const { ruta, carga, total, barcos, adicionales, cargaSegundos, llegada, liberacion, liberacionConservadora } = mejor;
      ruta.recursos[material] = (ruta.recursos[material] ?? 0) + carga;
      Object.assign(ruta, { total, mercantes: barcos, cargaSegundos, llegada, liberacion, liberacionConservadora });
      porIsla.set(ruta.isla, (porIsla.get(ruta.isla) ?? 0) + carga);
      cantidad += carga;
      totalAsignado += carga;
      mercantes += adicionales;
    }
    if (cantidad) cubierto[material] = cantidad;
  }
  const activas = rutas.filter(ruta => ruta.total > 0);
  const total = activas.reduce((suma, ruta) => suma + ruta.total, 0);
  const ultima = activas.reduce((maxima, ruta) => Math.max(maxima, ruta.llegada), 0);
  const mercanteSegundos = activas.reduce((suma, ruta) => suma + ruta.mercantes * ruta.liberacion, 0);
  return { activas, cubierto, total, ultima, mercantes, porIsla, mercanteSegundos };
}

function costeDelPlan(plan, objetivos, pesos) {
  if (!plan.total) return 0;
  let ultimaPonderada = 0;
  for (const ruta of plan.activas) {
    let presion = 0;
    for (const [material, cantidad] of Object.entries(ruta.recursos)) {
      const saldo = ruta.disponibleOrigen[material] - cantidad;
      presion += cantidad / ruta.total * objetivos[material] / (objetivos[material] + saldo);
    }
    ultimaPonderada = Math.max(ultimaPonderada, ruta.llegada + pesos.excedente * presion);
  }
  const concentracion = [...plan.porIsla.values()]
    .reduce((suma, cantidad) => suma + (cantidad / plan.total) ** 2, 0);
  return ultimaPonderada + pesos.isla * concentracion + pesos.ocupacion * plan.mercanteSegundos / plan.mercantes;
}

/**
 * Compara lotes de mercantes que cargan en paralelo. Todos los orígenes
 * comparten una flota y un margen de recepción conservador de SIMULADOR.
 *
 * salida es la referencia prevista del lote. La previsión incluye { id,
 * destinoId, espacio, hastaEta, desdeEta? } y cubre el efecto conjunto de
 * todos los envíos desde desdeEta (por defecto, salida) hasta hastaEta.
 * Cada origen aporta { id, isla, bienesPorMinuto, viajeSegundos,
 * esperaSegundos?, disponibleOrigen }. disponibleOrigen descuenta reservas
 * y aplica los límites autorizados para esa ciudad. Los pesos se expresan
 * en segundos y la propuesta debe pasar después por el arbitraje común.
 * Un objetivoTotal limita un acopio que admite varios materiales alternativos.
 */
export function planificarEnviosParalelos(solicitud, {
  origenes, previsionDestino, salida, mercantesLibres, capacidadPorMercante,
  maximoAutorizado, objetivoTotal, hitosFlota = [], pesos: { excedente = 180, isla = 120, ocupacion = 0 } = {},
} = {}) {
  const pedido = normalizarRecursos(solicitud, "la solicitud");
  const prevision = normalizarPrevision(previsionDestino, {});
  const rutas = normalizarOrigenes(origenes, prevision.destinoId);
  const inicio = instantePlanificado(salida, "la salida de referencia");
  const desde = prevision.desdeEta === undefined ? 0
    : Math.max(0, Math.ceil((instantePlanificado(prevision.desdeEta, "el inicio de la previsión") - inicio) / 1000));
  const hasta = Math.floor((instantePlanificado(prevision.hastaEta, "el fin de la previsión") - inicio) / 1000);
  if (hasta < desde) throw new Error("La previsión de destino no cubre la ventana de llegadas");
  const capacidad = mercantesLibres * capacidadPorMercante;
  if (!Number.isSafeInteger(mercantesLibres) || mercantesLibres < 0
      || !Number.isSafeInteger(capacidadPorMercante) || capacidadPorMercante < 1
      || !Number.isSafeInteger(capacidad)) throw new Error("Indica la flota común disponible y su capacidad efectiva");
  if (![excedente, isla, ocupacion].every(peso => Number.isFinite(peso) && peso >= 0)) {
    throw new Error("Los pesos de planificación deben ser no negativos");
  }
  const limites = maximoAutorizado === undefined ? {}
    : normalizarRecursos(maximoAutorizado, "los máximos autorizados");
  const objetivos = Object.fromEntries(Object.entries(pedido).map(([recurso, cantidad]) => {
    const margen = Math.min(prevision.espacio[recurso] ?? 0, limites[recurso] ?? capacidad, capacidad);
    return [recurso, Math.min(margen, Math.ceil(cantidad / capacidadPorMercante) * capacidadPorMercante)];
  }));
  const topeConjunto = objetivoTotal === undefined ? capacidad
    : Math.ceil(segundosDeRuta(objetivoTotal, "el faltante de acopio") / capacidadPorMercante) * capacidadPorMercante;
  const cargaObjetivo = Math.min(capacidad, topeConjunto, Object.values(objetivos).reduce((suma, n) => suma + n, 0));
  const hitos = hitosFlota.map(hito => ({
    segundos: segundosDeRuta(hito.segundos, "el hito de flota"),
    maxOcupados: segundosDeRuta(hito.maxOcupados, "el máximo de mercantes ocupados en el hito"),
  }));
  const contexto = { mercantesLibres, capacidadPorMercante, cargaObjetivo, desde, hasta, hitos };
  const pesos = { excedente, isla, ocupacion };
  const sinPesos = { excedente: 0, isla: 0, ocupacion: 0 };
  const comparar = (a, b) => {
    if (objetivoTotal !== undefined && a.total !== b.total) return b.total - a.total;
    for (const material of Object.keys(pedido)) {
      const diferencia = (b.cubierto[material] ?? 0) - (a.cubierto[material] ?? 0);
      if (diferencia) return diferencia;
    }
    return costeDelPlan(a, objetivos, pesos) - costeDelPlan(b, objetivos, pesos)
      || a.ultima - b.ultima || a.mercanteSegundos - b.mercanteSegundos
      || a.mercantes - b.mercantes || a.activas.length - b.activas.length;
  };
  const directo = rutas.map(ruta => asignarRutas([ruta], objetivos, contexto, sinPesos))
    .sort(comparar)[0];
  const alternativas = [
    asignarRutas(rutas, objetivos, contexto, pesos),
    asignarRutas(rutas, objetivos, contexto, sinPesos),
  ];
  if (directo?.total) alternativas.push(directo);
  const plan = alternativas.sort(comparar)[0];
  const iso = segundos => new Date(inicio + segundos * 1000).toISOString();
  const pendientes = Object.fromEntries(Object.entries(pedido)
    .filter(([recurso, cantidad]) => cantidad > (plan.cubierto[recurso] ?? 0))
    .map(([recurso, cantidad]) => [recurso, cantidad - (plan.cubierto[recurso] ?? 0)]));
  const mismaCarga = directo?.total > 0 && Object.keys(pedido)
    .every(material => directo.cubierto[material] === plan.cubierto[material]);
  return {
    destinoId: prevision.destinoId,
    previsionDestino: prevision,
    salida: iso(0),
    recursos: plan.cubierto,
    pendientes,
    total: plan.total,
    mercantes: plan.mercantes,
    mercantesSinAsignar: mercantesLibres - plan.mercantes,
    mercanteMinutosEstimados: plan.mercanteSegundos / 60,
    llegadaUltimoEnvioEstimada: plan.total ? iso(plan.ultima) : null,
    llegadaCompletaEstimada: plan.total && !Object.keys(pendientes).length ? iso(plan.ultima) : null,
    envios: plan.activas.map(ruta => ({
      origen: ruta.id,
      destino: prevision.destinoId,
      isla: ruta.isla,
      recursos: ruta.recursos,
      total: ruta.total,
      maxMercantes: ruta.mercantes,
      capacidadPorMercante,
      cargaSegundos: ruta.cargaSegundos,
      viajeSegundos: ruta.viajeSegundos,
      salidaEstimada: iso(ruta.llegada - ruta.cargaSegundos - ruta.viajeSegundos),
      llegadaEstimada: iso(ruta.llegada),
      liberacionEstimada: iso(ruta.liberacion),
      liberacionConservadora: iso(ruta.liberacionConservadora),
      fuenteLiberacion: ruta.fuenteLiberacion,
    })),
    comparacionOrigenUnico: directo?.total ? {
      origen: directo.activas[0].id,
      recursos: directo.cubierto,
      llegadaEstimada: iso(directo.ultima),
      diferenciaSegundos: mismaCarga ? directo.ultima - plan.ultima : null,
      mercanteMinutosEstimados: directo.mercanteSegundos / 60,
    } : null,
  };
}
