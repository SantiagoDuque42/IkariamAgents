import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { calcularCupo } from '../../operativo-diplomat-cultural/scripts/tratados-culturales.mjs';

const REGISTRO = 'ops-diplomat-bandeja-v1';
const CULTURAL = 'oferta_cultural';
const REABIERTOS = new Set(['failed_no_effect', 'cancelled_without_effect']);
const BANDEJAS = ['recibidos', 'enviados'];

const texto = value => typeof value === 'string' ? value.trim() : '';
const clave = value => texto(value).normalize('NFC').toLocaleLowerCase('es');
const fecha = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const alcanceIgual = (a, b) => a?.account_id === b.account_id && a?.world === b.world;

function mismoJugador(a, b) {
  if (texto(a?.player_id) && texto(b?.player_id)) return a.player_id === b.player_id;
  return Boolean(clave(a?.alias) && clave(a.alias) === clave(b?.alias));
}

async function verificarSesion(vista, alcance) {
  const sesion = await vista.leerSesion();
  if (!texto(alcance?.account_id) || !texto(alcance?.world) || !alcanceIgual(sesion, alcance)) {
    throw new Error('El consejero visible no corresponde a la cuenta y al mundo');
  }
}

function normalizarMensaje(fila, direccion) {
  const jugador = fila?.jugador;
  if (!texto(fila?.id) || !texto(jugador?.alias) || !texto(fila.source_ref) || !fecha(fila.observed_at)) return null;
  return {
    id: texto(fila.id), direccion,
    jugador: { alias: texto(jugador.alias), ...(texto(jugador.player_id) && { player_id: texto(jugador.player_id) }) },
    asunto: texto(fila.asunto).slice(0, 240),
    cuerpo: texto(fila.cuerpo).slice(0, 1000),
    fecha: fecha(fila.fecha) ? fila.fecha : null,
    // El tipo y la acción proceden de los controles nativos, no del asunto ni del texto del jugador.
    tipo_nativo: texto(fila.tipo_nativo),
    puede_aceptar: fila.puede_aceptar === true,
    source_ref: fila.source_ref, observed_at: fila.observed_at,
  };
}

export async function leerBandejaDiplomatica(vista, alcance, { modo = 'turno', direcciones = BANDEJAS } = {}) {
  if (!['turno', 'consulta'].includes(modo)) throw new Error('El modo de lectura debe ser turno o consulta');
  if (!Array.isArray(direcciones) || !direcciones.length || direcciones.some(direccion => !BANDEJAS.includes(direccion))) {
    throw new Error('Indica las bandejas Recibidos o Enviados que se necesitan');
  }
  await verificarSesion(vista, alcance);
  const aviso = await vista.leerAvisoDiplomatico();
  const observado = aviso?.visible === true && texto(aviso.source_ref) && fecha(aviso.observed_at);
  const amarillo = Boolean(observado && aviso.amarillo === true);
  if (modo === 'turno' && !amarillo) {
    return { ...alcance, estado: observado && aviso.amarillo === false ? 'sin_aviso_amarillo' : 'aviso_sin_verificar' };
  }

  await vista.abrirDiplomatico();
  const bandejas = {};
  for (const direccion of new Set(direcciones)) {
    // Cada adaptador identifica la pestaña en la interfaz vigente y conserva cobertura.
    let pagina;
    try {
      pagina = await vista.leerBandeja(direccion);
    } catch (error) {
      bandejas[direccion] = { estado: 'sin_verificar', motivo: texto(error.message).slice(0, 240), mensajes: [] };
      continue;
    }
    if (!Array.isArray(pagina?.mensajes) || !texto(pagina.source_ref)) {
      bandejas[direccion] = { estado: 'sin_verificar', mensajes: [] };
      continue;
    }
    const mensajes = pagina.mensajes.map(fila => normalizarMensaje(fila, direccion)).filter(Boolean);
    const unicos = new Map(mensajes.map(mensaje => [mensaje.id, mensaje]));
    bandejas[direccion] = {
      estado: pagina.completa === true && mensajes.length === pagina.mensajes.length ? 'completa' : 'parcial',
      source_ref: pagina.source_ref, mensajes: [...unicos.values()],
    };
  }
  await verificarSesion(vista, alcance);
  return {
    ...alcance, estado: 'leida', modo, aviso_amarillo: amarillo,
    aviso_ref: observado ? aviso.source_ref : null, observed_at: new Date().toISOString(), bandejas,
  };
}

function cupoParaAceptar(estado, alcance) {
  if (!alcanceIgual(estado, alcance) || !fecha(estado?.observed_at) || !Array.isArray(estado.ocupados)
      || estado.ocupados.some(jugador => !texto(jugador?.alias) && !texto(jugador?.player_id)) || !estado.cupo) return null;
  const { nuevasOfertasDisponibles, ...museos } = estado.cupo;
  // Un tope de nuevas salientes no mide las plazas disponibles para admitir una oferta entrante.
  return calcularCupo(museos);
}

function esOfertaCultural(mensaje) {
  return mensaje?.direccion === 'recibidos' && mensaje.tipo_nativo === CULTURAL && mensaje.puede_aceptar === true;
}

function autorizacionActiva(orden, alcance) {
  return alcanceIgual(orden, alcance) && orden?.enabled === true
    && orden.scope === 'aceptar_ofertas_culturales_recibidas' && Boolean(texto(orden.reference));
}

export function crearAccionAceptacion(oferta) {
  const jugador = oferta.jugador;
  const id = 'cultural:aceptar:' + createHash('sha256').update(JSON.stringify([
    oferta.account_id, oferta.world, oferta.id,
  ])).digest('hex');
  return {
    id, idempotency_key: id, domain: 'diplomacy', module_id: 'operativo-diplomat',
    action_type: 'accept_cultural_treaty',
    instructions: 'Aceptar la oferta cultural recibida de ' + jugador.alias + ' en el mensaje ' + oferta.id + '.',
    costs_known: true, cost_source_ref: 'note:ops-module-diplomat-cultural-v1',
    claims: {}, depends_on: [],
    preconditions: ['Oferta cultural nativa pendiente', 'Cupo comprobado y jugador sin tratado ni solicitud equivalente'],
    evidence_required: 'Tratado vigente o confirmación nativa del acuerdo con el mismo jugador',
    diplomacy: { kind: 'negotiate', target: {
      player_alias: jugador.alias, ...(jugador.player_id && { player_id: jugador.player_id }),
    } },
    order_effect: {
      origin_id: oferta.account_id, target_id: clave(jugador.alias), parameters: { type: 'cultural_received' },
    },
    approval_requirement: 'Alcance autorizado para aceptar esta oferta cultural recibida',
  };
}

export function planificarAceptacionesCulturales({ lectura, estado, autorizacion }) {
  if (lectura?.estado !== 'leida' || lectura.modo !== 'turno' || lectura.aviso_amarillo !== true
      || !texto(lectura.account_id) || !texto(lectura.world) || !texto(lectura.aviso_ref)) {
    return { estado: 'sin_activacion', acciones: [] };
  }
  if (!autorizacionActiva(autorizacion, lectura)) return { estado: 'sin_autorizacion', acciones: [] };
  if (!Array.isArray(lectura.bandejas?.recibidos?.mensajes) || lectura.bandejas.recibidos.estado === 'sin_verificar') {
    return { estado: 'recibidos_sin_verificar', acciones: [] };
  }
  const cupo = cupoParaAceptar(estado, lectura);
  if (cupo === null) return { estado: 'cupo_sin_verificar', acciones: [] };
  if (cupo === 0) return { estado: 'museo_sin_hueco', acciones: [] };
  const acciones = [];
  const ocupados = [...estado.ocupados];
  for (const mensaje of lectura.bandejas.recibidos.mensajes) {
    if (!esOfertaCultural(mensaje) || ocupados.some(jugador => mismoJugador(jugador, mensaje.jugador))) continue;
    const oferta = { ...mensaje, account_id: lectura.account_id, world: lectura.world, aviso_ref: lectura.aviso_ref };
    acciones.push({ oferta, accion: crearAccionAceptacion(oferta), authorization_ref: autorizacion.reference });
    ocupados.push(mensaje.jugador);
    if (acciones.length === cupo) break;
  }
  return { estado: acciones.length ? 'listo' : 'sin_ofertas_pertinentes', acciones };
}

async function verificarOfertaVisible(vista, oferta) {
  const actual = normalizarMensaje(await vista.leerMensajeAbierto(), 'recibidos');
  if (!esOfertaCultural(actual) || actual.id !== oferta.id || !mismoJugador(actual.jugador, oferta.jugador)) {
    throw new Error('El mensaje abierto ya no ofrece la aceptación cultural esperada');
  }
}

export async function confirmarAceptacionCultural(vista, oferta, { autorizacion, diario } = {}) {
  const accion = crearAccionAceptacion(oferta);
  if (!esOfertaCultural(oferta) || !texto(oferta.aviso_ref) || !autorizacionActiva(autorizacion, oferta)
      || !isDeepStrictEqual(autorizacion.action, accion)) {
    throw new Error('Falta la orden autorizada para aceptar esa oferta exacta');
  }
  const claveOrden = accion.idempotency_key;
  const anterior = await diario.leer(claveOrden);
  if (anterior && !REABIERTOS.has(anterior.status)) return anterior;

  await verificarSesion(vista, oferta);
  const estado = await vista.leerEstadoCultural();
  const cupo = cupoParaAceptar(estado, oferta);
  if (cupo === null) throw new Error('Falta comprobar el cupo y los tratados pendientes');
  if (cupo === 0 || estado.ocupados.some(jugador => mismoJugador(jugador, oferta.jugador))) {
    throw new Error('El museo carece de huecos o el jugador ya figura entre los acuerdos y solicitudes');
  }
  await vista.abrirDiplomatico();
  await vista.abrirMensajeRecibido(oferta.id);
  await verificarOfertaVisible(vista, oferta);

  const intento = {
    account_id: oferta.account_id, world: oferta.world, jugador: oferta.jugador, message_id: oferta.id,
    idempotency_key: claveOrden, status: 'dispatch_pending',
    source_ref: oferta.source_ref, authorization_ref: autorizacion.reference, observed_at: new Date().toISOString(),
  };
  if (await diario.reservar(claveOrden, intento, { anterior, cupo }) !== true) {
    throw new Error('Cambió el diario o el cupo. Releer antes de aceptar');
  }
  try {
    await verificarSesion(vista, oferta);
    await verificarOfertaVisible(vista, oferta);
  } catch (error) {
    const fallo = { ...intento, status: 'failed_no_effect', motivo: error.message };
    await diario.guardar(claveOrden, fallo);
    return fallo;
  }

  let recibo = { ...intento, status: 'unknown' };
  try {
    await vista.pulsarAceptarCultural();
    const evidencia = await vista.leerResultadoCultural(intento);
    if (evidencia?.tipo === 'tratado_vigente' && alcanceIgual(evidencia, oferta)
        && mismoJugador(evidencia.jugador, oferta.jugador) && texto(evidencia.source_ref)
        && Date.parse(evidencia.observed_at) >= Date.parse(intento.observed_at)) {
      recibo = { ...intento, status: 'confirmed', evidence_ref: evidencia.source_ref, evidence_at: evidencia.observed_at };
    }
  } catch {
    // La reserva conserva el intento aunque la interfaz pierda la confirmación.
  }
  await diario.guardar(claveOrden, recibo);
  return recibo;
}

export { REGISTRO as REGISTRO_BANDEJA_DIPLOMATICA };

export function crearVistaBandejaDiplomatica(tab, controles) {
  async function pulsar(locator, etiqueta) {
    const visible = locator.filter({ visible: true });
    if (await visible.count() !== 1 || !(await visible.isEnabled())) {
      throw new Error('El control visible de ' + etiqueta + ' no es inequívoco');
    }
    await visible.click();
  }
  return {
    leerSesion: () => controles.leerSesion(tab),
    leerAvisoDiplomatico: () => controles.leerAvisoDiplomatico(tab),
    async abrirDiplomatico() {
      if (!(await controles.panelAbierto(tab))) await pulsar(await controles.consejero(tab), 'Diplomático');
    },
    async leerBandeja(direccion) {
      if (!(await controles.bandejaActiva(tab, direccion))) {
        await pulsar(await controles.bandeja(tab, direccion), direccion);
      }
      return controles.leerMensajes(tab, direccion);
    },
    async abrirMensajeRecibido(id) {
      if (!(await controles.bandejaActiva(tab, 'recibidos'))) {
        await pulsar(await controles.bandeja(tab, 'recibidos'), 'Recibidos');
      }
      await pulsar(await controles.mensajeRecibido(tab, id), 'mensaje recibido');
    },
    leerMensajeAbierto: () => controles.leerMensajeAbierto(tab),
    leerEstadoCultural: () => controles.leerEstadoCultural(tab),
    async pulsarAceptarCultural() {
      await pulsar(await controles.aceptarCultural(tab), 'Aceptar tratado cultural');
    },
    leerResultadoCultural: intento => controles.leerResultadoCultural(tab, intento),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const archivo = process.argv[2] ?? '-';
    const datos = JSON.parse(readFileSync(archivo === '-' ? 0 : archivo, 'utf8'));
    console.log(JSON.stringify(planificarAceptacionesCulturales(datos), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
