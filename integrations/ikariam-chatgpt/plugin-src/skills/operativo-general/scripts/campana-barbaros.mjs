import { leerInventarioMilitar } from './inventario-militar.mjs';
import { prepararTrasladoMilitar } from './traslado-militar.mjs';
import { leerPuebloBarbaro, planificarFarmeoBarbaros, prepararFarmeoBarbaros } from './farmeo-barbaros.mjs';

const RECURSOS = { wood: 'madera', wine: 'vino', marble: 'marmol', crystal: 'cristal', sulfur: 'azufre' };
const DATOS_TURNO = ['evidence', 'defeated_level', 'combat', 'available_ships', 'fleet_total',
  'merchant_capacity', 'warehouse_space'];
const claves = mapa => Object.keys(mapa ?? {});
const inventarioValido = mapa => mapa && typeof mapa === 'object' && !Array.isArray(mapa)
  && Object.values(mapa).every(n => Number.isSafeInteger(n) && n >= 0);

function restar(tropas, reservas) {
  return Object.fromEntries(Object.entries(tropas).flatMap(([id, cantidad]) => {
    const libres = cantidad - (reservas[id] ?? 0);
    return libres > 0 ? [[id, libres]] : [];
  }));
}

function contar(tropas, adicionales) {
  for (const [id, cantidad] of Object.entries(adicionales)) tropas[id] = (tropas[id] ?? 0) + cantidad;
}

function recortar(tropas, limite) {
  return Object.fromEntries(Object.entries(tropas).flatMap(([id, cantidad]) => {
    const n = Math.min(cantidad, limite[id] ?? 0);
    return n > 0 ? [[id, n]] : [];
  }));
}

function cupoDonante({ ciudad, saldo, protegidas, guarnicionesLocales, cesionesAutorizadas, destinoId, nivel }) {
  if (ciudad === destinoId || !claves(saldo).length) return {};
  const guarnicion = guarnicionesLocales[ciudad];
  const reservaLocal = guarnicion?.referencia && inventarioValido(guarnicion.tropas) && claves(guarnicion.tropas).length
    ? guarnicion.tropas : null;
  const cesion = cesionesAutorizadas.find(c => c.origenId === ciudad && c.destinoId === destinoId
    && Number.isSafeInteger(c.hastaNivel) && nivel <= c.hastaNivel && c.referencia
    && inventarioValido(c.unidades) && inventarioValido(c.minimoEnOrigen)
    && claves(c.unidades).every(id => Object.hasOwn(c.minimoEnOrigen, id)));
  if (protegidas.has(ciudad) && !reservaLocal && !cesion) return {};
  const libres = restar(saldo, reservaLocal ?? {});
  if (!cesion) return libres;
  const trasMinimo = restar(saldo, cesion.minimoEnOrigen);
  return recortar(recortar(cesion.unidades, libres), trasMinimo);
}

/**
 * Prueba la siguiente aldea local después de una cesión y, si hace falta,
 * busca una alternativa con todas las tropas libres. No abre un formulario.
 */
export async function calcularReservaLocalBarbara({
  pueblo, disponibles, cesion = {}, catalogo, simularBatalla, taller, referencia,
}) {
  if (!Number.isInteger(pueblo?.nivel) || pueblo.guarnicion?.pendientes?.length !== 0
      || !Number.isSafeInteger(pueblo.guarnicion.muralla) || !Array.isArray(catalogo)
      || !inventarioValido(disponibles) || !inventarioValido(cesion) || !referencia) {
    return { estado: 'pendiente_lectura' };
  }
  const ficha = { mercantes: 0, unidades: catalogo.filter(u => disponibles[u.id] > 0)
    .map(u => ({ nombre: u.name, id: u.id, disponible: disponibles[u.id] })) };
  const saldos = [restar(disponibles, cesion)];
  if (claves(cesion).length) saldos.push(disponibles);
  for (const tropasAsignadas of saldos) {
    const plan = await planificarFarmeoBarbaros({ ...pueblo, materiales: 0 }, ficha, {
      catalogo, simularBatalla, taller, tropasAsignadas,
      formacion: { gigantesEnFrente: true, llenarFlancos: true },
    });
    if (plan.tropas) return { estado: 'calculada', tropas: plan.tropas, nivel: pueblo.nivel, referencia, bajas: plan.bajas };
  }
  return { estado: 'ejercito_insuficiente', nivel: pueblo.nivel, referencia };
}

function registrarMovimientos(movimientos, activas) {
  const porId = new Map(activas.map(campana => [campana.id, campana]));
  const verificados = new Map();
  for (const movimiento of movimientos) {
    const campana = porId.get(movimiento.campanaId);
    if (!campana || movimiento.destinoId !== campana.baseCityId
      || !movimiento.referencia || !movimiento.origenId || !claves(movimiento.tropas).length
      || !['en_transito', 'por_conciliar'].includes(movimiento.estado)) continue;
    const unidades = Object.entries(movimiento.tropas).sort();
    if (unidades.some(([, cantidad]) => !Number.isSafeInteger(cantidad) || cantidad <= 0)) {
      throw new Error('El movimiento militar contiene cantidades sin verificar.');
    }
    const clave = JSON.stringify([movimiento.origenId, movimiento.destinoId, movimiento.campanaId, unidades]);
    const anterior = verificados.get(movimiento.referencia);
    if (anterior && anterior.clave !== clave) throw new Error('Hay referencias militares con efectos incompatibles.');
    if (!anterior || movimiento.estado === 'en_transito') {
      verificados.set(movimiento.referencia, { ...movimiento, clave });
    }
  }
  return [...verificados.values()];
}

function leerObservacion(pueblo, datos) {
  const nivel = pueblo.nivel ?? datos.defeated_level;
  if (!Number.isInteger(nivel)) return null;
  const observacion = { level: nivel, observed_at: pueblo.observadoEn, attackable: pueblo.atacable };
  for (const key of DATOS_TURNO) if (datos[key] != null) observacion[key] = datos[key];
  if (pueblo.guarnicion?.pendientes?.length === 0) {
    observacion.defenders = pueblo.guarnicion.tropas;
    observacion.wall_level = pueblo.guarnicion.muralla;
  }
  if (pueblo.botin) {
    observacion.loot = Object.fromEntries(Object.entries(RECURSOS)
      .filter(([, nombre]) => Object.hasOwn(pueblo.botin, nombre))
      .map(([id, nombre]) => [id, pueblo.botin[nombre]]));
  }
  return observacion;
}

function accionTraslado(lote, campana, orden, cuenta, unidadesReservadas) {
  return {
    tipo: 'traslado', campanaId: campana.id, isla: campana.islandKey, refuerzoId: orden.id,
    mercantesEstimados: lote.estimatedShips, viajeEstimado: lote.travelSeconds,
    unidadesReservadas,
    orden: { servidor: cuenta.servidor, jugador: cuenta.jugador, origenId: lote.originCityId,
      destinoId: campana.baseCityId, tipo: 'tropas', unidades: lote.troops },
  };
}

/**
 * Recoge una vez el inventario del turno y calcula las propuestas por isla.
 * Las cantidades propuestas se descuentan del saldo disponible para las
 * campañas siguientes. ARBITRAJE resuelve los compromisos de cada propuesta.
 */
export async function planificarTurnoBarbaros({
  cuenta, campanas, vistaInventario, catalogo, registrarInventario, reservasPorCiudad,
  movimientos = [], basesProtegidas = [], saqueosPendientes = [], viajes = {},
  guarnicionesLocales = {}, cesionesAutorizadas = [],
  tab, leerAldea, datosDeTurno, evaluar,
}) {
  const activas = [...new Map(campanas.filter(campana => campana.status === 'active')
    .map(campana => [campana.islandKey, campana])).values()];
  if (!activas.length) return { inventario: null, planes: [] };
  const consultar = leerAldea ?? (campana => leerPuebloBarbaro(tab, { origen: campana.baseCityId, cuenta: cuenta.jugador }));
  const inventario = await leerInventarioMilitar(vistaInventario, { cuenta, catalogo, registrar: registrarInventario });
  const protegidas = new Set([...basesProtegidas, ...activas.map(campana => campana.baseCityId)]);
  const locales = { ...guarnicionesLocales };
  const presentes = new Map(inventario.secciones.tropas.ciudades.map(({ id, unidades }) => [id, unidades]));
  const saldos = new Map(inventario.secciones.tropas.ciudades.flatMap(ciudad => {
    const reserva = reservasPorCiudad?.[ciudad.id];
    if (!inventarioValido(reserva)) return [];
    return [[ciudad.id, restar(ciudad.unidades, reserva)]];
  }));
  const vigentes = registrarMovimientos(movimientos, activas);
  for (const movimiento of vigentes) {
    if (movimiento.estado === 'por_conciliar' && saldos.has(movimiento.origenId)) {
      saldos.set(movimiento.origenId, restar(saldos.get(movimiento.origenId), movimiento.tropas));
    }
  }

  const planes = [];
  for (const activa of activas) {
    try {
      const pueblo = await consultar(activa);
      if (pueblo.coords !== activa.islandKey || pueblo.servidor !== cuenta.servidor || pueblo.cuenta !== cuenta.jugador) {
        throw new Error('La aldea observada no corresponde a la cuenta e isla de la campaña.');
      }
      const observacion = leerObservacion(pueblo, await datosDeTurno(activa, pueblo));
      if (!observacion) {
        planes.push({ id: activa.id, estado: 'pendiente_nivel', transferencias: [], saqueo: null });
        continue;
      }
      observacion.donors = [...saldos].flatMap(([city_id, saldo]) => {
        const army = cupoDonante({ ciudad: city_id, saldo, protegidas, guarnicionesLocales: locales,
          cesionesAutorizadas, destinoId: activa.baseCityId, nivel: observacion.level });
        return claves(army).length ? [{ city_id, army, travel_seconds: viajes[activa.baseCityId]?.[city_id] }] : [];
      });
      if (saldos.has(activa.baseCityId)) observacion.base_army = saldos.get(activa.baseCityId);
      observacion.incoming_army = {};
      const porConciliar = {};
      for (const movimiento of vigentes) if (movimiento.campanaId === activa.id) {
        contar(movimiento.estado === 'en_transito' ? observacion.incoming_army : porConciliar, movimiento.tropas);
      }

      const { campaign: campana } = await evaluar({ account_id: cuenta.account_id, island_key: activa.islandKey, observation: observacion });
      if (campana?.id !== activa.id || campana.baseCityId !== activa.baseCityId || campana.islandKey !== activa.islandKey) {
        throw new Error('La evaluación no corresponde a la campaña actual.');
      }
      const orden = campana.order;
      const cupos = new Map(observacion.donors.map(({ city_id, army }) => [city_id, army]));
      let faltantes = restar(orden?.units ?? {}, porConciliar);
      const transferencias = (orden?.transfers ?? []).flatMap(lote => {
        const cupo = cupos.get(lote.originCityId);
        if (!cupo || lote.baseCityId !== campana.baseCityId || !inventarioValido(lote.troops)
            || !claves(lote.troops).length || claves(restar(lote.troops, cupo)).length) {
          throw new Error('El refuerzo propuesto excede el inventario libre del donante.');
        }
        const tropas = recortar(lote.troops, faltantes);
        if (!claves(tropas).length) return [];
        const unidadesReservadas = restar(presentes.get(lote.originCityId), cupo);
        cupos.set(lote.originCityId, restar(cupo, tropas));
        faltantes = restar(faltantes, tropas);
        const parcial = claves(restar(lote.troops, tropas)).length > 0;
        return [accionTraslado({ ...lote, troops: tropas, estimatedShips: parcial ? null : lote.estimatedShips },
          campana, orden, cuenta, unidadesReservadas)];
      });
      for (const transferencia of transferencias) {
        const orden = transferencia.orden;
        saldos.set(orden.origenId, restar(saldos.get(orden.origenId), orden.unidades));
      }
      const raid = campana.raid;
      const localidadLibre = !saqueosPendientes.includes(campana.id);
      const saqueo = localidadLibre && ['candidate', 'partial_candidate'].includes(raid?.status)
        && raid.readyThrough === campana.stage?.to && raid.army && observacion.base_army
        && !claves(restar(raid.army, observacion.base_army)).length
        ? { tipo: 'saqueo', campanaId: campana.id, baseCityId: campana.baseCityId, nivel: campana.level,
          isla: campana.islandKey, cuenta: cuenta.jugador, tropas: raid.army,
          mercantes: raid.status === 'partial_candidate' ? Math.ceil(raid.fleet.lootInOneTrip / (observacion.merchant_capacity ?? 500))
            : raid.fleet.required,
          limiteBotin: raid.status === 'partial_candidate' ? raid.fleet.lootInOneTrip : null }
        : null;
      if (saqueo) {
        const anterior = locales[activa.baseCityId]?.tropas ?? {};
        const tropas = { ...anterior };
        for (const [id, cantidad] of Object.entries(saqueo.tropas)) tropas[id] = Math.max(tropas[id] ?? 0, cantidad);
        locales[activa.baseCityId] = { tropas, referencia: pueblo.observadoEn };
      }
      planes.push({ id: campana.id, estado: campana.status === 'done' ? 'done' : saqueo ? 'saqueo_elegible'
        : localidadLibre ? raid?.status ?? 'pendiente' : 'saqueo_por_conciliar', transferencias, saqueo,
        faltantes, tropasPorConciliar: porConciliar });
    } catch (error) {
      planes.push({ id: activa.id, estado: 'pendiente', transferencias: [], saqueo: null, motivo: error.message });
    }
  }
  return { inventario, planes };
}

/**
 * Prepara únicamente la propuesta elegida con el presupuesto actual.
 * EXECUTOR confirma el formulario y concilia el movimiento.
 */
export async function prepararAccionBarbaros(propuesta, {
  tab, vistaTraslado, idAccion, mercantesReservados, campanaVigente, ...opcionesSaqueo
}) {
  const baseCityId = propuesta.tipo === 'traslado' ? propuesta.orden.destinoId : propuesta.baseCityId;
  if (campanaVigente?.status !== 'active' || campanaVigente.id !== propuesta.campanaId
      || campanaVigente.baseCityId !== baseCityId || campanaVigente.islandKey !== propuesta.isla) {
    throw new Error('Hace falta una campaña vigente que corresponda a la orden.');
  }
  if (propuesta.tipo === 'traslado') {
    const refuerzo = campanaVigente.order;
    const lote = refuerzo?.transfers?.find(item => item.originCityId === propuesta.orden.origenId);
    if (refuerzo?.id !== propuesta.refuerzoId || !lote || claves(restar(propuesta.orden.unidades, lote.troops)).length) {
      throw new Error('El lote ya no coincide con los refuerzos pendientes de la campaña.');
    }
    return prepararTrasladoMilitar(vistaTraslado, { ...propuesta.orden, id: idAccion }, {
      mercantesReservados, unidadesReservadas: propuesta.unidadesReservadas,
    });
  }
  const raid = campanaVigente.raid;
  if (propuesta.tipo !== 'saqueo' || campanaVigente.level !== propuesta.nivel
      || !['candidate', 'partial_candidate'].includes(raid?.status) || !raid.army
      || raid.readyThrough !== campanaVigente.stage?.to || claves(restar(propuesta.tropas, raid.army)).length) {
    throw new Error('El pueblo o la candidatura del saqueo cambió.');
  }
  return prepararFarmeoBarbaros(tab, { ...opcionesSaqueo, mercantesReservados, origen: baseCityId,
    cuenta: propuesta.cuenta, nivelEsperado: propuesta.nivel, islaEsperada: propuesta.isla,
    tropasAsignadas: propuesta.tropas, limiteBotin: propuesta.limiteBotin, maxMercantes: propuesta.mercantes });
}
