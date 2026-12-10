import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const ASUNTO = 'Ofrecer tratado cultural';
const DIA = 86_400_000;
const PENDIENTES = new Set(['manual_pending', 'dispatch_pending', 'unknown', 'issued']);
const REABIERTOS = new Set(['failed_no_effect', 'cancelled_without_effect']);
const CONTACTABLES = new Set(['pendiente de contactar', 'borrador listo']);
export const MAX_CULTURALES_POR_TURNO = 10;

export const CRIBA = Object.freeze({
  tamanoBoceto: 300,
  maxCandidatos: 50,
  vigenciaDias: 7,
  oroAlto: 1_000_000,
  generalesAltos: 5_000,
});

function texto(valor) {
  return typeof valor === 'string' ? valor.trim() : '';
}

function clave(valor) {
  return texto(valor).normalize('NFC').toLocaleLowerCase('es');
}

function mismaCiudad(a, b) {
  return coordenadas(a) && coordenadas(b) && a.x === b.x && a.y === b.y
    && Boolean(texto(a.nombre)) && texto(a.nombre).normalize('NFC') === texto(b.nombre).normalize('NFC');
}

function numero(valor) {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0;
}

function coordenadas(ciudad) {
  return ['x', 'y'].every(eje => Number.isInteger(ciudad?.[eje]) && ciudad[eje] >= 0 && ciudad[eje] <= 100);
}

function jugadorIgual(a, b) {
  if (texto(a?.player_id) && texto(b?.player_id)) return a.player_id === b.player_id;
  return Boolean(clave(a?.alias) && clave(a.alias) === clave(b?.alias));
}

function redondear(valor) {
  return Math.round(valor * 100) / 100;
}

function estadistica(candidato, tipo, ahora, vigenciaDias) {
  const dato = candidato?.estadisticas?.[tipo];
  const consulta = Date.parse(dato?.fecha);
  const origen = dato?.fechaOrigen ? Date.parse(dato.fechaOrigen) : consulta;
  if (!numero(dato?.valor) || !texto(dato.fuente) || !(origen <= consulta && consulta <= ahora)) return null;
  return { ...dato, vigente: ahora - origen <= vigenciaDias * DIA };
}

function umbral(boceto, campo, minimo) {
  const valores = boceto.map(fila => fila.datos[campo]).filter(dato => dato?.vigente)
    .map(dato => dato.valor).sort((a, b) => a - b);
  return valores.length >= 5 ? Math.max(minimo, valores[Math.ceil(0.75 * valores.length) - 1]) : minimo;
}

function distanciaMinima(propias, ciudades) {
  let mejor = null;
  for (const ciudad of ciudades) {
    for (const propia of propias) {
      const distancia = Math.hypot(ciudad.x - propia.x, ciudad.y - propia.y);
      if (mejor === null || distancia < mejor.distancia) mejor = { distancia, ciudad, propia };
    }
  }
  return mejor;
}

function clasificarActividad(grupo, datos, umbrales) {
  const { oro, generales, subidaSemanal } = datos;
  if (grupo.some(item => item.inactivo === true || item.vacaciones === true)) {
    return { estado: 'descartado', razones: ['inactivo_o_vacaciones'], datos };
  }
  if (oro?.vigente && generales?.vigente && oro.valor >= umbrales.oro && generales.valor === 0
      && Math.abs(Date.parse(oro.fecha) - Date.parse(generales.fecha)) <= DIA) {
    return { estado: 'afk_probable', razones: ['oro_alto_sin_generales'], datos };
  }
  const razones = [];
  if (generales?.vigente && generales.valor >= umbrales.generales) razones.push('generales_altos');
  if (subidaSemanal?.vigente && subidaSemanal.valor > 0) razones.push('subida_semanal_de_puntos');
  return { estado: razones.length ? 'activo_probable' : 'actividad_sin_acreditar', razones, datos };
}

export function ordenarCandidatos({
  world, jugadorPropio, ciudadesPropias, candidatos, contactos = [], anteriores = [],
  fecha, configuracion = {},
}) {
  const ahora = Date.parse(fecha);
  const config = Object.fromEntries(Object.entries(CRIBA).map(([campo, valor]) =>
    [campo, configuracion[campo] ?? valor]));
  if (!texto(world) || !texto(jugadorPropio?.alias) || !Number.isFinite(ahora)
      || Object.values(config).some(valor => !Number.isSafeInteger(valor) || valor <= 0)
      || config.maxCandidatos > config.tamanoBoceto) {
    throw new Error('Mundo, identidad, fecha o criterios de selección inválidos');
  }
  const propias = ciudadesPropias.filter(coordenadas);
  if (!propias.length) throw new Error('Faltan coordenadas de las ciudades propias');
  const excluidos = [];
  const filas = [];
  const grupos = [];
  for (const candidato of candidatos) {
    if (!texto(candidato.alias) || candidato.world !== world) {
      excluidos.push({ alias: texto(candidato.alias), motivo: 'identidad_o_mundo' });
      continue;
    }
    const grupo = grupos.find(items => items.some(item =>
      jugadorIgual(item, candidato) || clave(item.alias) === clave(candidato.alias)));
    if (grupo) grupo.push(candidato);
    else grupos.push([candidato]);
  }
  for (const grupo of grupos) {
    const candidato = grupo.find(item => texto(item.player_id)) ?? grupo[0];
    const alias = texto(candidato.alias);
    const excluir = motivo => excluidos.push({ alias, motivo });
    if (jugadorIgual(candidato, jugadorPropio)) { excluir('jugador_propio'); continue; }
    if (new Set(grupo.map(item => texto(item.player_id)).filter(Boolean)).size > 1) {
      excluir('identidad_ambigua'); continue;
    }
    if (anteriores.some(anterior => (!anterior.world || anterior.world === world)
        && grupo.some(item => jugadorIgual(item, anterior)))) {
      excluir('candidato_anterior'); continue;
    }
    const registros = [...grupo, ...contactos.filter(contacto =>
      (!contacto.world || contacto.world === world) && grupo.some(item => jugadorIgual(item, contacto)))];
    if (registros.some(registro => texto(registro.estado) && !CONTACTABLES.has(clave(registro.estado)))) {
      excluir('contacto_existente'); continue;
    }
    const ciudades = grupo.flatMap(item => item.ciudades ?? []).filter(coordenadas);
    const cercania = distanciaMinima(propias, ciudades);
    if (!cercania) { excluir('faltan_coordenadas'); continue; }
    const distanciaVerificada = grupo.some(item => item.distanciaMinimaVerificada === true || item.mapaCompleto === true);
    filas.push({ candidato, alias, cercania, grupo, distanciaVerificada });
  }
  const previo = filas.sort((a, b) => b.cercania.distancia - a.cercania.distancia || a.alias.localeCompare(b.alias, 'es'))
    .slice(0, config.tamanoBoceto)
    .map(fila => {
      const datos = Object.fromEntries(['oro', 'generales', 'subidaSemanal'].map(campo => {
        const recientes = fila.grupo.map(item => estadistica(item, campo, ahora, config.vigenciaDias))
          .filter(Boolean)
          .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
        return [campo, recientes[0] ?? null];
      }));
      return { ...fila, datos };
    });
  const umbrales = {
    oro: umbral(previo, 'oro', config.oroAlto),
    generales: umbral(previo, 'generales', config.generalesAltos),
  };
  const boceto = previo.map(({ candidato, alias, cercania, grupo, datos, distanciaVerificada }, indice) => ({
    ordenDistancia: indice + 1,
    alias,
    player_id: texto(candidato.player_id) || null,
    world,
    ciudad: cercania.ciudad,
    propiaMasCercana: cercania.propia,
    distancia: redondear(cercania.distancia),
    distanciaVerificada,
    actividad: clasificarActividad(grupo, datos, umbrales),
  }));
  const activos = boceto.filter(candidato => candidato.actividad.estado === 'activo_probable');
  const seleccionados = activos.slice(0, config.maxCandidatos);
  return { world, fecha, configuracion: config, umbrales, boceto, candidatos: seleccionados, excluidos };
}

export function calcularCupo({
  nivelesMuseos, sumaNivelesMuseos, total, libres, acuerdosVigentes, ofertasPendientes, nuevasOfertasDisponibles,
  enviosPorConciliarNoContados = 0, source_ref,
} = {}) {
  const esRecuento = valor => Number.isSafeInteger(valor) && valor >= 0;
  if (!texto(source_ref) || !esRecuento(enviosPorConciliarNoContados)) return null;

  const suma = Array.isArray(nivelesMuseos) && nivelesMuseos.every(esRecuento)
    ? nivelesMuseos.reduce((acumulado, nivel) => acumulado + nivel, 0) : undefined;
  const capacidad = [sumaNivelesMuseos, suma, total].find(esRecuento);
  const huecos = esRecuento(capacidad) && esRecuento(acuerdosVigentes)
    ? Math.max(0, capacidad - acuerdosVigentes) : libres;
  const limites = [];
  if (esRecuento(nuevasOfertasDisponibles)) limites.push(nuevasOfertasDisponibles);
  if (esRecuento(ofertasPendientes) && esRecuento(huecos)) {
    limites.push(huecos - ofertasPendientes);
  }
  if (limites.length === 0) return null;
  return Math.max(0, Math.min(...limites) - enviosPorConciliarNoContados);
}

export function crearBorrador({ account_id, world, remitente, candidato, cuerpo } = {}) {
  const destino = candidato?.ciudad;
  if (!texto(account_id) || !texto(world) || !texto(remitente?.alias) || !texto(candidato?.alias)
      || world !== candidato.world || jugadorIgual(remitente, candidato)
      || !coordenadas(destino) || !texto(destino.nombre)) {
    throw new Error('Identidad, destinatario o coordenadas sin resolver');
  }
  if (candidato.actividad?.estado !== 'activo_probable') {
    throw new Error('El destinatario requiere una señal de actividad para preparar una oferta');
  }
  if (cuerpo === undefined) {
    const url = new URL('../../operativo-diplomat/references/plantillas.json', import.meta.url);
    const { templates } = JSON.parse(readFileSync(url, 'utf8'));
    const plantilla = templates.find(item => item.id === 'oferta-cultural').text;
    const valores = {
      JUGADOR: texto(candidato.alias),
      REMITENTE: texto(remitente.alias) + (texto(remitente.alianza) ? ' (' + texto(remitente.alianza) + ')' : ''),
    };
    cuerpo = plantilla.replace(/\{\{(JUGADOR|REMITENTE)\}\}/g, (_, campo) => valores[campo]);
  }
  if (!texto(cuerpo)) throw new Error('Falta el cuerpo de la oferta');
  return {
    account_id, world,
    destinatario: { alias: texto(candidato.alias), player_id: texto(candidato.player_id) || null },
    ciudad: { id: texto(destino.id) || null, nombre: texto(destino.nombre), x: destino.x, y: destino.y },
    asunto: ASUNTO,
    cuerpo: cuerpo.trim(),
  };
}

function coordenadaVisible(ciudad) {
  return '[' + ciudad.x + ':' + ciudad.y + ']';
}

export function pasosOferta(borrador) {
  return [
    { control: 'Ver mundo' },
    { control: 'Coordenadas', x: borrador.ciudad.x, y: borrador.ciudad.y },
    { control: 'Abrir isla', coordenadas: coordenadaVisible(borrador.ciudad) },
    { control: 'Abrir ciudad', ciudad: borrador.ciudad.nombre, jugador: borrador.destinatario.alias },
    { control: 'Enviar mensaje', panel: 'izquierdo' },
    { control: 'Tipo de mensaje', asunto: ASUNTO, cuerpo: borrador.cuerpo },
    { control: 'Enviar' },
  ];
}

function huellaOferta(borrador) {
  // La clave por cuenta y destinatario permanece estable entre ciudades y turnos.
  return 'cultural:' + createHash('sha256').update(JSON.stringify([
    borrador.account_id, borrador.world, clave(borrador.destinatario.alias),
  ])).digest('hex');
}

export function crearAccion(borrador) {
  const id = huellaOferta(borrador);
  const { ciudad, destinatario } = borrador;
  const target = { player_alias: destinatario.alias, island: coordenadaVisible(ciudad) };
  if (destinatario.player_id) target.player_id = destinatario.player_id;
  if (ciudad.id) target.city_id = ciudad.id;
  return {
    id,
    idempotency_key: id,
    domain: 'diplomacy',
    module_id: 'operativo-diplomat',
    action_type: 'offer_cultural_treaty',
    instructions: ASUNTO + ' a ' + destinatario.alias + ', ' + ciudad.nombre + ' ' + target.island + '.\n\n' + borrador.cuerpo,
    costs_known: true,
    cost_source_ref: 'note:ops-module-diplomat-cultural-v1',
    claims: {},
    depends_on: [],
    preconditions: ['Destinatario comprobado, cupo de museo vigente y tratado previo conciliado'],
    evidence_required: 'Oferta en Enviados o solicitud saliente de museo, vinculada al destinatario',
    diplomacy: { kind: 'negotiate', target },
    order_effect: { origin_id: borrador.account_id, target_id: clave(destinatario.alias), parameters: { type: 'cultural' } },
    approval_requirement: 'Visto bueno para el destinatario, el tipo de mensaje y el texto de la oferta',
  };
}

function mismoAlcance(a, b) {
  return a?.account_id === b.account_id && a?.world === b.world;
}

export function idRegistroTurnoCultural(cicloId) {
  if (typeof cicloId !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,79}$/i.test(cicloId)) {
    throw new Error('Falta el identificador estable del turno');
  }
  return 'ops-diplomat-cultural-turno-' + cicloId;
}

function autorizacionDeCampana(nota, alcance) {
  if (!mismoAlcance(nota, alcance) || nota?.module_id !== 'operativo-diplomat-cultural'
      || nota.envio_por_turno?.enabled !== true) return null;
  const autorizacion = nota.envio_por_turno.authorization;
  if (autorizacion?.subject !== ASUNTO || !texto(autorizacion.reference) || !texto(autorizacion.template)
      || !Number.isFinite(Date.parse(autorizacion.observed_at)) || !texto(autorizacion.remitente?.alias)
      || !Array.isArray(autorizacion.candidates) || !autorizacion.candidates.length) return null;
  return autorizacion;
}

function textoAutorizado(autorizacion, candidato) {
  const { alias, alianza } = autorizacion.remitente;
  const valores = { JUGADOR: candidato.alias, REMITENTE: alias + (texto(alianza) ? ' (' + alianza + ')' : '') };
  return autorizacion.template.replace(/\{\{(JUGADOR|REMITENTE)\}\}/g, (_, campo) => valores[campo]).trim();
}

function jugadoresDelTurno(registro, alcance, cicloId) {
  idRegistroTurnoCultural(cicloId);
  if (registro === null) return [];
  if (!mismoAlcance(registro, alcance) || registro.cycle_id !== cicloId
      || !Array.isArray(registro.jugadores) || registro.jugadores.some(alias => !texto(alias))) {
    throw new Error('El registro de ofertas no corresponde a este turno');
  }
  return registro.jugadores;
}

export function planificarLoteCultural({ account_id, world, cycle_id, nota, registro, contactos, cupo }) {
  const alcance = { account_id, world };
  const autorizacion = autorizacionDeCampana(nota, alcance);
  if (!autorizacion) return { estado: 'desactivado', ofertas: [] };
  const jugadores = new Set(jugadoresDelTurno(registro, alcance, cycle_id).map(clave));
  const limite = Math.max(0, MAX_CULTURALES_POR_TURNO - jugadores.size);
  if (!limite) return { estado: 'limite_del_turno', ofertas: [] };
  const disponibles = calcularCupo(cupo);
  if (!disponibles) return { estado: disponibles === 0 ? 'museo_sin_hueco' : 'cupo_sin_verificar', ofertas: [] };
  if (!Array.isArray(contactos)) return { estado: 'seguimiento_sin_verificar', ofertas: [] };
  const ofertas = [];
  for (const candidato of autorizacion.candidates) {
    const alias = clave(candidato?.alias);
    if (!alias || jugadores.has(alias)) continue;
    const coincidencias = contactos.filter(contacto => clave(contacto.alias) === alias);
    if (coincidencias.length !== 1 || !CONTACTABLES.has(clave(coincidencias[0].estado))
        || !mismaCiudad(coincidencias[0].ciudad, candidato.ciudad)) continue;
    const borrador = crearBorrador({
      ...alcance, remitente: autorizacion.remitente,
      candidato: { ...candidato, world, actividad: { estado: 'activo_probable' } },
      cuerpo: textoAutorizado(autorizacion, candidato),
    });
    ofertas.push({ borrador, accion: crearAccion(borrador), authorization_ref: autorizacion.reference });
    jugadores.add(alias);
    if (ofertas.length >= Math.min(disponibles, limite)) break;
  }
  return { estado: ofertas.length ? 'listo' : 'sin_candidatos_pendientes', ofertas };
}

function verificarOfertaEnCampana(nota, borrador, referencia) {
  const a = autorizacionDeCampana(nota, borrador);
  if (!a) throw new Error('El envío cultural está desactivado o falta la autorización de la campaña');
  const candidato = a.candidates.find(item => clave(item?.alias) === clave(borrador.destinatario.alias));
  if (a.reference !== referencia || !candidato || !mismaCiudad(candidato.ciudad, borrador.ciudad)
      || borrador.asunto !== a.subject || borrador.cuerpo !== textoAutorizado(a, candidato)) {
    throw new Error('Esta oferta no coincide con los destinatarios y el texto autorizados');
  }
}

async function reservarEnTurno(turno, borrador, referencia) {
  verificarOfertaEnCampana(await turno.leerControl(), borrador, referencia);
  const { cycle_id } = turno;
  const { revision, registro } = await turno.leerRegistro();
  const jugadores = jugadoresDelTurno(registro, borrador, cycle_id);
  if (jugadores.some(alias => clave(alias) === clave(borrador.destinatario.alias))) {
    throw new Error('Este jugador ya tiene una oferta reservada en el turno');
  }
  if (new Set(jugadores.map(clave)).size >= MAX_CULTURALES_POR_TURNO) {
    throw new Error('El turno alcanzó diez destinatarios');
  }
  const nuevo = {
    schema_version: '1.0.0', account_id: borrador.account_id, world: borrador.world, cycle_id,
    jugadores: [...jugadores, borrador.destinatario.alias],
  };
  if (await turno.guardarRegistro(nuevo, revision) !== true) {
    throw new Error('Cambió el registro cultural del turno. Releer antes de preparar otra oferta');
  }
}

async function verificarSesion(vista, borrador) {
  const sesion = await vista.leerSesion();
  if (!mismoAlcance(sesion, borrador)) throw new Error('La sesión no corresponde a la cuenta y mundo del borrador');
}

function verificarFormulario(formulario, borrador, preparado = false) {
  if (!jugadorIgual(formulario?.destinatario, borrador.destinatario)
      || (preparado && (formulario.asunto !== ASUNTO || formulario.cuerpo !== borrador.cuerpo))) {
    throw new Error('El destinatario, el asunto o el texto del formulario no coinciden');
  }
}

export async function prepararOfertaCultural(vista, borrador) {
  await verificarSesion(vista, borrador);
  await vista.verMundo();
  await vista.buscarCoordenadas(borrador.ciudad.x, borrador.ciudad.y);
  const isla = await vista.abrirIsla();
  if (isla?.x !== borrador.ciudad.x || isla?.y !== borrador.ciudad.y) {
    throw new Error('La isla abierta no coincide con las coordenadas');
  }
  const ciudades = await vista.leerCiudades();
  const coincidencias = ciudades.filter(ciudad =>
    (!borrador.ciudad.id || ciudad.id === borrador.ciudad.id)
    && texto(ciudad.nombre).normalize('NFC') === texto(borrador.ciudad.nombre).normalize('NFC')
    && jugadorIgual(ciudad.jugador, borrador.destinatario));
  if (coincidencias.length !== 1) throw new Error('La ciudad y su propietario requieren una coincidencia única');
  await vista.abrirCiudad(coincidencias[0]);
  await vista.abrirMensaje();
  verificarFormulario(await vista.leerFormulario(), borrador);
  await vista.seleccionarAsunto(ASUNTO);
  await vista.escribirCuerpo(borrador.cuerpo);
  verificarFormulario(await vista.leerFormulario(), borrador, true);
  return borrador;
}

export function conciliarOferta(intento, evidencia) {
  const fechaEvidencia = Date.parse(evidencia?.observed_at);
  if (!mismoAlcance(evidencia, intento) || !jugadorIgual(evidencia.destinatario, intento.destinatario)
      || !texto(evidencia.source_ref) || !(fechaEvidencia >= Date.parse(intento.observed_at))) return intento;
  const resultados = {
    oferta_enviada: ['issued', 'Solicitud enviada'],
    tratado_en_museo: ['confirmed', 'Aceptado'],
    rechazo_confirmado: ['rejected', 'Rechazado'],
    ausencia_de_efecto_verificada: ['failed_no_effect', 'Borrador listo'],
  };
  if (!PENDIENTES.has(intento.status) || !Object.hasOwn(resultados, evidencia.tipo)) return intento;
  if (intento.status === 'issued' && evidencia.tipo === 'ausencia_de_efecto_verificada') return intento;
  const [status, estado] = resultados[evidencia.tipo];
  return { ...intento, status, estado, evidence_ref: evidencia.source_ref, evidence_at: evidencia.observed_at };
}

export async function confirmarOfertaCultural(vista, borrador, { autorizacion, diario, turno, modo = 'manual' } = {}) {
  const accion = crearAccion(borrador);
  if (!['manual', 'authorized_adapter'].includes(modo)) throw new Error('Modo de entrega desconocido');
  if (!mismoAlcance(autorizacion, borrador) || !texto(autorizacion.reference)
      || !isDeepStrictEqual(autorizacion.action, accion)) {
    throw new Error('Falta la autorización de EXECUTOR para esta oferta exacta');
  }
  const huella = accion.idempotency_key;
  const anterior = await diario.leer(huella);
  if (anterior && !REABIERTOS.has(anterior.status)) return anterior;
  await verificarSesion(vista, borrador);
  const cupo = calcularCupo(await vista.leerCupo());
  if (cupo === null) throw new Error('Falta verificar el saldo de nuevas solicitudes culturales');
  if (cupo === 0) throw new Error('El cupo acumulado de solicitudes culturales está agotado');
  const control = await vista.leerFormulario();
  verificarFormulario(control, borrador, true);
  if (control.puedeEnviar !== true) throw new Error('El botón Enviar no está habilitado');
  if (modo === 'authorized_adapter' && typeof vista.pulsarEnviar !== 'function') {
    throw new Error('Falta el control de envío del adaptador autorizado');
  }
  if (turno) await reservarEnTurno(turno, borrador, autorizacion.reference);
  const intento = {
    ...borrador, idempotency_key: huella, authorization_ref: autorizacion.reference,
    execution_mode: modo, observed_at: new Date().toISOString(),
    status: modo === 'manual' ? 'manual_pending' : 'dispatch_pending',
    estado: 'Envío por conciliar',
    ...(turno && { cycle_id: turno.cycle_id }),
  };
  if (await diario.reservar(huella, intento, { anterior, cupo }) !== true) {
    throw new Error('El diario o el cupo cambiaron. Conciliar antes de repetir la oferta');
  }
  if (modo === 'manual' && !turno) return intento;
  try {
    await verificarSesion(vista, borrador);
    const vigente = await vista.leerFormulario();
    verificarFormulario(vigente, borrador, true);
    if (vigente.puedeEnviar !== true) throw new Error('El botón Enviar dejó de estar habilitado');
    if (turno) verificarOfertaEnCampana(await turno.leerControl(), borrador, autorizacion.reference);
  } catch (error) {
    const fallo = { ...intento, status: 'failed_no_effect', estado: 'Borrador listo', motivo: error.message };
    await diario.guardar(huella, fallo);
    return fallo;
  }
  if (modo === 'manual') return intento;
  let recibo = { ...intento, status: 'unknown' };
  try {
    await vista.pulsarEnviar();
    const evidencia = await vista.leerSalida(intento);
    recibo = conciliarOferta(recibo, evidencia);
  } catch {
    // El diario conserva la intención para conciliar un envío sin comprobante.
  }
  await diario.guardar(huella, recibo);
  return recibo;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [comando, ruta] = process.argv.slice(2);
  const ejecutar = {
    ranking: ordenarCandidatos,
    cupo: calcularCupo,
    lote: planificarLoteCultural,
    borrador: entrada => {
      const borrador = crearBorrador(entrada);
      return { borrador, pasos: pasosOferta(borrador), accion: crearAccion(borrador) };
    },
    conciliar: entrada => conciliarOferta(entrada.intento, entrada.evidencia),
  };
  try {
    if (!Object.hasOwn(ejecutar, comando) || !ruta) throw new Error('Uso: tratados-culturales.mjs ranking|cupo|lote|borrador|conciliar entrada.json');
    const entrada = JSON.parse(readFileSync(ruta === '-' ? 0 : ruta, 'utf8'));
    console.log(JSON.stringify(ejecutar[comando](entrada), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
