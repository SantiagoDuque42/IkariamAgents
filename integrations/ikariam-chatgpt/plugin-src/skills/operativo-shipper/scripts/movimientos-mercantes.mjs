import { CAMPOS, normalizar, normalizarRecursos, segundosDeRuta, instantePlanificado, identificadorMercante, mismoAmbito } from "./recursos-mercantes.mjs";

function cargoMercante(recursos) {
  const cantidades = normalizarRecursos(recursos ?? {}, "la carga observada");
  return Object.fromEntries(Object.keys(CAMPOS).filter(recurso => cantidades[recurso] > 0)
    .map(recurso => [recurso, cantidades[recurso]]));
}

export function intervaloMercante(hito) {
  const inicio = instantePlanificado(hito.hora, "la hora del movimiento");
  return [inicio, inicio + (hito.precision === "minuto" ? 59999 : 0)];
}

function elegirHito(tipo, anterior, nuevo) {
  if (!anterior) return nuevo;
  const [a, aFin] = intervaloMercante(anterior);
  const [b, bFin] = intervaloMercante(nuevo);
  if (tipo === "salida") return b < a ? nuevo : anterior;
  if (tipo === "liberacion" && (anterior.precision === "cota" || nuevo.precision === "cota")) {
    if (anterior.precision === nuevo.precision) return b < a ? nuevo : anterior;
    const [cota, preciso] = anterior.precision === "cota" ? [a, nuevo] : [b, anterior];
    if (intervaloMercante(preciso)[0] > cota) throw new Error("La liberación contradice una lectura anterior de Flota");
    return intervaloMercante(preciso)[1] <= cota ? preciso : (anterior.precision === "cota" ? anterior : nuevo);
  }
  if (a > bFin || b > aFin) throw new Error("Horas incompatibles para " + tipo);
  return bFin - b < aFin - a ? nuevo : anterior;
}

/**
 * Reduce evidencia observada a un recibo por movimiento. Los efectos tienen
 * claves estables para que ESTADO y SIMULADOR puedan aplicarlos una sola vez.
 */
export function conciliarMovimientoMercante(contexto, observaciones = []) {
  const recibo = {
    ...contexto,
    cuentaId: identificadorMercante(contexto.cuentaId, "la cuenta"),
    mundo: identificadorMercante(contexto.mundo, "el servidor"),
    origenId: identificadorMercante(contexto.origenId, "la ciudad de origen", true),
    destinoId: identificadorMercante(contexto.destinoId, "el destino", contexto.modalidad !== "expedicion"),
    recursos: cargoMercante(contexto.recursos),
    mercantes: segundosDeRuta(contexto.mercantes, "el número de mercantes del movimiento"),
    hitos: { ...contexto.hitos },
  };
  if (!["propio", "ruta_comercial", "intercambio", "expedicion"].includes(recibo.modalidad)
      || !recibo.mercantes || (!Object.keys(recibo.recursos).length && recibo.modalidad !== "expedicion")) {
    throw new Error("Indica modalidad, carga y mercantes del movimiento");
  }
  if (recibo.movimientoId !== undefined) {
    recibo.movimientoId = identificadorMercante(recibo.movimientoId, "el movimiento", true);
  }
  const tipos = ["salida", "llegada", "liberacion"];
  for (const evento of [...observaciones].sort((a, b) => tipos.indexOf(a.tipo) - tipos.indexOf(b.tipo))) {
    const { tipo } = evento;
    const id = identificadorMercante(evento.movimientoId, "el movimiento observado", true);
    if (!tipos.includes(tipo) || !mismoAmbito(recibo, evento)
        || (recibo.movimientoId && recibo.movimientoId !== id)) {
      throw new Error("La observación pertenece a otro movimiento o ámbito");
    }
    if (!recibo.movimientoId && (tipo !== "salida" || !recibo.ordenId || recibo.ordenId !== evento.ordenId)) {
      throw new Error("Falta vincular la orden con el ID de movimiento observado en la salida");
    }
    if (tipo !== "liberacion" && (String(evento.origenId) !== recibo.origenId
        || String(evento.destinoId) !== recibo.destinoId
        || (recibo.coordenadasDestino && evento.coordenadasDestino
            && recibo.coordenadasDestino !== evento.coordenadasDestino)
        || JSON.stringify(cargoMercante(evento.recursos)) !== JSON.stringify(recibo.recursos))) {
      throw new Error("Origen, destino o carga incompatibles con el movimiento");
    }
    if ((tipo === "salida" || tipo === "liberacion") && evento.mercantes !== recibo.mercantes) {
      throw new Error("La flota observada no acredita todos los mercantes de ese movimiento");
    }
    const fuentes = tipo === "llegada" ? ["noticias_ciudad", "flota_mercante"] : ["flota_mercante"];
    if (!fuentes.includes(evento.fuente)) {
      throw new Error(tipo === "llegada"
        ? "La llegada necesita evidencia de Noticias o de Flota mercante"
        : "La " + tipo + " necesita evidencia de Flota mercante");
    }
    const evidenciaId = normalizar(evento.evidenciaId);
    const precision = evento.precision ?? (tipo === "liberacion" ? "cota" : "segundo");
    const instante = instantePlanificado(evento.hora, tipo);
    if (!evidenciaId || !["segundo", "minuto", ...(tipo === "liberacion" ? ["cota"] : [])].includes(precision)
        || (precision === "minuto" && instante % 60000 !== 0)) {
      throw new Error("Registra la referencia y la precisión real de la observación");
    }
    recibo.movimientoId = id;
    const hito = { hora: new Date(instante).toISOString(), precision, evidenciaId, fuente: evento.fuente };
    recibo.hitos[tipo] = elegirHito(tipo, recibo.hitos[tipo], hito);
  }
  const { salida, llegada, liberacion } = recibo.hitos;
  if (salida && ((llegada && intervaloMercante(salida)[0] > intervaloMercante(llegada)[1])
      || (liberacion && intervaloMercante(salida)[0] > intervaloMercante(liberacion)[1]))) {
    throw new Error("La salida observada es posterior al resultado");
  }
  if (llegada && liberacion && intervaloMercante(llegada)[0] > intervaloMercante(liberacion)[1]) {
    throw new Error("La liberación observada es anterior a la entrega");
  }
  recibo.registroId = recibo.movimientoId ? "transporte-" + recibo.movimientoId : null;
  recibo.estado = llegada && liberacion ? "conciliado" : (recibo.movimientoId ? "en_seguimiento" : "sin_movimiento");
  const efectos = recibo.movimientoId ? tipos.filter(tipo => recibo.hitos[tipo]).map(tipo => ({
    id: [recibo.mundo, recibo.cuentaId, recibo.movimientoId, tipo].join(":"),
    tipo,
    ...recibo.hitos[tipo],
    ...(tipo === "liberacion" ? { mercantes: recibo.mercantes } : {
      origenId: recibo.origenId, destinoId: recibo.destinoId, recursos: recibo.recursos,
    }),
  })) : [];
  const medir = (hito, previa) => {
    if (!hito || previa === undefined) return null;
    const [primero, ultimo] = intervaloMercante(hito);
    const prevista = instantePlanificado(previa, "la previsión inicial");
    const hastaSegundos = Math.ceil((ultimo - prevista) / 1000);
    return { desdeSegundos: hito.precision === "cota" ? null : Math.floor((primero - prevista) / 1000), hastaSegundos };
  };
  return {
    recibo, efectos,
    contraste: {
      llegada: medir(llegada, recibo.llegadaPrevista),
      liberacion: medir(liberacion, recibo.liberacionPrevista),
    },
  };
}

/** Da un tiempo operativo y una cota observada por ruta y modalidad. */
export function estimarLiberacionMercante(ruta, registros = []) {
  const referencia = segundosDeRuta(ruta.referenciaSegundos, "la referencia de liberación");
  const muestras = new Map();
  for (const recibo of registros) {
    if (!mismoAmbito(ruta, recibo) || ruta.modalidad !== recibo.modalidad
        || String(ruta.origenId) !== recibo.origenId || String(ruta.destinoId) !== recibo.destinoId
        || !recibo.movimientoId || !recibo.hitos?.llegada || !recibo.hitos?.liberacion) continue;
    const [llegada, finLlegada] = intervaloMercante(recibo.hitos.llegada);
    const [liberacion, finLiberacion] = intervaloMercante(recibo.hitos.liberacion);
    if (finLiberacion < llegada) continue;
    const cota = recibo.hitos.liberacion.precision === "cota";
    const maximo = Math.ceil((finLiberacion - llegada) / 1000);
    const minimo = cota ? 0 : Math.max(0, Math.floor((liberacion - finLlegada) / 1000));
    const previo = muestras.get(recibo.movimientoId);
    if (!previo || maximo - minimo < previo.maximo - previo.minimo) {
      muestras.set(recibo.movimientoId, { movimientoId: recibo.movimientoId, minimo, maximo, cota });
    }
  }
  const medidos = [...muestras.values()];
  const comparables = medidos.filter(muestra => !muestra.cota || muestra.maximo <= referencia);
  const candidatoSegundos = comparables.length ? Math.max(...comparables.map(muestra => muestra.maximo)) : null;
  const regla = ruta.reglaActiva;
  const segundos = regla?.id ? segundosDeRuta(regla.segundos, "el valor de la regla vigente de liberación") : referencia;
  const conservadorSegundos = Math.max(segundos, ...medidos.map(muestra => muestra.minimo));
  return {
    segundos, conservadorSegundos, candidatoSegundos,
    fuente: regla?.id ?? "referencia de ruta",
    muestras: medidos,
  };
}
