import { continuarRepartoMercante, repartirMercantes } from "./reparto-mercantes.mjs";
import { normalizarRecursos, segundosDeRuta, instantePlanificado, normalizarPrevision, identificadorMercante, mismoAmbito } from "./recursos-mercantes.mjs";
import { planificarEnviosParalelos } from "./rutas-mercantes.mjs";
import { intervaloMercante, estimarLiberacionMercante } from "./movimientos-mercantes.mjs";

function descontarMateriales(saldo, comprometido = {}) {
  return Object.fromEntries(Object.entries(saldo).map(([recurso, cantidad]) =>
    [recurso, Math.max(0, cantidad - (comprometido[recurso] ?? 0))]));
}

function sumarMateriales(porCiudad, ciudad, recursos) {
  const suma = porCiudad.get(ciudad) ?? {};
  for (const [recurso, cantidad] of Object.entries(recursos)) {
    suma[recurso] = (suma[recurso] ?? 0) + cantidad;
  }
  porCiudad.set(ciudad, suma);
}

/**
 * Convierte un corte de acopio en una necesidad del presupuesto común.
 * El saldo en tránsito debe estar deduplicado por movimiento antes de sumar.
 */
export function crearNecesidadAcopioMercader({
  enabled, cityId, intake, prioridad, peso, maximoPorMaterial, previsionDestino, origenes,
} = {}) {
  if (enabled !== true) return null;
  const objetivo = segundosDeRuta(intake?.target, "la meta de acopio");
  const saldo = segundosDeRuta(intake?.gathered, "el saldo utilizable de acopio");
  const entrante = segundosDeRuta(intake?.inbound, "el acopio en tránsito");
  const faltante = Math.max(0, objetivo - saldo - entrante);
  if (faltante === 0) return null;

  const id = identificadorMercante(cityId, "la ciudad del Mercader");
  const prevision = normalizarPrevision(previsionDestino, {});
  if (prevision.destinoId !== id) throw new Error("La previsión de recepción pertenece a otra ciudad");
  const limites = normalizarRecursos(maximoPorMaterial, "el máximo de acopio por material");
  const solicitud = Object.fromEntries(Object.entries(limites)
    .filter(([, cantidad]) => cantidad > 0)
    .map(([material, cantidad]) => [material, Math.min(cantidad, faltante)]));
  return {
    id: "acopio-mercader-" + id,
    prioridad,
    peso,
    solicitud,
    objetivoTotal: faltante,
    maximoAutorizado: limites,
    origenes,
    previsionDestino: prevision,
    pesos: { ocupacion: 0.6 },
  };
}

/**
 * Las necesidades son incrementales. Las misiones de otros módulos reciben
 * cuotas en el mismo reparto y reservan flota hasta su liberación conservadora.
 */
export function planificarTurnoMercante({
  cuentaId, mundo, salida, mercantesLibres, capacidadPorMercante, necesidades = [],
  compromisosFlota = [], recibos = [], pesos = {}, misionesFlota = [], cuotasPendientes,
} = {}) {
  identificadorMercante(cuentaId, "la cuenta");
  identificadorMercante(mundo, "el servidor");
  const inicio = instantePlanificado(salida, "el corte de flota");
  segundosDeRuta(mercantesLibres, "los mercantes libres del corte");
  if (!Number.isSafeInteger(capacidadPorMercante) || capacidadPorMercante < 1) {
    throw new Error("Indica la capacidad efectiva por mercante");
  }
  const hitos = compromisosFlota.map(hito => ({
    id: identificadorMercante(hito.id, "el compromiso de flota"),
    hora: instantePlanificado(hito.hora, "la hora del compromiso"),
    requiere: segundosDeRuta(hito.mercantes, "los mercantes del compromiso"),
    disponibles: segundosDeRuta(hito.disponiblesSinLote ?? mercantesLibres, "la flota prevista sin el lote"),
  }));
  if (new Set(hitos.map(hito => hito.hora)).size !== hitos.length || hitos.some(hito => hito.hora < inicio)) {
    throw new Error("Proporciona un presupuesto acumulado por hito de flota vigente");
  }
  const agenda = necesidades.map(item => {
    const prioridad = segundosDeRuta(item.prioridad ?? 0, "la prioridad de la necesidad");
    const plazo = item.plazo ? instantePlanificado(item.plazo, "el plazo útil") : Infinity;
    return {
      ...item, id: identificadorMercante(item.id, "la necesidad"), prioridad, plazo,
      peso: item.peso ?? 1 / (1 + prioridad),
      solicitud: normalizarRecursos(item.solicitud, "la necesidad"),
    };
  });
  const externas = misionesFlota.map(mision => ({
    ...mision,
    id: identificadorMercante(mision.id, "la misión de flota"),
    prioridad: mision.prioridad ?? 0,
    plazo: mision.plazo == null ? Infinity : instantePlanificado(mision.plazo, "el plazo de la misión"),
    hasta: mision.liberacionConservadora == null ? Infinity
      : instantePlanificado(mision.liberacionConservadora, "la liberación de la misión"),
  }));
  const orden = [...agenda, ...externas.map(mision => ({ ...mision, externa: true }))]
    .sort((a, b) => Number(Boolean(b.prioridadBarbaros)) - Number(Boolean(a.prioridadBarbaros))
      || b.peso - a.peso || a.plazo - b.plazo || a.prioridad - b.prioridad || a.id.localeCompare(b.id));
  const misiones = [
    ...agenda.map(({ id, peso, prioridad, plazo, maximoMercantes }) => ({
      id, peso, prioridad, maximo: maximoMercantes ?? mercantesLibres,
      plazo: Number.isFinite(plazo) ? new Date(plazo).toISOString() : null,
    })),
    ...externas.map(({ id, peso, minimo, maximo, prioridad, plazo, prioridadBarbaros }) => ({
      id, peso, minimo, maximo, prioridad, prioridadBarbaros,
      plazo: Number.isFinite(plazo) ? new Date(plazo).toISOString() : null,
    })),
  ];
  while (true) {
    const cuotas = cuotasPendientes === undefined ? repartirMercantes(mercantesLibres, misiones).cuotas
      : continuarRepartoMercante(mercantesLibres, misiones, cuotasPendientes);
    const plan = simularTurnoMercante({ cuentaId, mundo, salida, inicio, mercantesLibres, capacidadPorMercante,
      orden, cuotas, hitos, recibos, pesos });
    const utilizados = new Map([
      ...plan.necesidades.map(({ id, mercantes }) => [id, mercantes ?? 0]),
      ...plan.otrasMisiones.map(({ id, mercantes }) => [id, mercantes]),
    ]);
    const redistribuir = misiones.filter(({ id }) => (utilizados.get(id) ?? 0) < cuotas[id]);
    if (!redistribuir.length) return {
      ...plan,
      reparto: misiones.map(({ id, peso, prioridadBarbaros }) => ({
        id, peso, mercantes: cuotas[id], ...(prioridadBarbaros ? { prioridadBarbaros } : {}),
      })),
    };
    for (const mision of redistribuir) {
      mision.maximo = utilizados.get(mision.id) ?? 0;
      if (mision.maximo === 0) mision.minimo = 0;
    }
  }
}

function simularTurnoMercante({
  cuentaId, mundo, salida, inicio, mercantesLibres, capacidadPorMercante, orden, cuotas, hitos, recibos, pesos,
}) {
  const despachos = [];
  const planNecesidades = [];
  const otrasMisiones = [];
  const salidas = new Map();
  const entradas = new Map();
  const puertoListo = new Map();
  const revisar = new Set();
  let restantes = mercantesLibres;
  const ocupadosEn = hora => despachos.reduce((total, envio) => total
    + (Date.parse(envio.liberacionConservadora) >= hora ? envio.maxMercantes : 0), 0)
    + otrasMisiones.reduce((total, mision) => total + (mision.hasta >= hora ? mision.mercantes : 0), 0);

  for (const item of orden) {
    if (item.externa) {
      const margen = Math.min(restantes, ...hitos.filter((hito) => item.hasta >= hito.hora)
        .map((hito) => Math.max(0, hito.disponibles - hito.requiere - ocupadosEn(hito.hora))));
      const posibles = item.hasta >= inicio && item.plazo >= inicio ? Math.min(cuotas[item.id], margen) : 0;
      const mercantes = posibles >= (item.minimo ?? 0) ? posibles : 0;
      otrasMisiones.push({ id: item.id, mercantes, hasta: item.hasta });
      restantes -= mercantes;
      continue;
    }
    const { destinoId, espacio, ...prevision } = normalizarPrevision(item.previsionDestino, {});
    const hasta = Math.min(instantePlanificado(prevision.hastaEta, "el fin de la previsión"), item.plazo);
    const desde = prevision.desdeEta === undefined ? inicio : instantePlanificado(prevision.desdeEta, "el inicio de la previsión");
    const objetivo = {
      id: item.id, destinoId, solicitud: item.solicitud, prioridad: item.prioridad, peso: item.peso,
      plazo: Number.isFinite(item.plazo) ? new Date(item.plazo).toISOString() : null,
    };
    const resumenPendiente = recursos => item.objetivoTotal === undefined ? {} : {
      objetivoTotal: item.objetivoTotal,
      pendienteTotal: Math.max(0, item.objetivoTotal - Object.values(recursos).reduce((total, cantidad) => total + cantidad, 0)),
    };
    if (hasta < Math.max(inicio, desde)) {
      planNecesidades.push({ ...objetivo, pendientes: item.solicitud, ...resumenPendiente({}), motivo: "fuera_de_plazo" });
      continue;
    }
    if (!cuotas[item.id]) {
      planNecesidades.push({ ...objetivo, pendientes: item.solicitud, ...resumenPendiente({}), motivo: "sin_cuota" });
      continue;
    }
    const previsionDestino = {
      ...prevision, destinoId, hastaEta: new Date(hasta).toISOString(),
      espacio: descontarMateriales(espacio, entradas.get(destinoId)),
    };
    const origenes = item.origenes.map(origen => ({
      ...origen,
      esperaSegundos: Math.max(origen.esperaSegundos ?? 0, puertoListo.get(String(origen.id)) ?? 0),
      disponibleOrigen: descontarMateriales(
        normalizarRecursos(origen.disponibleOrigen, "excedente de origen", true), salidas.get(String(origen.id))
      ),
      liberacion: estimarLiberacionMercante({
        cuentaId, mundo, modalidad: "propio", origenId: origen.id, destinoId,
        referenciaSegundos: origen.referenciaLiberacionSegundos ?? origen.viajeSegundos,
        reglaActiva: origen.reglaLiberacionActiva,
      }, recibos),
    }));
    const lote = planificarEnviosParalelos(item.solicitud, {
      origenes, previsionDestino, salida, mercantesLibres: Math.min(restantes, cuotas[item.id]), capacidadPorMercante,
      maximoAutorizado: item.maximoAutorizado, objetivoTotal: item.objetivoTotal,
      pesos: { ocupacion: 0.15, isla: 240, ...pesos, ...item.pesos },
      hitosFlota: hitos.map(hito => ({
        segundos: Math.floor((hito.hora - inicio) / 1000),
        maxOcupados: Math.max(0, hito.disponibles - hito.requiere - ocupadosEn(hito.hora)),
      })),
    });
    restantes -= lote.mercantes;
    sumarMateriales(entradas, destinoId, lote.recursos);
    for (const envio of lote.envios) {
      sumarMateriales(salidas, envio.origen, envio.recursos);
      puertoListo.set(envio.origen, (Date.parse(envio.llegadaEstimada) - inicio) / 1000 - envio.viajeSegundos);
      const { candidatoSegundos, segundos } = origenes.find(origen => String(origen.id) === envio.origen).liberacion;
      const revisarEn = new Date(Date.parse(envio.llegadaEstimada) + (candidatoSegundos ?? segundos) * 1000).toISOString();
      revisar.add(revisarEn);
      despachos.push({ ...envio, necesidadId: item.id, previsionDestino, revisarFlotaEn: revisarEn });
    }
    const { envios, ...resumen } = lote;
    planNecesidades.push({ ...objetivo, ...resumen, ...resumenPendiente(lote.recursos) });
  }
  return {
    cuentaId, mundo, salida, capacidadPorMercante,
    mercantesLibres, mercantesAsignados: mercantesLibres - restantes, mercantesSinAsignar: restantes,
    envios: despachos, necesidades: planNecesidades,
    otrasMisiones: otrasMisiones.map(({ id, mercantes, hasta }) => ({
      id, mercantes, liberacionConservadora: Number.isFinite(hasta) ? new Date(hasta).toISOString() : null,
    })),
    revisionesFlotaSugeridas: [...revisar].sort(),
    compromisosFlota: hitos.map(hito => ({
      id: hito.id, hora: new Date(hito.hora).toISOString(),
      mercantesRequeridos: hito.requiere,
      margenPrevisto: hito.disponibles - hito.requiere - ocupadosEn(hito.hora),
    })),
  };
}

/** Compara entregas probadas con plazos y acota la reutilización observada. */
export function medirTurnoMercante(plan, {
  recibos = [], cierre, mercantesIniciales, mercantesFinales, altasMercantes = 0,
} = {}) {
  const inicio = instantePlanificado(plan.salida, "la apertura del turno");
  const fin = instantePlanificado(cierre, "el cierre del turno");
  if (fin < inicio) throw new Error("El cierre precede a la apertura del turno");
  for (const cifra of [mercantesIniciales, mercantesFinales, altasMercantes]) {
    segundosDeRuta(cifra, "el recuento de mercantes");
  }
  const unicos = new Map();
  for (const recibo of recibos) {
    if (mismoAmbito(plan, recibo) && recibo.movimientoId) unicos.set(recibo.movimientoId, recibo);
  }
  const registros = [...unicos.values()];
  const mercantesDespachados = registros.filter(recibo => {
    const hora = Date.parse(recibo.hitos?.salida?.hora);
    return hora >= inicio && hora <= fin;
  }).reduce((suma, recibo) => suma + recibo.mercantes, 0);
  const necesidades = plan.necesidades.filter(item => item.plazo).map(item => {
    const plazo = Math.min(Date.parse(item.plazo), fin);
    const material = new Map();
    for (const recibo of registros) {
      if (recibo.necesidadId === item.id && recibo.destinoId === item.destinoId && recibo.hitos?.llegada
          && intervaloMercante(recibo.hitos.llegada)[1] <= plazo) sumarMateriales(material, item.destinoId, recibo.recursos);
    }
    const entregado = material.get(item.destinoId) ?? {};
    const faltante = descontarMateriales(item.solicitud, entregado);
    const cubiertaATiempo = Object.values(faltante).every(n => !n);
    return { id: item.id, plazo: item.plazo, entregado, faltante, cubiertaATiempo, plazoVencido: Date.parse(item.plazo) <= fin };
  });
  return {
    mercantesIniciales, mercantesFinales, mercantesDespachados,
    mercantesReutilizadosMinimo: Math.max(0, mercantesDespachados - mercantesIniciales - altasMercantes),
    necesidadesCubiertasATiempo: necesidades.filter(item => item.cubiertaATiempo).length,
    necesidadesConPlazo: necesidades.length, necesidades,
  };
}
