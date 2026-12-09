import { setTimeout as esperar } from 'node:timers/promises';

const BOTONES = Object.freeze({
  resource: '#resourceSubmitButton',
  tradegood: '#tradegoodSubmitButton',
  favour: '#favourSubmitButton',
});
const RECURSOS = new Set(['wood', 'wine', 'marble', 'glass', 'sulfur']);
const PLAY = /^(?:Play(?: video)?|Reproducir(?: v[ií]deo)?)$/iu;
const MARCA_TIEMPO = /^(?:(\d+):)?(\d+):(\d{2})$/u;

function segundo(texto) {
  const partes = texto?.trim().match(MARCA_TIEMPO);
  if (!partes || Number(partes[3]) >= 60 || (partes[1] && Number(partes[2]) >= 60)) return null;
  return Number(partes[1] || 0) * 3600 + Number(partes[2]) * 60 + Number(partes[3]);
}

function inspeccionar({ ficha, botones, recurso }) {
  const url = new URL(location.href);
  if (url.protocol !== 'https:' || url.hostname !== ficha.servidor + '.ikariam.gameforge.com') {
    return { estado: 'identidad_no_verificada' };
  }

  const visible = el => Boolean(el?.getClientRects().length)
    && getComputedStyle(el).visibility === 'visible'
    && getComputedStyle(el).opacity !== '0';
  const texto = el => visible(el) ? el.innerText.replace(/\s+/gu, ' ').trim() : null;
  const perfiles = Array.from(document.querySelectorAll('a[href*="view=optionsAccount"]'));
  const perfilVerificado = perfiles.some(el => visible(el)
    && [el.title, el.getAttribute('aria-label'), texto(el)].includes(ficha.alias));
  const intendencia = document.querySelector('#worldmap #locations #js_CityPosition0Link[href]');
  const id = visible(intendencia) ? new URL(intendencia.href).searchParams.get('cityId') : null;
  if (!perfilVerificado || id !== String(ficha.city_id)) return { estado: 'identidad_no_verificada' };

  if (recurso) {
    const fila = document.getElementById('js_GlobalMenu_production_' + recurso + '_adVideoBonus');
    const valor = texto(fila?.cells?.[1])?.match(/^(\d+)\s*%$/u);
    return {
      estado: valor && texto(fila?.cells?.[0]) === 'Teatro de Proyección:'
        ? 'bonificacion_observada' : 'tooltip_no_verificado',
      city_id: id,
      recurso,
      porcentaje: valor ? Number(valor[1]) : null,
    };
  }

  const raiz = document.querySelector('#cinema_c #cinema');
  if (texto(raiz?.querySelector('#js_mainBoxHeaderTitle')) !== 'Teatro de Proyección') {
    return { estado: 'teatro_cerrado', city_id: id };
  }

  const ofertas = Object.entries(botones).map(([offer_id, selector]) => {
    const boton = raiz.querySelector(selector);
    const tarjeta = boton?.closest('li') ?? boton?.parentElement;
    const habilitada = visible(boton) && !boton.matches(':disabled')
      && !boton.closest('[inert], [aria-disabled="true"], .disabled, .button_disabled');
    return { offer_id, visible: visible(boton), habilitada, detalle: texto(tarjeta) };
  });
  const encabezadoAviso = Array.from(raiz.querySelectorAll('h4'))
    .find(el => /no hay proyecciones disponibles/iu.test(texto(el) ?? ''));
  const reproductor = raiz.querySelector('iframe#player');
  return {
    estado: 'teatro_abierto',
    city_id: id,
    ofertas,
    aviso_general: texto(encabezadoAviso?.parentElement),
    reproductor: visible(reproductor) ? {
      titulo: reproductor.title || null,
      actual: texto(raiz.querySelector('#videoTime')),
      duracion: texto(raiz.querySelector('#videoLength')),
    } : null,
  };
}

async function leerPantalla(tab, ficha, recurso) {
  if (!ficha?.alias || !/^[a-z0-9-]+$/u.test(ficha.servidor ?? '')
    || !/^\d+$/u.test(String(ficha.city_id ?? ''))) {
    throw new Error('Se requieren el alias, el servidor y la ciudad esperados.');
  }
  const lectura = await tab.playwright.evaluate(inspeccionar, { ficha, botones: BOTONES, recurso });
  return { ...lectura, observado_en: new Date().toISOString() };
}

export const leerTeatro = (tab, ficha) => leerPantalla(tab, ficha);

export function leerBonificacionTeatro(tab, ficha, recurso) {
  if (!RECURSOS.has(recurso)) throw new Error('Se requiere un recurso de la barra de la ciudad.');
  return leerPantalla(tab, ficha, recurso);
}

export function ofertasDisponibles(lectura) {
  if (lectura?.estado !== 'teatro_abierto' || lectura.reproductor) return [];
  return lectura.ofertas.filter(oferta => oferta.visible && oferta.habilitada);
}

export function progresoVideo(reproductor, multimedia) {
  const actual = Math.max(segundo(reproductor?.actual) ?? 0, multimedia?.currentTime ?? 0);
  const duracionVisible = segundo(reproductor?.duracion);
  const duracion = duracionVisible > 0 ? duracionVisible : multimedia?.duration ?? null;
  const avanzo = Number.isFinite(actual) && actual > 0;
  return {
    actual,
    duracion,
    avanzo,
    termino: avanzo && (multimedia?.ended === true || (duracion > 0 && actual >= duracion)),
    error: multimedia?.error ?? null,
  };
}

function coincidePremio(premio, { offer_id, city_id, started_at }) {
  if (!premio?.source_ref || premio.offer_id !== offer_id
    || !(Date.parse(premio.observed_at) >= Date.parse(started_at))) return false;
  if (offer_id === 'favour') {
    return (premio.tipo === 'abono_favor' && premio.cantidad === 50)
      || (premio.tipo === 'saldo_favor'
        && Number.isSafeInteger(premio.antes) && Number.isSafeInteger(premio.despues)
        && premio.despues - premio.antes === 50);
  }
  return String(premio.city_id) === city_id && premio.tipo === 'bonificacion_produccion'
    && premio.porcentaje === 10 && premio.activacion_verificada === true;
}

async function leerMultimedia(tab) {
  try {
    const video = tab.playwright.frameLocator('#cinema iframe#player').locator('video');
    if (await video.count() !== 1) return null;
    return await video.evaluate(el => ({
      currentTime: el.currentTime,
      duration: Number.isFinite(el.duration) ? el.duration : null,
      ended: el.ended,
      paused: el.paused,
      error: el.error?.code ?? null,
    }), null, { timeout: 2500 });
  } catch {
    // El contador de Ikariam sigue siendo evidencia cuando el iframe no expone el vídeo.
    return null;
  }
}

async function observarVideo(tab, ficha, primero, esperaInicialMs) {
  const inicio = Date.now();
  let ultimoAvance = inicio;
  let ultimo = progresoVideo(primero.reproductor);
  let finMaximo = inicio + Math.max(180_000, (ultimo.duracion ?? 0) * 1000 + 60_000);

  while (Date.now() <= finMaximo && Date.now() - ultimoAvance < esperaInicialMs) {
    await esperar(900);
    const lectura = await leerTeatro(tab, ficha);
    if (lectura.estado === 'identidad_no_verificada') {
      return { estado: lectura.estado, progreso: ultimo, lectura };
    }
    if (!lectura.reproductor) return { estado: 'reproductor_cerrado', progreso: ultimo, lectura };
    const progreso = progresoVideo(lectura.reproductor, await leerMultimedia(tab));
    if (progreso.error || progreso.termino) {
      return { estado: progreso.termino ? 'video_completo' : 'error_reproductor', progreso, lectura };
    }
    if (progreso.duracion > 0) finMaximo = Math.max(finMaximo, inicio + progreso.duracion * 1000 + 60_000);
    if (progreso.actual > ultimo.actual) {
      ultimo = progreso;
      ultimoAvance = Date.now();
    }
  }
  return { estado: ultimo.avanzo ? 'reproduccion_interrumpida' : 'sin_avance', progreso: ultimo };
}

/**
 * La escritura con revisión y la comprobación del premio pertenecen al ejecutor.
 * reservarIntento devuelve true solo tras guardar una intención equivalente única.
 * confirmarRecompensa devuelve evidencia fechada del juego, incluido el abono si lo hubo.
 */
export async function reproducirProyeccion(tab, {
  ficha, offer_id, cycle_id, reservarIntento, confirmarRecompensa, esperaInicialMs = 45_000,
}) {
  if (!Object.hasOwn(BOTONES, offer_id) || !cycle_id || !ficha?.account_id
    || typeof reservarIntento !== 'function' || typeof confirmarRecompensa !== 'function'
    || !Number.isFinite(esperaInicialMs) || esperaInicialMs <= 0) {
    throw new Error('Se requieren una oferta conocida, un ciclo, una reserva y una comprobación del premio.');
  }

  const antes = await leerTeatro(tab, ficha);
  if (antes.reproductor) return { estado: 'conciliacion_pendiente', lectura: antes };
  if (!ofertasDisponibles(antes).some(oferta => oferta.offer_id === offer_id)) {
    return { estado: 'oferta_no_habilitada', lectura: antes };
  }

  const ciudad = String(ficha.city_id);
  const alcance = offer_id === 'favour' ? 'cuenta' : ciudad;
  const intento = {
    account_id: ficha.account_id, server_code: ficha.servidor, city_id: ciudad, cycle_id, offer_id,
    effect_key: [ficha.servidor, ficha.account_id, 'projection', alcance, offer_id].join(':'),
    started_at: antes.observado_en,
  };
  if (await reservarIntento(intento) !== true) return { estado: 'conciliacion_pendiente', intento };

  const escena = tab.playwright.locator('#cinema');
  try {
    const relectura = await leerTeatro(tab, ficha);
    if (!ofertasDisponibles(relectura).some(oferta => oferta.offer_id === offer_id)) {
      return { estado: 'oferta_cambio_antes_del_clic', intento, lectura: relectura };
    }
    await escena.locator(BOTONES[offer_id]).click({ timeout: 5000 });
    const marco = escena.locator('iframe#player');
    await marco.waitFor({ state: 'visible', timeout: 12_000 });

    const inicio = await leerTeatro(tab, ficha);
    if (!inicio.reproductor) return { estado: 'reproductor_no_verificado', intento, lectura: inicio };
    const multimedia = await leerMultimedia(tab);
    if (multimedia?.paused !== false && !progresoVideo(inicio.reproductor, multimedia).avanzo) {
      // Play está dentro del iframe. El control de Ikariam videoButton es el volumen.
      await tab.playwright.frameLocator('#cinema iframe#player')
        .getByRole('button', { name: PLAY }).filter({ visible: true }).click({ timeout: 9000 });
    }

    const resultado = await observarVideo(tab, ficha, inicio, esperaInicialMs);
    if (resultado.estado !== 'video_completo' && resultado.estado !== 'reproductor_cerrado') {
      return { ...resultado, intento };
    }
    const premio = await confirmarRecompensa({ intento, resultado });
    return coincidePremio(premio, intento)
      ? { ...resultado, estado: 'premio_verificado', intento, premio }
      : { ...resultado, estado: 'premio_pendiente_de_verificacion', intento };
  } catch (error) {
    return { estado: 'resultado_pendiente_de_conciliar', intento, motivo: String(error.message ?? error) };
  }
}
