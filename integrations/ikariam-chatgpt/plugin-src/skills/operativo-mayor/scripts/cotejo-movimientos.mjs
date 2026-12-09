const materiales = new Map([
  ['Madera', 'wood'], ['Vino', 'wine'], ['Mármol', 'marble'], ['Cristal', 'crystal'], ['Azufre', 'sulfur'],
]);
const ordenMateriales = [...materiales.values()];
const minuto = 60_000;

function lista(valor) {
  return Array.isArray(valor) ? valor : [];
}

function instante(valor) {
  return typeof valor === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/u.test(valor) ? Date.parse(valor) : NaN;
}

function fechaLocal(fecha, zona) {
  const campos = fecha.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/u);
  if (!campos) return null;
  const [, dia, mes, anio, hora, min] = campos.map(Number);
  const horaLocal = Date.UTC(anio, mes - 1, dia, hora, min);
  const reloj = new Intl.DateTimeFormat('en-GB', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const offsets = new Set([-86_400_000, 86_400_000].map(diferencia => {
    const muestra = horaLocal + diferencia;
    const p = Object.fromEntries(reloj.formatToParts(muestra).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - muestra;
  }));
  const candidatos = [...offsets].map(offset => horaLocal - offset).filter(t => {
    const p = Object.fromEntries(reloj.formatToParts(t).map(({ type, value }) => [type, Number(value)]));
    return p.year === anio && p.month === mes && p.day === dia && p.hour === hora && p.minute === min;
  });
  // La hora repetida en el cambio a horario de invierno no identifica un minuto único.
  return candidatos.length === 1 ? candidatos[0] : null;
}

function etaPublicada(valor, zona) {
  const iso = instante(valor);
  if (Number.isFinite(iso)) return iso;
  const juego = typeof valor === 'string' && valor.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{1,2}:\d{2}):([0-5]\d)$/u);
  if (!juego) return NaN;
  const [, dia, mes, anio, hhmm, segundos] = juego;
  const t = fechaLocal(`${dia}.${mes}.${anio} ${hhmm}`, zona);
  return t === null ? NaN : t + Number(segundos) * 1_000;
}

function cargaCanonica(carga) {
  if (!carga || typeof carga !== 'object') return null;
  const partes = Object.entries(carga);
  if (!partes.length || partes.some(([k, v]) => !ordenMateriales.includes(k) || !Number.isSafeInteger(v) || v < 0)) {
    return null;
  }
  const positivas = partes.filter(([, v]) => v > 0).sort(([a], [b]) => a.localeCompare(b));
  return positivas.length ? Object.fromEntries(positivas) : null;
}

function mercanteDelIntendente(fila, idsPropias, zona) {
  const linea = fila.asunto.split('\n')[0].replace(/\s+/gu, ' ');
  let tipo;
  if (/^Tu flota mercante de .+ ha llegado a .+ y ha recibido los siguientes bienes:/u.test(linea)) {
    tipo = 'carga_en_puerto';
  } else if (/^Tu flota mercante de .+ ha llegado a .+ y ha traído los siguientes bienes:/u.test(linea)
    || /^Tu flota mercante proveniente de .+ regresa a tu ciudad .+ y descarga/u.test(linea)) {
    tipo = 'llegada';
  } else {
    return null;
  }
  const [origen, destino] = fila.enlaces;
  const cantidades = new Map();
  for (const icono of fila.imagenes) {
    const material = materiales.get(icono.etiqueta);
    const cantidad = icono.cantidad_visible?.replace(/\s+/gu, '');
    if (!material || !/^\d+$/u.test(cantidad ?? '')) {
      cantidades.clear();
      break;
    }
    cantidades.set(material, (cantidades.get(material) ?? 0) + Number(cantidad));
  }
  const carga = cargaCanonica(Object.fromEntries(cantidades));
  const inicio = fechaLocal(fila.fecha, zona);
  return {
    clave: fila.clave, tipo, fecha_juego: fila.fecha, inicio, carga,
    origin_id: origen?.ciudad_id ?? null, destination_id: destino?.ciudad_id ?? null,
    destino_propio: idsPropias.has(destino?.ciudad_id),
  };
}

function registroDeCuenta(registro, ficha) {
  if (registro.account_id !== ficha.account_id) return null;
  let datos;
  try {
    datos = typeof registro.data?.content === 'string' ? JSON.parse(registro.data.content) : registro.data;
  } catch {
    return null;
  }
  if (!datos || (datos.account_id && datos.account_id !== ficha.account_id)
    || (datos.world && datos.world !== ficha.mundo)
    || (datos.server_code && datos.server_code !== ficha.servidor)) return null;
  return datos;
}

function recibosDeTransporte(registros, ficha) {
  const recibos = new Map();
  for (const registro of registros) {
    const id = registro.record_id?.match(/^transporte-(\d+)$/u)?.[1];
    if (!id) continue;
    const d = registroDeCuenta(registro, ficha);
    if (!d) continue;
    const origin_id = d.action?.city_id ?? d.from_id ?? null;
    const destination_id = d.action?.destination_city_id ?? d.to_id ?? null;
    const carga = cargaCanonica(d.action?.cargo ?? d.cargo);
    if (!origin_id || !destination_id || !carga) continue;
    const estimada = instante(d.proof?.eta ?? d.eta);
    const emitida = instante(d.proof?.at ?? d.verified_at ?? d.observed_at);
    recibos.set(id, {
      id, origin_id: String(origin_id), destination_id: String(destination_id), carga,
      estimada, emitida, referencia: registro.record_id, revision: registro.revision,
      clase: 'recibo', acreditada: d.milestones?.delivered?.observed_at ?? d.arrival_at_observed ?? null,
    });
  }
  for (const registro of registros) {
    if (!registro.record_id?.startsWith('ops-observation-')) continue;
    const d = registroDeCuenta(registro, ficha);
    if (!d) continue;
    for (const orden of [...lista(d.verified_orders), ...lista(d.new_orders), ...lista(d.orders), ...lista(d.movements)]) {
      const id = String(orden.movement_id ?? orden.proof?.movement_id ?? '');
      const origin_id = orden.origin ?? orden.action?.city_id;
      const destination_id = orden.destination ?? orden.action?.destination_city_id;
      const carga = cargaCanonica(orden.cargo ?? orden.action?.cargo);
      if (!/^\d+$/u.test(id) || recibos.has(id) || !/^\d+$/u.test(String(origin_id))
        || !/^\d+$/u.test(String(destination_id)) || !carga) continue;
      const estimada = instante(orden.eta ?? orden.arrival_estimated ?? orden.proof?.eta);
      const emitida = instante(registro.updated_at);
      if (!Number.isFinite(emitida) || !Number.isFinite(estimada)) continue;
      recibos.set(id, { id, origin_id: String(origin_id), destination_id: String(destination_id), carga,
        estimada, emitida, referencia: registro.record_id, revision: registro.revision, clase: 'recibo' });
    }
  }
  return recibos;
}

function previsionesDeTransporte(registros, ficha, recibos) {
  const previsiones = [];
  for (const registro of registros) {
    if (!registro.record_id?.startsWith('ops-sim-proj-')) continue;
    const d = registroDeCuenta(registro, ficha);
    if (!d) continue;
    const guardada = instante(registro.updated_at);
    const declarada = instante(d.created_at ?? d.observed_at ?? d.observed_cut_at);
    // Supedita cada revisión a su fecha de guardado para excluir revisiones posteriores al aviso.
    const emitida = Number.isFinite(declarada) ? Math.max(guardada, declarada) : guardada;
    if (!Number.isFinite(emitida)) continue;
    const llegadas = [
      ...lista(d.transport), ...lista(d.landings_issued), ...lista(d.movements),
      ...lista(d.events).filter(e => /^(delivery|arrival|expected delivery)$/u.test(e.kind ?? e.type ?? '')
        || /^llegada /u.test(e.condition ?? '') || (e.resource && e.eta && e.origin && e.destination)),
      ...lista(d.conditional_events).filter(e => e.kind === 'expected delivery' || /^llegada /u.test(e.condition ?? '')),
    ];
    for (const evento of llegadas) {
      const id = String(evento.movement_id ?? evento.id ?? String(evento.receipt ?? '').match(/^transporte-(\d+)$/u)?.[1] ?? '');
      if (!/^\d+$/u.test(id)) continue;
      const recibo = recibos.get(id);
      const origin_id = evento.origin ?? evento.origin_id ?? recibo?.origin_id;
      const destination_id = evento.destination ?? evento.destination_id ?? evento.city_id ?? evento.city ?? d.city_id ?? recibo?.destination_id;
      const carga = cargaCanonica(evento.cargo ?? evento.delta
        ?? (evento.resource ? { [evento.resource]: evento.quantity } : null)
        ?? (Array.isArray(evento.v) ? Object.fromEntries(ordenMateriales.map((m, i) => [m, evento.v[i]])) : null));
      const estimada = etaPublicada(evento.arrival_estimated ?? evento.expected_arrival ?? evento.eta ?? evento.time ?? evento.at,
        ficha.zona_horaria ?? 'Europe/Madrid');
      if (!origin_id || !destination_id || !carga || !Number.isFinite(estimada)) continue;
      previsiones.push({
        id, origin_id: String(origin_id), destination_id: String(destination_id), carga, estimada, emitida,
        referencia: registro.record_id, revision: registro.revision, clase: 'simulador',
      });
    }
  }
  return previsiones;
}

function distanciaAlMinuto(prevista, inicio) {
  if (prevista < inicio) return inicio - prevista;
  if (prevista >= inicio + minuto) return inicio + minuto - 1 - prevista;
  return 0;
}

function candidatos(aviso, previsiones, asignados) {
  const porMovimiento = new Map();
  for (const p of previsiones) {
    if (!(p.emitida < aviso.inicio) || !Number.isFinite(p.estimada)
      || p.origin_id !== aviso.origin_id || p.destination_id !== aviso.destination_id
      || JSON.stringify(p.carga) !== JSON.stringify(aviso.carga)
      || (Object.hasOwn(asignados, p.id) && asignados[p.id] !== aviso.clave)) continue;
    const lista = porMovimiento.get(p.id) ?? [];
    lista.push(p);
    porMovimiento.set(p.id, lista);
  }
  const comparables = [];
  for (const lista of porMovimiento.values()) {
    lista.sort((a, b) => b.emitida - a.emitida || (b.revision ?? 0) - (a.revision ?? 0));
    const [primera, segunda] = lista;
    if (segunda && primera.emitida === segunda.emitida && primera.referencia === segunda.referencia
      && primera.estimada !== segunda.estimada) continue;
    const desfase = distanciaAlMinuto(primera.estimada, aviso.inicio);
    if (Math.abs(desfase) <= 15 * minuto) comparables.push({ ...primera, desfase });
  }
  const exactos = comparables.filter(p => p.desfase === 0);
  return exactos.length ? exactos : comparables;
}

export function cotejarMovimientos({ filas, ficha, ciudadesPropias, registros, asignados = {} }) {
  const ids = new Set(ciudadesPropias.map(({ id }) => String(id)));
  const recibos = recibosDeTransporte(registros, ficha);
  const previsiones = previsionesDeTransporte(registros, ficha, recibos);
  const resultados = [];
  const coincidencias = new Map();
  const usos = new Map();
  for (const fila of filas) {
    const aviso = mercanteDelIntendente(fila, ids, ficha.zona_horaria ?? 'Europe/Madrid');
    if (!aviso) continue;
    const { inicio, destino_propio: propio, ...datos } = aviso;
    const registro = { ...datos, precision: 'minuto', estado: 'sin_prevision_previa' };
    resultados.push(registro);
    if (aviso.tipo === 'carga_en_puerto') {
      registro.estado = 'carga_sin_descarga';
      continue;
    }
    if (!propio || !aviso.origin_id || !aviso.carga || inicio === null) {
      registro.estado = 'evidencia_incompleta';
      continue;
    }
    const delSimulador = candidatos(aviso, previsiones, asignados);
    const posibles = delSimulador.length ? delSimulador : candidatos(aviso, recibos.values(), asignados);
    if (posibles.length !== 1) {
      if (posibles.length > 1) {
        registro.estado = 'ambiguo';
        registro.candidatos = posibles.map(p => p.id);
      }
      continue;
    }
    const [previa] = posibles;
    const referencias = usos.get(previa.id) ?? [];
    referencias.push(aviso.clave);
    usos.set(previa.id, referencias);
    coincidencias.set(aviso.clave, previa);
  }
  for (const aviso of resultados) {
    const p = coincidencias.get(aviso.clave);
    if (!p) continue;
    if (usos.get(p.id).length !== 1) {
      aviso.estado = 'ambiguo';
      aviso.candidatos = [p.id];
      continue;
    }
    Object.assign(aviso, {
      estado: p.clase === 'recibo' ? 'recibo_sin_prevision' : p.desfase === 0 ? 'coincide' : 'desfase',
      movimiento_id: p.id, referencia_previa: p.referencia, revision_previa: p.revision,
      emision_previa: new Date(p.emitida).toISOString(),
      hora_prevista: new Date(p.estimada).toISOString(),
      diferencia_minima_s: p.desfase / 1000,
      llegada_ya_acreditada: recibos.get(p.id)?.acreditada ?? null,
    });
  }
  return resultados;
}
