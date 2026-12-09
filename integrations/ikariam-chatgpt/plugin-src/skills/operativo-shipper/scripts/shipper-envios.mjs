/**
 * SHIPPER · Envíos entre ciudades propias de Jugador de ejemplo en Atlas (ES).
 *
 * Importar estas funciones en el controlador de ChatGPT Work y pasarles el
 * objeto de pestaña de Ikariam. Usa url, goto, reload y playwright.
 * Importar el archivo por sí solo no opera el juego.
 *
 * const previsionDestino = { id: proyeccion.id, destinoId: "6002", espacio: huecoSeguroPorMaterial };
 * Usa planificarTurnoMercante para repartir la flota común entre objetivos.
 * planificarEnviosParalelos sigue disponible para un solo destino.
 * const carga = planificarCarga({ madera: 11397 }, {
 *   disponibleOrigen: { madera: 25000 }, espacioDestino: previsionDestino.espacio, capacidadFlota: 11500,
 * });
 * const plan = await prepararEnvio(tab, {
 *   id: "orden-001",
 *   jugador: ficha.player_name,
 *   origen: "6001",
 *   destino: "6002",
 *   recursos: carga.recursos,
 *   previsionDestino,
 *   maxMercantes: 23
 * });
 *
 * Para una orden de envío seleccionada y autorizada en el turno, EXECUTOR pasa
 * el ID de la acción y el diario de despachos respaldado por ops-state-v1.
 * Solo confirmarEnvio pulsa el botón.
 *
 * const recibo = await confirmarEnvio(tab, plan, {
 *   idAutorizado: plan.orden.id,
 *   diario
 * });
 * En un turno posterior, seguirEnvio(tab, recibo) aprovecha Flota mercante
 * si ya está abierta. La entrega se concilia con evidencia del movimiento
 * cuando aparezca en el trabajo habitual.
 *
 * El diario implementa leer(id), reservar(id, intento), que devuelve true
 * solo al crear la intención de forma atómica, y guardar(id, recibo).
 * crearDiarioLocal proporciona esa interfaz para pruebas locales. En juego,
 * la reserva y la intención comparten la escritura central de EXECUTOR.
 *
 * Interfaz contrastada en Atlas, 27/11/2026, con doce puertos de ocho ciudades,
 * dos borradores y Flota mercante sin expediciones activas. El envío real
 * y la lectura de un movimiento activo requieren evidencia en una ejecución
 * posterior. Los tiempos del formulario son estimaciones de Ikariam.
 *
 * Desde el 30/11/2026, prepararEnvio usa el menú lateral Transportar de forma
 * preferente. El predictor cuenta desde la primera fila y omite el origen,
 * conservando el orden del selector de ciudades propias. posicionPuerto
 * permite elegir el acceso por puerto y obtener la velocidad de carga.
 */

const ATLAS = "https://s74-es.ikariam.gameforge.com";
const ESPERA_MS = 15000;
const BLOQUE_CARGA = 500;
const CAMPOS = Object.freeze({
  madera: "wood",
  vino: "wine",
  marmol: "marble",
  cristal: "glass",
  azufre: "sulfur",
});
const RECURSOS_POR_CAMPO = Object.freeze({
  ...Object.fromEntries(Object.entries(CAMPOS).map(([recurso, campo]) => [campo, recurso])),
  crystal: "cristal",
});
const SELECTOR_PUERTOS = 'a[id^="js_CityPosition"][title^="Puerto comercial ("]';
const LANZADOR_TRANSPORTE = "ul.menu_slots > li.transportLauncher";
const PANEL_TRANSPORTE = "#js_transportPanel";
const FILAS_TRANSPORTE = PANEL_TRANSPORTE + " .transportPanel_city";
const ICONO_BIENES = 'a.action_transport[title="Transportar bienes"]';
const FORMULARIO = "#transportForm";
const BOTON_ENVIO = FORMULARIO + ' input#submit[type="submit"]';
const PESTANAS_EN_USO = new WeakSet();

function normalizar(texto) {
  return String(texto ?? "").trim().replace(/\s+/g, " ").normalize("NFC");
}

function enteroVisible(texto, etiqueta) {
  const valor = normalizar(texto);
  if (!/^(?:\d+|\d{1,3}(?:[ .]\d{3})+)$/.test(valor)) {
    throw new Error("Cifra no verificable para " + etiqueta + ": " + valor);
  }
  const numero = Number(valor.replace(/[ .]/g, ""));
  if (!Number.isSafeInteger(numero)) throw new Error("Cifra fuera de rango: " + etiqueta);
  return numero;
}

export function duracionEnSegundos(texto) {
  const valor = normalizar(texto).toLowerCase();
  if (/^\d+:[0-5]\d:[0-5]\d$/.test(valor)) {
    const [horas, minutos, segundos] = valor.split(":").map(Number);
    return horas * 3600 + minutos * 60 + segundos;
  }
  if (!/^(?:\d+\s*d\s*)?(?:\d+\s*h\s*)?(?:\d+\s*m\s*)?(?:\d+\s*s)?$/.test(valor) || !valor) {
    throw new Error("Duración no reconocida: " + valor);
  }
  const unidad = { d: 86400, h: 3600, m: 60, s: 1 };
  return [...valor.matchAll(/(\d+)\s*([dhms])/g)]
    .reduce((total, [, cantidad, sufijo]) => total + Number(cantidad) * unidad[sufijo], 0);
}

function fechaServidor(texto) {
  const partes = normalizar(texto).match(
    /^(\d{2})\.(\d{2})\.(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) (CET|CEST)$/
  );
  if (!partes) throw new Error("La hora del servidor no está disponible");
  const [, dia, mes, ano, hora, minuto, segundo, zona] = partes;
  const desfase = zona === "CEST" ? 2 : 1;
  return Date.UTC(+ano, +mes - 1, +dia, +hora - desfase, +minuto, +segundo);
}

function ciudadDesdeTitulo(titulo, id) {
  const partes = normalizar(titulo).match(/^\[(\d+):(\d+)\] (.+)$/);
  if (!partes || !/^\d+$/.test(String(id))) {
    throw new Error("Ciudad no identificada: " + normalizar(titulo));
  }
  return { id: String(id), x: Number(partes[1]), y: Number(partes[2]), nombre: partes[3] };
}

function seleccionarCiudad(ciudades, referencia) {
  const buscada = normalizar(referencia);
  const candidatas = ciudades.filter(ciudad =>
    ciudad.id === buscada || ciudad.nombre.toLocaleLowerCase("es") === buscada.toLocaleLowerCase("es")
  );
  if (candidatas.length !== 1) {
    throw new Error("Indica el nombre inequívoco o el ID de una ciudad propia: " + buscada);
  }
  return candidatas[0];
}

/** Recibe las ciudades propias en el orden del selector. La primera fila es 1. */
export function predecirFilaTransporte(ciudades, origenId, destinoId) {
  const origen = ciudades.findIndex(ciudad => String(ciudad.id) === String(origenId));
  const destino = ciudades.findIndex(ciudad => String(ciudad.id) === String(destinoId));
  if (origen < 0 || destino < 0 || origen === destino) {
    throw new Error("Elige dos ciudades propias distintas del selector");
  }
  return destino < origen ? destino + 1 : destino;
}

async function conPestana(tab, trabajo) {
  if (PESTANAS_EN_USO.has(tab)) throw new Error("SHIPPER está usando esta pestaña");
  PESTANAS_EN_USO.add(tab);
  try {
    return await trabajo();
  } finally {
    PESTANAS_EN_USO.delete(tab);
  }
}

async function leerCiudadesPropias(tab, jugadorEsperado) {
  const jugador = normalizar(jugadorEsperado);
  if (!jugador) throw new Error("Indica el jugador verificado de la cuenta");
  const url = await tab.url();
  if (!url || new URL(url).origin !== ATLAS) throw new Error("Abre la sesión de Atlas (ES)");
  const vista = await tab.playwright.evaluate(() => ({
    jugador: document.querySelector("#avatarPictureSmall")?.parentElement
      ?.querySelector("a[title]")?.title,
    ciudades: [...document.querySelectorAll("#dropDown_js_citySelectContainer li.ownCity[selectvalue]")]
      .map(fila => ({
        id: fila.getAttribute("selectvalue"),
        titulo: fila.querySelector("a[title]")?.title,
      })),
  }));
  if (normalizar(vista.jugador) !== jugador || !vista.ciudades.length) {
    throw new Error("No se ha identificado la cuenta de " + cuenta + " en Atlas");
  }
  return vista.ciudades.map(({ id, titulo }) => ciudadDesdeTitulo(titulo, id));
}

async function abrirCiudad(tab, ciudad) {
  const url = new URL("/", ATLAS);
  url.search = new URLSearchParams({ view: "city", cityId: ciudad.id, currentCityId: ciudad.id });
  if (await tab.url() === url.href) {
    await tab.reload();
  } else {
    await tab.goto(url.href);
  }
  await tab.playwright.locator("#js_citySelectContainer a").waitFor({ state: "visible", timeout: ESPERA_MS });
  const vista = await tab.playwright.evaluate(selector => ({
    seleccion: document.querySelector("#js_citySelectContainer a")?.title,
    rastro: document.querySelector("#breadcrumbs")?.innerText,
    muelles: [...document.querySelectorAll(selector)].map(a => ({
      id: a.id,
      titulo: a.title,
      enlace: a.getAttribute("href"),
    })),
  }), SELECTOR_PUERTOS);
  const etiqueta = "[" + ciudad.x + ":" + ciudad.y + "] " + ciudad.nombre;
  if (normalizar(vista.seleccion) !== etiqueta
      || normalizar(vista.rastro).split(/\s*>\s*/).at(-1) !== ciudad.nombre) {
    throw new Error("El selector y el mapa no coinciden con " + etiqueta);
  }
  return vista.muelles.flatMap(({ id, titulo, enlace }) => {
    if (!enlace || !/^js_CityPosition\d+Link$/.test(id)) return [];
    const puerto = new URL(enlace, ATLAS);
    const posicion = puerto.searchParams.get("position");
    if (puerto.origin !== ATLAS || puerto.searchParams.get("view") !== "port"
        || puerto.searchParams.get("cityId") !== ciudad.id || !/^\d+$/.test(posicion ?? "")) return [];
    return [{ id, titulo, posicion: Number(posicion) }];
  }).sort((a, b) => a.posicion - b.posicion);
}

async function abrirPuerto(tab, muelle, ciudad) {
  const control = tab.playwright.locator("#locations #" + muelle.id + '[title^="Puerto comercial ("]').filter({ visible: true });
  if (await control.count() !== 1) throw new Error("Puerto visible no inequívoco: " + muelle.titulo);
  const enlace = new URL(await control.getAttribute("href") ?? "", ATLAS);
  if (enlace.origin !== ATLAS || enlace.searchParams.get("view") !== "port"
      || enlace.searchParams.get("cityId") !== ciudad.id
      || enlace.searchParams.get("position") !== String(muelle.posicion)) {
    throw new Error("El puerto visible no corresponde a la ciudad y parcela comprobadas");
  }
  await control.click({ timeout: ESPERA_MS });
  await tab.playwright.locator("#tabSendTransporter").waitFor({ state: "visible", timeout: ESPERA_MS });
  const vista = await tab.playwright.evaluate(() => {
    const panel = document.querySelector("#tabSendTransporter");
    const velocidades = document.querySelector('img[id^="js_loadingSpeedImgPort"]')?.closest("table");
    return {
      titulo: document.querySelector("#js_mainBoxHeaderTitle")?.innerText,
      velocidades: velocidades?.innerText,
      destinos: [...panel.querySelectorAll('a[id^="js_cityBoxLink"]')]
        .map(a => ({ id: a.id, titulo: a.title, enlace: a.getAttribute("href") })),
    };
  });
  if (normalizar(vista.titulo) !== "Puerto comercial") {
    throw new Error("La vista abierta no es el puerto comercial");
  }
  const filas = [...(vista.velocidades ?? "").matchAll(/([\d .\u00a0\u202f]+)\s+Bienes\/minuto/gi)];
  const cifra = filas.at(-1)?.[1];
  const bienesPorMinuto = cifra ? enteroVisible(cifra, "velocidad total de carga") : null;
  return { ...vista, bienesPorMinuto };
}

function destinoDelEnlace(enlace) {
  try {
    const url = new URL(enlace, ATLAS);
    if (url.origin === ATLAS && url.searchParams.get("view") === "transport") {
      return url.searchParams.get("destinationCityId");
    }
  } catch {
    return null;
  }
  return null;
}

async function leerFilasTransporte(tab) {
  const enlaces = await tab.playwright.evaluate(({ filas, icono }) =>
    [...document.querySelectorAll(filas)].filter(fila => fila.getClientRects().length)
      .map(fila => fila.querySelector(icono)?.getAttribute("href")), {
    filas: FILAS_TRANSPORTE,
    icono: ICONO_BIENES,
  });
  return enlaces.map(destinoDelEnlace);
}

async function abrirTransporteLateral(tab, ciudades, origen, destino, filaPrevista) {
  const lanzador = tab.playwright.locator(LANZADOR_TRANSPORTE);
  const panel = tab.playwright.locator(PANEL_TRANSPORTE);
  const filas = tab.playwright.locator(FILAS_TRANSPORTE + ":visible");
  const otrosIds = new Set(ciudades.filter(ciudad => ciudad.id !== origen.id).map(ciudad => ciudad.id));
  const correspondeAlOrigen = ids => ids.length === otrosIds.size
    && new Set(ids).size === ids.length && ids.every(id => otrosIds.has(id));
  const opciones = { timeout: ESPERA_MS };
  if (!(await lanzador.isVisible())) return null;

  if (!(await panel.isVisible())) await lanzador.click(opciones);
  await filas.first().waitFor({ ...opciones, state: "visible" });
  let ids = await leerFilasTransporte(tab);
  if (!correspondeAlOrigen(ids)) {
    // El panel puede conservar la lista de la ciudad que estaba seleccionada.
    await tab.playwright.locator(PANEL_TRANSPORTE + " .close").click(opciones);
    await panel.waitFor({ ...opciones, state: "hidden" });
    await lanzador.click(opciones);
    await filas.first().waitFor({ ...opciones, state: "visible" });
    ids = await leerFilasTransporte(tab);
  }
  if (!correspondeAlOrigen(ids)) return null;

  const filaConfirmada = ids[filaPrevista - 1] === destino.id
    ? filaPrevista : ids.indexOf(destino.id) + 1;
  const parametro = "destinationCityId=" + destino.id;
  const selector = ICONO_BIENES + `:is([href$="${parametro}"], [href*="${parametro}&"])`;
  const boton = filas.nth(filaConfirmada - 1).locator(selector);
  if (await boton.count() !== 1 || destinoDelEnlace(await boton.getAttribute("href")) !== destino.id) {
    return null;
  }
  await boton.click(opciones);
  await tab.playwright.locator(FORMULARIO + " #textfield_wood").waitFor({ ...opciones, state: "visible" });
  return { tipo: "menu_lateral", filaPrevista, filaConfirmada };
}

async function abrirTransportePorPuerto(tab, muelle, origen, destino) {
  const puerto = await abrirPuerto(tab, muelle, origen);
  const enlace = puerto.destinos.find(item => item.id === "js_cityBoxLink" + destino.id);
  if (normalizar(enlace?.titulo) !== "Transporte a " + destino.nombre
      || destinoDelEnlace(enlace.enlace) !== destino.id) {
    throw new Error("El puerto no ofrece la colonia elegida");
  }
  await tab.playwright.locator("#tabSendTransporter #" + enlace.id).click({ timeout: ESPERA_MS });
  return puerto.bienesPorMinuto;
}

export async function inspeccionarPuertos(tab, { jugador } = {}) {
  return conPestana(tab, async () => {
    const ciudades = await leerCiudadesPropias(tab, jugador);
    const resultado = [];
    for (const ciudad of ciudades) {
      const muelles = await abrirCiudad(tab, ciudad);
      const puertos = [];
      for (const [indice, muelle] of muelles.entries()) {
        if (indice > 0) await abrirCiudad(tab, ciudad);
        const puerto = await abrirPuerto(tab, muelle, ciudad);
        puertos.push({ ...muelle, bienesPorMinuto: puerto.bienesPorMinuto, destinos: puerto.destinos.length });
      }
      resultado.push({ ...ciudad, puertos });
    }
    return resultado;
  });
}

function normalizarRecursos(valores, etiqueta, admitirFracciones = false) {
  if (!valores || typeof valores !== "object" || Array.isArray(valores)) {
    throw new Error("Indica las cantidades de " + etiqueta);
  }
  const cantidades = {};
  for (const [nombre, cantidad] of Object.entries(valores)) {
    const recurso = nombre === "mármol" ? "marmol"
      : (Object.hasOwn(RECURSOS_POR_CAMPO, nombre) ? RECURSOS_POR_CAMPO[nombre] : nombre);
    const unidades = admitirFracciones && typeof cantidad === "number" ? Math.floor(cantidad) : cantidad;
    if (!Object.hasOwn(CAMPOS, recurso) || Object.hasOwn(cantidades, recurso)
        || !Number.isSafeInteger(unidades) || unidades < 0) {
      throw new Error("Cantidad inválida de " + nombre + " en " + etiqueta);
    }
    cantidades[recurso] = unidades;
  }
  return cantidades;
}

/**
 * Presupuesta por orden de prioridad de la solicitud.
 * El origen descuenta sus reservas. El espacio procede de la previsión de SIMULADOR.
 */
export function planificarCarga(solicitud, { disponibleOrigen, espacioDestino, capacidadFlota } = {}) {
  const pedido = normalizarRecursos(solicitud, "la solicitud");
  const origen = normalizarRecursos(disponibleOrigen, "disponibilidad de origen");
  const destino = normalizarRecursos(espacioDestino, "espacio previsto de destino", true);
  if (!Number.isSafeInteger(capacidadFlota) || capacidadFlota < 0) {
    throw new Error("Indica la capacidad disponible de la flota");
  }
  const recursos = {};
  const pendientes = {};
  let restante = capacidadFlota;
  for (const [recurso, cantidad] of Object.entries(pedido)) {
    const maximo = Math.min(origen[recurso] ?? 0, destino[recurso] ?? 0, restante);
    const bloques = Math.min(Math.ceil(cantidad / BLOQUE_CARGA), Math.floor(maximo / BLOQUE_CARGA));
    const carga = bloques * BLOQUE_CARGA;
    if (carga > 0) recursos[recurso] = carga;
    if (cantidad > carga) pendientes[recurso] = cantidad - carga;
    restante -= carga;
  }
  return { recursos, pendientes, total: capacidadFlota - restante };
}

function segundosDeRuta(valor, etiqueta) {
  if (!Number.isSafeInteger(valor) || valor < 0) throw new Error("Indica " + etiqueta + " como entero no negativo");
  return valor;
}

function instantePlanificado(valor, etiqueta) {
  const fecha = typeof valor === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(valor) ? Date.parse(valor) : NaN;
  if (!Number.isFinite(fecha)) throw new Error("Indica " + etiqueta + " en ISO 8601 con zona horaria");
  return fecha;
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
    while (cantidad < objetivo && totalAsignado + BLOQUE_CARGA <= contexto.cargaObjetivo) {
      let mejor;
      for (const ruta of rutas) {
        const saldo = (ruta.disponibleOrigen[material] ?? 0) - (ruta.recursos[material] ?? 0) - BLOQUE_CARGA;
        if (saldo < 0) continue;
        const total = ruta.total + BLOQUE_CARGA;
        const barcos = Math.ceil(total / contexto.capacidadPorMercante);
        const adicionales = barcos - ruta.mercantes;
        if (mercantes + adicionales > contexto.mercantesLibres) continue;
        const cargaSegundos = Math.ceil(60 * total / ruta.bienesPorMinuto);
        const llegada = Math.max(contexto.desde, ruta.esperaSegundos + cargaSegundos + ruta.viajeSegundos);
        if (llegada > contexto.hasta) continue;
        const liberacion = llegada + ruta.trasLlegada;
        const liberacionConservadora = llegada + ruta.conservador;
        if (!cabeEnHitos(rutas, ruta, barcos, liberacionConservadora, contexto.hitos)) continue;
        const concentracion = ((porIsla.get(ruta.isla) ?? 0) + BLOQUE_CARGA) / contexto.cargaObjetivo;
        const presionStock = objetivo / (objetivo + saldo);
        const coste = llegada + pesos.isla * concentracion + pesos.excedente * presionStock
          + pesos.ocupacion * liberacion;
        if (!mejor || coste < mejor.coste || (coste === mejor.coste && adicionales < mejor.adicionales)) {
          mejor = { ruta, total, barcos, adicionales, cargaSegundos, llegada, liberacion, liberacionConservadora, coste };
        }
      }
      if (!mejor) break;
      const { ruta, total, barcos, adicionales, cargaSegundos, llegada, liberacion, liberacionConservadora } = mejor;
      ruta.recursos[material] = (ruta.recursos[material] ?? 0) + BLOQUE_CARGA;
      Object.assign(ruta, { total, mercantes: barcos, cargaSegundos, llegada, liberacion, liberacionConservadora });
      porIsla.set(ruta.isla, (porIsla.get(ruta.isla) ?? 0) + BLOQUE_CARGA);
      cantidad += BLOQUE_CARGA;
      totalAsignado += BLOQUE_CARGA;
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
    return [recurso, BLOQUE_CARGA * Math.min(Math.ceil(cantidad / BLOQUE_CARGA), Math.floor(margen / BLOQUE_CARGA))];
  }));
  const topeConjunto = objetivoTotal === undefined ? capacidad
    : Math.ceil(segundosDeRuta(objetivoTotal, "el faltante de acopio") / BLOQUE_CARGA) * BLOQUE_CARGA;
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

function normalizarPrevision(prevision, recursos) {
  if (!prevision || typeof prevision.id !== "string" || !prevision.id.trim()
      || typeof prevision.destinoId !== "string" || !/^\d+$/.test(prevision.destinoId)) {
    throw new Error("Para el envío se necesita la previsión de SIMULADOR del destino exacto");
  }
  const espacio = normalizarRecursos(prevision.espacio, "espacio previsto de destino", true);
  for (const [recurso, cantidad] of Object.entries(recursos)) {
    if (cantidad > (espacio[recurso] ?? 0)) {
      throw new Error("El espacio previsto de destino no cubre la carga de " + recurso);
    }
  }
  return { ...prevision, espacio };
}

function identificadorMercante(valor, etiqueta, numerico = false) {
  const id = normalizar(valor);
  if (!(numerico ? /^\d+$/ : /^[a-z0-9][a-z0-9_.-]*$/i).test(id)) {
    throw new Error("Indica el identificador de " + etiqueta);
  }
  return id;
}

function mismoAmbito(a, b) {
  return a.cuentaId === b.cuentaId && a.mundo === b.mundo;
}

function cargoMercante(recursos) {
  const cantidades = normalizarRecursos(recursos ?? {}, "la carga observada");
  return Object.fromEntries(Object.keys(CAMPOS).filter(recurso => cantidades[recurso] > 0)
    .map(recurso => [recurso, cantidades[recurso]]));
}

function intervaloMercante(hito) {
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
  enabled, cityId, intake, prioridad, maximoPorMaterial, previsionDestino, origenes,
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
    .filter(([, cantidad]) => cantidad >= BLOQUE_CARGA)
    .map(([material, cantidad]) => [material, Math.min(cantidad, faltante)]));
  return {
    id: "acopio-mercader-" + id,
    prioridad,
    solicitud,
    objetivoTotal: faltante,
    maximoAutorizado: limites,
    origenes,
    previsionDestino: prevision,
    pesos: { ocupacion: 0.6 },
  };
}

/**
 * Presupuesta una tanda desde el mismo corte observado. Cada necesidad es
 * incremental, el menor número de prioridad gana y luego gana el plazo.
 * Los hitos de flota son compromisos acumulados en cada hora del horizonte.
 */
export function planificarTurnoMercante({
  cuentaId, mundo, salida, mercantesLibres, capacidadPorMercante, necesidades = [],
  compromisosFlota = [], recibos = [], pesos = {},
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
  const agenda = necesidades.map(item => ({
    ...item,
    id: identificadorMercante(item.id, "la necesidad"),
    prioridad: segundosDeRuta(item.prioridad, "la prioridad de la necesidad"),
    solicitud: normalizarRecursos(item.solicitud, "la necesidad"),
    plazo: item.plazo ? instantePlanificado(item.plazo, "el plazo útil") : Infinity,
  })).sort((a, b) => a.prioridad - b.prioridad || a.plazo - b.plazo || a.id.localeCompare(b.id));
  if (new Set(agenda.map(item => item.id)).size !== agenda.length) throw new Error("Hay necesidades repetidas");
  const despachos = [];
  const planNecesidades = [];
  const salidas = new Map();
  const entradas = new Map();
  const puertoListo = new Map();
  const revisar = new Set();
  let restantes = mercantesLibres;
  const ocupadosEn = hora => despachos.reduce((total, envio) => total
    + (Date.parse(envio.liberacionConservadora) >= hora ? envio.maxMercantes : 0), 0);

  for (const item of agenda) {
    const { destinoId, espacio, ...prevision } = normalizarPrevision(item.previsionDestino, {});
    const hasta = Math.min(instantePlanificado(prevision.hastaEta, "el fin de la previsión"), item.plazo);
    const desde = prevision.desdeEta === undefined ? inicio : instantePlanificado(prevision.desdeEta, "el inicio de la previsión");
    const objetivo = {
      id: item.id, destinoId, solicitud: item.solicitud, prioridad: item.prioridad,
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
      origenes, previsionDestino, salida, mercantesLibres: restantes, capacidadPorMercante,
      maximoAutorizado: item.maximoAutorizado, objetivoTotal: item.objetivoTotal,
      pesos: { ocupacion: 0.15, ...pesos, ...item.pesos },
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
    cuentaId, mundo, salida,
    mercantesLibres, mercantesAsignados: mercantesLibres - restantes, mercantesSinAsignar: restantes,
    envios: despachos, necesidades: planNecesidades,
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

function comprobarVentanaRecepcion(prevision, llegadaEstimada) {
  if (!prevision || (prevision.desdeEta === undefined && prevision.hastaEta === undefined)) return;
  const llegada = Date.parse(llegadaEstimada);
  const desde = prevision.desdeEta === undefined ? -Infinity
    : instantePlanificado(prevision.desdeEta, "el inicio de la previsión");
  const hasta = prevision.hastaEta === undefined ? Infinity
    : instantePlanificado(prevision.hastaEta, "el fin de la previsión");
  if (llegada < desde || llegada > hasta) {
    throw new Error("La llegada queda fuera de la previsión de SIMULADOR. Recalcula el hueco del destino");
  }
}

function normalizarOrden(orden) {
  if (!orden || typeof orden.id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(orden.id)) {
    throw new Error("Indica un ID estable para la orden");
  }
  const cantidades = normalizarRecursos(orden.recursos, "la orden");
  if (Object.values(cantidades).some(cantidad => cantidad % BLOQUE_CARGA !== 0)) {
    throw new Error("Calcula la carga en múltiplos de 500 por material antes de preparar la orden");
  }
  const recursos = Object.fromEntries(Object.keys(CAMPOS).map(recurso => [recurso, cantidades[recurso] ?? 0]));
  const total = Object.values(recursos).reduce((suma, cantidad) => suma + cantidad, 0);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error("La carga debe ser un entero positivo");
  if (orden.maxMercantes !== undefined && (!Number.isSafeInteger(orden.maxMercantes) || orden.maxMercantes < 1)) {
    throw new Error("El máximo de mercantes debe ser un entero positivo");
  }
  if (orden.posicionPuerto !== undefined && (!Number.isSafeInteger(orden.posicionPuerto) || orden.posicionPuerto < 1)) {
    throw new Error("La posición del puerto debe ser un entero positivo");
  }
  const previsionDestino = orden.previsionDestino === undefined
    ? undefined : normalizarPrevision(orden.previsionDestino, recursos);
  return { ...orden, recursos, total, previsionDestino };
}

async function leerFormulario(tab) {
  return tab.playwright.evaluate(campos => {
    const form = document.querySelector("#transportForm");
    if (!form) return null;
    const texto = id => form.querySelector("#" + id)?.innerText;
    const valor = id => form.querySelector("#" + id)?.value;
    return {
      ruta: [...form.querySelectorAll("#transportGoods p b")].map(b => b.innerText),
      seleccion: document.querySelector("#js_citySelectContainer a")?.title,
      recursos: Object.fromEntries(Object.entries(campos).map(([clave, sufijo]) => [clave, valor("textfield_" + sufijo)])),
      stock: Object.fromEntries(Object.entries(campos).map(([clave, sufijo]) =>
        [clave, document.querySelector("#resources_" + sufijo)?.innerText])),
      flota: document.querySelector("#topnaviResources li.transporters")?.innerText,
      maximo: valor("selectedTransportersInput"),
      mercantes: valor("transporterCount"),
      flete: valor("textfield_premium"),
      costePropulsor: [texto("jetItemCosts"), texto("jetAmbrosiaCosts")],
      ajustePropulsor: texto("setPremiumJetPropulsion")?.match(/[+-]?\d+(?:[,.]\d+)?\s*%/)?.[0],
      ajusteCapacidad: texto("capacitySpeedValue"),
      capacidad: texto("transportGoods")?.match(/Capacidad de transporte total:\s*([\d .\u00a0\u202f]+)/i)?.[1],
      carga: texto("loadingTime"),
      viaje: texto("journeyTime"),
      llegada: texto("arrival"),
      reloj: document.querySelector("#servertime")?.innerText,
      boton: valor("submit"),
    };
  }, CAMPOS);
}

async function rellenarNumero(tab, id, valor) {
  const casilla = tab.playwright.locator(FORMULARIO + " #" + id);
  await casilla.fill(String(valor));
  // Tab aplica el recálculo de Ikariam al salir de la casilla.
  await casilla.press("Tab");
}

function comprobarRuta(vista, origen, destino) {
  const seleccionEsperada = "[" + origen.x + ":" + origen.y + "] " + origen.nombre;
  if (!vista || normalizar(vista.seleccion) !== seleccionEsperada
      || vista.ruta.length !== 2 || normalizar(vista.ruta[0]) !== origen.nombre
      || normalizar(vista.ruta[1]) !== destino.nombre) {
    throw new Error("El formulario no muestra el origen y el destino de esta orden");
  }
}

function comprobarFormulario(vista, origen, destino, orden, maximo) {
  comprobarRuta(vista, origen, destino);
  if (normalizar(vista.boton) !== "¡Transportar bienes!") {
    throw new Error("El formulario no muestra el botón de envío esperado");
  }
  if (enteroVisible(vista.flete, "flete mercenario") !== 0
      || vista.costePropulsor.some(coste => enteroVisible(coste, "coste del propulsor") !== 0)
      || ![vista.ajusteCapacidad, vista.ajustePropulsor].every(ajuste => /^\+?0\s*%$/.test(normalizar(ajuste)))) {
    throw new Error("El formulario tiene un flete, propulsor o ajuste de capacidad activado");
  }
  const disponibles = enteroVisible(vista.flota?.match(/^([\d .\u00a0\u202f]+)\s*\(/)?.[1], "mercantes libres");
  for (const [recurso, cantidad] of Object.entries(orden.recursos)) {
    if (cantidad > 0 && cantidad > enteroVisible(vista.stock[recurso], "stock de " + recurso)) {
      throw new Error("Stock insuficiente de " + recurso + " en " + origen.nombre);
    }
  }
  if (maximo === undefined) return { disponibles };
  for (const [recurso, cantidad] of Object.entries(orden.recursos)) {
    if (enteroVisible(vista.recursos[recurso], recurso) !== cantidad) {
      throw new Error("Ikariam ajustó la cantidad de " + recurso + ". Revisa stock y capacidad");
    }
  }
  const mercantes = enteroVisible(vista.mercantes, "mercantes necesarios");
  const capacidad = enteroVisible(vista.capacidad, "capacidad total visible");
  if (enteroVisible(vista.maximo, "tope de mercantes") !== maximo || mercantes < 1
      || mercantes > maximo || mercantes > disponibles || capacidad < orden.total) {
    throw new Error("El transporte supera el límite o la disponibilidad de mercantes");
  }
  return { disponibles, mercantes, capacidad };
}

function estimarTiempos(vista, total, bienesPorMinuto) {
  // La llegada del formulario puede quedar anclada a la hora en que se abrió.
  const ahora = fechaServidor(vista.reloj);
  const cargaSegundos = duracionEnSegundos(vista.carga);
  const viajeSegundos = duracionEnSegundos(vista.viaje);
  return {
    horaServidor: vista.reloj,
    calculadoEn: new Date(ahora).toISOString(),
    cargaSegundos,
    cargaPorVelocidadSegundos: bienesPorMinuto > 0 ? Math.ceil(total / bienesPorMinuto * 60) : null,
    viajeSegundos,
    totalSegundos: cargaSegundos + viajeSegundos,
    inicioViajeEstimado: new Date(ahora + cargaSegundos * 1000).toISOString(),
    llegadaEstimada: new Date(ahora + (cargaSegundos + viajeSegundos) * 1000).toISOString(),
    llegadaMostradaPorIkariam: vista.llegada,
  };
}

async function preparar(tab, solicitud) {
  const orden = normalizarOrden(solicitud);
  const ciudades = await leerCiudadesPropias(tab, orden.jugador);
  const origen = seleccionarCiudad(ciudades, orden.origen);
  const destino = seleccionarCiudad(ciudades, orden.destino);
  if (orden.previsionDestino && orden.previsionDestino.destinoId !== destino.id) {
    throw new Error("La previsión de SIMULADOR corresponde a otro destino");
  }
  const filaPrevista = predecirFilaTransporte(ciudades, origen.id, destino.id);

  let muelles = await abrirCiudad(tab, origen);
  let acceso;
  let inicial;
  let bienesPorMinuto = null;

  if (orden.posicionPuerto === undefined) {
    try {
      acceso = await abrirTransporteLateral(tab, ciudades, origen, destino, filaPrevista);
      if (acceso) {
        inicial = await leerFormulario(tab);
        comprobarRuta(inicial, origen, destino);
      }
    } catch {
      acceso = null;
    }
    if (!acceso) {
      // La vista de ciudad elimina el panel lateral obsoleto o el formulario de otra ruta.
      muelles = await abrirCiudad(tab, origen);
    }
  }

  const muelle = orden.posicionPuerto === undefined
    ? muelles[0]
    : muelles.find(item => item.posicion === orden.posicionPuerto);
  if (!muelle) throw new Error("No hay un puerto comercial verificable en la posición elegida");

  if (!acceso) {
    bienesPorMinuto = await abrirTransportePorPuerto(tab, muelle, origen, destino);
    acceso = { tipo: "puerto_comercial" };
    await tab.playwright.locator(FORMULARIO + " #textfield_wood").waitFor({ state: "visible", timeout: ESPERA_MS });
    inicial = await leerFormulario(tab);
  }
  const { disponibles } = comprobarFormulario(inicial, origen, destino, orden);
  if (!disponibles) throw new Error("No hay mercantes disponibles");
  const maximo = Math.min(orden.maxMercantes ?? disponibles, disponibles);
  if (enteroVisible(inicial.maximo, "tope inicial de mercantes") !== maximo) {
    await rellenarNumero(tab, "selectedTransportersInput", maximo);
  }
  for (const [recurso, sufijo] of Object.entries(CAMPOS)) {
    if (enteroVisible(inicial.recursos[recurso], recurso) !== orden.recursos[recurso]) {
      await rellenarNumero(tab, "textfield_" + sufijo, orden.recursos[recurso]);
    }
  }
  const vista = await leerFormulario(tab);
  const flota = comprobarFormulario(vista, origen, destino, orden, maximo);
  const tiempos = estimarTiempos(vista, orden.total, bienesPorMinuto);
  comprobarVentanaRecepcion(orden.previsionDestino, tiempos.llegadaEstimada);
  return {
    estado: "borrador",
    orden: {
      id: orden.id,
      jugador: normalizar(orden.jugador),
      origen: origen.id,
      destino: destino.id,
      recursos: orden.recursos,
      previsionDestino: orden.previsionDestino,
      ...(orden.necesidadId === undefined ? {} : { necesidadId: orden.necesidadId }),
      maxMercantes: maximo,
      posicionPuerto: acceso.tipo === "puerto_comercial" ? muelle.posicion : undefined,
    },
    origen,
    destino,
    muelle,
    acceso,
    distanciaEnCasillas: Math.hypot(destino.x - origen.x, destino.y - origen.y),
    bienesPorMinuto,
    total: orden.total,
    flota,
    tiempos,
  };
}

export async function prepararEnvio(tab, orden) {
  return conPestana(tab, () => preparar(tab, orden));
}

export async function confirmarEnvio(tab, borrador, { idAutorizado, diario, jugador } = {}) {
  return conPestana(tab, async () => {
    if (borrador?.estado !== "borrador" || !idAutorizado || borrador.orden?.id !== idAutorizado) {
      throw new Error("La autorización debe identificar el borrador aprobado");
    }
    if (!diario || ["leer", "reservar", "guardar"].some(metodo => typeof diario[metodo] !== "function")) {
      throw new Error("EXECUTOR debe aportar el diario de despachos");
    }
    const anterior = await diario.leer(idAutorizado);
    if (anterior) return { ...anterior, reenvioBloqueado: true };

    normalizarPrevision(borrador.orden.previsionDestino, borrador.orden.recursos);
    const plan = await preparar(tab, { ...borrador.orden, jugador: borrador.orden.jugador ?? jugador });
    if (plan.flota.mercantes > borrador.flota.mercantes) {
      throw new Error("La orden necesita más mercantes que en el borrador aprobado");
    }
    const boton = tab.playwright.locator(BOTON_ENVIO);
    if (await boton.count() !== 1 || !(await boton.isEnabled())) {
      throw new Error("El botón de envío no está disponible de forma inequívoca");
    }
    const intento = { ...plan, estado: "dispatch_pending" };
    if (!(await diario.reservar(idAutorizado, intento))) {
      return { ...((await diario.leer(idAutorizado)) ?? intento), reenvioBloqueado: true };
    }

    let seIntentoClic = false;
    let recibo;
    try {
      const vista = await leerFormulario(tab);
      const { mercantes } = comprobarFormulario(vista, plan.origen, plan.destino, plan.orden, plan.orden.maxMercantes);
      if (mercantes > borrador.flota.mercantes) throw new Error("Cambió el número de mercantes antes de confirmar");
      const tiempos = estimarTiempos(vista, plan.total, plan.bienesPorMinuto);
      comprobarVentanaRecepcion(plan.orden.previsionDestino, tiempos.llegadaEstimada);
      seIntentoClic = true;
      await boton.click({ timeout: 5000 });
      recibo = { ...intento, estado: "por_conciliar", clicRegistradoEn: tiempos.calculadoEn, tiempos };
    } catch (error) {
      recibo = { ...intento, estado: seIntentoClic ? "por_conciliar" : "bloqueado", detalle: String(error.message ?? error) };
    }
    await diario.guardar(idAutorizado, recibo);
    return recibo;
  });
}

async function mostrarPanelFlota(tab, abrirPanel) {
  const panel = tab.playwright.locator("#merchantNavy");
  if (await panel.isVisible()) return true;
  if (!abrirPanel) return false;
  await tab.playwright.locator("#topnaviResources li.transporters a").click({ timeout: ESPERA_MS });
  await panel.waitFor({ state: "visible", timeout: ESPERA_MS });
  return true;
}

/**
 * Lee de una vez los indicadores y las filas visibles de los movimientos solicitados.
 * La falta de una fila conserva pendiente su conciliación.
 */
export async function leerMovimientosMercantes(tab, { movimientoIds = [], abrirPanel = false, jugador } = {}) {
  if (!Array.isArray(movimientoIds)) throw new TypeError("Indica los IDs de movimiento en una lista");
  const ids = [...new Set(movimientoIds.map(id => identificadorMercante(id, "movimiento", true)))];
  const cuenta = normalizar(jugador);
  if (!cuenta) throw new Error("Indica el jugador verificado de la cuenta");
  return conPestana(tab, async () => {
    const leer = () => tab.playwright.evaluate(({ ids, servidor, jugador }) => {
      const visible = el => Boolean(el?.getClientRects().length && !el.closest('[hidden], [aria-hidden="true"]')
        && (el.checkVisibility?.({ checkVisibilityCSS: true, checkOpacity: true }) ?? true));
      const texto = el => visible(el) ? String(el.innerText ?? "").replace(/\s+/gu, " ").trim() : "";
      const perfil = document.querySelector("#avatarPictureSmall")?.parentElement?.querySelector("a[title]");
      if (location.origin !== servidor || !visible(perfil) || perfil.title?.trim().normalize("NFC") !== jugador) {
        return null;
      }
      const numero = dato => {
        if (!/^(?:\d+|\d{1,3}(?:[ .]\d{3})+)$/u.test(dato)) return null;
        const valor = Number(dato.replace(/[ .]/gu, ""));
        return Number.isSafeInteger(valor) ? valor : null;
      };
      const indicador = sufijo => numero(texto(document.querySelector("#topnaviResources #js_GlobalMenu_" + sufijo)));
      const barra = texto(document.querySelector("#topnaviResources li.transporters")).match(/^([\d. ]+) \(([\d. ]+)\)$/u);
      const libres = indicador("freeTransporters") ?? numero(barra?.[1] ?? "");
      const totales = indicador("maxTransporters") ?? numero(barra?.[2] ?? "");
      const reloj = texto(document.querySelector("#servertime")) || null;
      const panel = ids.length ? document.querySelector("#merchantNavy") : null;
      const panelVisible = visible(panel);
      const filas = new Map(ids.map(id => [id, []]));
      if (panelVisible) {
        for (const fila of [...panel.querySelectorAll("tr")].filter(visible)) {
          const candidatos = [fila.getAttribute("data-movement-id"), fila.getAttribute("data-transport-id")];
          for (const enlace of [...fila.querySelectorAll("a[href]")].filter(visible)) {
            if (enlace.closest("tr") !== fila) continue;
            const href = enlace.getAttribute("href");
            try {
              const url = new URL(href, location.href);
              if (url.origin === location.origin) {
                candidatos.push(...url.searchParams.getAll("movementId"), ...url.searchParams.getAll("transportId"));
              }
            } catch {
              // Un enlace sin URL interpretable no identifica un movimiento.
            }
          }
          const identificados = [...new Set(candidatos.filter(id => id && /^\d+$/u.test(id)))];
          for (const id of identificados.filter(id => filas.has(id))) {
            filas.get(id).push(identificados.length === 1 ? [...fila.cells].map(texto).filter(Boolean) : null);
          }
        }
      }
      const movimientos = ids.map(movimientoId => {
        const candidatas = filas.get(movimientoId);
        if (candidatas.length === 1 && candidatas[0]?.length) {
          return { movimientoId, estado: "fila_visible", celdas: candidatas[0] };
        }
        const motivo = !panelVisible ? "panel_no_visible" : candidatas.length ? "fila_no_inequivoca" : "id_no_visible";
        return { movimientoId, estado: "desconocido", motivo };
      });
      return { reloj, libres, totales, panelVisible, movimientos };
    }, { ids, servidor: ATLAS, jugador: cuenta });
    let corte = await leer();
    if (!corte) throw new Error("No se ha identificado la cuenta de " + cuenta + " en Atlas");
    if (ids.length && abrirPanel && !corte.panelVisible) {
      await mostrarPanelFlota(tab, true);
      corte = await leer();
      if (!corte) throw new Error("La sesión de Atlas cambió durante la lectura de la flota");
    }
    return corte;
  });
}

/**
 * Consulta Flota mercante y separa la predicción de la evidencia disponible.
 * Una ETA vencida o una fila con los mismos nombres no certifican la entrega.
 */
export async function seguirEnvio(tab, registro, { abrirPanel = false, jugador } = {}) {
  return conPestana(tab, async () => {
    if (!registro?.orden?.id || !registro?.tiempos?.llegadaEstimada) {
      throw new Error("Indica un borrador o un recibo de SHIPPER");
    }
    await leerCiudadesPropias(tab, jugador);
    if (!(await mostrarPanelFlota(tab, abrirPanel))) {
      return {
        id: registro.orden.id,
        estadoRegistrado: registro.estado,
        llegadaEstimada: registro.tiempos.llegadaEstimada,
        informeDeFlota: null,
      };
    }
    const vista = await tab.playwright.evaluate(() => {
      const panel = document.querySelector("#merchantNavy");
      return {
        reloj: document.querySelector("#servertime")?.innerText,
        flota: document.querySelector("#topnaviResources li.transporters")?.innerText,
        texto: panel.innerText.trim(),
        filas: [...panel.querySelectorAll("tr")].filter(fila => fila.getClientRects().length)
          .map(fila => fila.innerText.trim()).filter(Boolean),
      };
    });
    const ahora = fechaServidor(vista.reloj);
    const segundoRestante = instante => Math.max(0, Math.ceil((Date.parse(instante) - ahora) / 1000));
    const restanteHastaLlegada = segundoRestante(registro.tiempos.llegadaEstimada);
    const restanteHastaSalida = segundoRestante(registro.tiempos.inicioViajeEstimado);
    let fasePrevista = "sin salida observada";
    if (["dispatch_pending", "por_conciliar"].includes(registro.estado)) {
      if (!restanteHastaLlegada) fasePrevista = "ETA vencida, revisar evidencia";
      else if (restanteHastaSalida) fasePrevista = "carga estimada";
      else fasePrevista = "navegación estimada";
    }
    return {
      id: registro.orden.id,
      estadoRegistrado: registro.estado,
      fasePrevista,
      comprobadoEn: new Date(ahora).toISOString(),
      segundosHastaSalidaPrevista: restanteHastaSalida,
      segundosHastaLlegadaPrevista: restanteHastaLlegada,
      llegadaEstimada: registro.tiempos.llegadaEstimada,
      barcosLibresYTotales: vista.flota,
      sinMovimientosVisibles: /No hay barcos de transporte en camino/i.test(vista.texto),
      informeDeFlota: vista,
    };
  });
}

export async function crearDiarioLocal(carpeta) {
  const fs = await import("node:fs/promises");
  const { resolve } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const directorio = resolve(carpeta);
  await fs.mkdir(directorio, { recursive: true });
  const ruta = id => {
    if (!/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(id)) throw new Error("ID de orden no válido");
    return resolve(directorio, id.toLowerCase() + ".json");
  };
  const serializar = dato => JSON.stringify(dato, null, 2) + "\n";
  return {
    async leer(id) {
      try {
        return JSON.parse(await fs.readFile(ruta(id), "utf8"));
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async reservar(id, intento) {
      let archivo;
      try {
        archivo = await fs.open(ruta(id), "wx", 0o600);
      } catch (error) {
        if (error.code === "EEXIST") return false;
        throw error;
      }
      try {
        await archivo.writeFile(serializar(intento));
        await archivo.sync();
      } finally {
        await archivo.close();
      }
      return true;
    },
    async guardar(id, recibo) {
      const destino = ruta(id);
      const temporal = destino + "." + randomUUID() + ".tmp";
      try {
        await fs.writeFile(temporal, serializar(recibo), { flag: "wx", mode: 0o600 });
        await fs.rename(temporal, destino);
      } finally {
        await fs.rm(temporal, { force: true });
      }
    },
  };
}
