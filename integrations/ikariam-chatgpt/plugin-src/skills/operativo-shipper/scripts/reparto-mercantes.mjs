function prioridad(a, b) {
  return b.peso - a.peso || a.prioridad - b.prioridad || a.plazo - b.plazo || a.id.localeCompare(b.id);
}

function cuotasProporcionales(misiones, mercantes) {
  const cuotas = new Map();
  let pendientes = misiones;
  let libres = mercantes;
  while (libres > 0 && pendientes.length) {
    const mayorPeso = Math.max(...pendientes.map((mision) => mision.peso));
    const total = pendientes.reduce((suma, mision) => suma + mision.peso / mayorPeso, 0);
    const exactas = pendientes.map((mision) => ({ ...mision, cuota: libres * (mision.peso / mayorPeso) / total }));
    const limitadas = exactas.filter(({ cuota, maximo }) => cuota >= maximo);
    if (limitadas.length) {
      for (const { id, maximo } of limitadas) {
        cuotas.set(id, maximo);
        libres -= maximo;
      }
      pendientes = pendientes.filter(({ id }) => !cuotas.has(id));
      continue;
    }
    for (const { id, cuota } of exactas) {
      const base = Math.floor(cuota);
      cuotas.set(id, base);
      libres -= base;
    }
    exactas.sort((a, b) => (b.cuota % 1) - (a.cuota % 1) || prioridad(a, b));
    for (const { id } of exactas.slice(0, libres)) cuotas.set(id, cuotas.get(id) + 1);
    break;
  }
  return cuotas;
}

/**
 * Reparte mercantes libres después de descontar compromisos. Una misión
 * indivisible declara su mínimo comprobado y devuelve su cuota si no cabe.
 */
export function repartirMercantes(mercantes, misiones) {
  if (!Number.isSafeInteger(mercantes) || mercantes < 0 || !Array.isArray(misiones)) {
    throw new Error('Indica la flota disponible y las misiones del corte');
  }
  const ids = new Set();
  const agenda = misiones.map((mision) => {
    const { id, peso, maximo, minimo = 0, prioridad = 0, prioridadBarbaros } = mision;
    const plazo = mision.plazo == null ? Infinity : Date.parse(mision.plazo);
    if (typeof id !== 'string' || !id.trim() || ids.has(id) || !Number.isFinite(peso) || peso <= 0
      || !Number.isSafeInteger(maximo) || !Number.isSafeInteger(minimo) || minimo < 0
      || maximo < minimo || !Number.isSafeInteger(prioridad) || prioridad < 0 || Number.isNaN(plazo)) {
      throw new Error('Misión de flota inválida: ' + id);
    }
    if (prioridadBarbaros !== undefined && (!['refuerzo', 'saqueo'].includes(prioridadBarbaros) || minimo !== maximo)) {
      throw new Error('La prioridad bárbara necesita el coste completo del lote: ' + id);
    }
    ids.add(id);
    return { id, peso, maximo, minimo, prioridad, plazo, prioridadBarbaros };
  });
  const reservadas = new Map();
  let libres = mercantes;
  const preferentes = agenda.filter(({ prioridadBarbaros }) => prioridadBarbaros)
    .sort((a, b) => b.peso - a.peso || a.plazo - b.plazo || a.prioridad - b.prioridad || a.id.localeCompare(b.id));
  for (const mision of preferentes) {
    if (mision.maximo > libres) continue;
    reservadas.set(mision.id, mision.maximo);
    libres -= mision.maximo;
  }
  let activas = agenda.filter((mision) => !mision.prioridadBarbaros && mision.maximo > 0 && mision.minimo <= libres);
  while (true) {
    const reparto = cuotasProporcionales(activas, libres);
    const cortas = activas.filter(({ id, minimo }) => (reparto.get(id) ?? 0) < minimo);
    if (cortas.length === 0) {
      const cuotas = Object.fromEntries(agenda.map(({ id }) => [id, reservadas.get(id) ?? reparto.get(id) ?? 0]));
      return { cuotas, sobrantes: mercantes - Object.values(cuotas).reduce((suma, cuota) => suma + cuota, 0) };
    }
    // Keep larger priorities available when two minimums compete for the same ships.
    const aplazada = cortas.sort(prioridad).at(-1);
    activas = activas.filter(({ id }) => id !== aplazada.id);
  }
}

export function continuarRepartoMercante(mercantes, misiones, pendientes) {
  if (!pendientes || typeof pendientes !== 'object' || Array.isArray(pendientes)) throw new Error('Indica las cuotas pendientes');
  const previas = misiones.map((mision) => {
    if (mision.prioridadBarbaros) return mision;
    const saldo = Object.hasOwn(pendientes, mision.id) ? pendientes[mision.id] : 0;
    if (!Number.isSafeInteger(saldo) || saldo < 0) throw new Error('Cuota pendiente inválida: ' + mision.id);
    const maximo = Math.min(saldo, mision.maximo);
    return maximo < (mision.minimo ?? 0) ? { ...mision, maximo: 0, minimo: 0 } : { ...mision, maximo };
  });
  const { cuotas, sobrantes } = repartirMercantes(mercantes, previas);
  if (!sobrantes) return cuotas;
  const adicionales = misiones.map((mision) => ({
    ...mision, maximo: mision.maximo - cuotas[mision.id],
    minimo: Math.max(0, (mision.minimo ?? 0) - cuotas[mision.id]),
  }));
  const extra = repartirMercantes(sobrantes, adicionales).cuotas;
  return Object.fromEntries(misiones.map(({ id }) => [id, cuotas[id] + extra[id]]));
}
