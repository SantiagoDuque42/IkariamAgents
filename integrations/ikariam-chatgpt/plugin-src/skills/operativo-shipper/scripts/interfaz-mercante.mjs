import { CAMPOS, normalizar, enteroVisible, duracionEnSegundos, normalizarRecursos, instantePlanificado, normalizarPrevision, identificadorMercante } from "./recursos-mercantes.mjs";

function ambitoCuenta(datos = {}) {
  const jugador = normalizar(datos.jugador);
  const mundo = normalizar(datos.mundo);
  if (!jugador || !/^s[1-9]\d{0,4}-[a-z]{2}$/.test(mundo)) {
    throw new Error("Indica el jugador verificado y el código de mundo de la cuenta");
  }
  return { jugador, mundo, servidor: "https://" + mundo + ".ikariam.gameforge.com" };
}

function vincularRegistro(orden, datos) {
  const cuenta = ambitoCuenta({ jugador: datos.jugador ?? orden.jugador, mundo: datos.mundo ?? orden.mundo });
  if ((orden.jugador && cuenta.jugador !== normalizar(orden.jugador))
      || (orden.mundo && cuenta.mundo !== orden.mundo)) throw new Error("El registro pertenece a otra cuenta o mundo");
  return { ...orden, jugador: cuenta.jugador, mundo: cuenta.mundo };
}
const ESPERA_MS = 15000;
const SELECTOR_PUERTOS = 'a[id^="js_CityPosition"][title^="Puerto comercial ("]';
const LANZADOR_TRANSPORTE = "ul.menu_slots > li.transportLauncher";
const PANEL_TRANSPORTE = "#js_transportPanel";
const FILAS_TRANSPORTE = PANEL_TRANSPORTE + " .transportPanel_city";
const ICONO_BIENES = 'a.action_transport[title="Transportar bienes"]';
const FORMULARIO = "#transportForm";
const BOTON_ENVIO = FORMULARIO + ' input#submit[type="submit"]';
const PESTANAS_EN_USO = new WeakSet();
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

async function leerCiudadesPropias(tab, {servidor, jugador}) {
  const url = await tab.url();
  if (!url || new URL(url).origin !== servidor) throw new Error("Abre la sesión del mundo indicado");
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
    throw new Error("No se ha identificado la cuenta de " + jugador + " en el mundo indicado");
  }
  return vista.ciudades.map(({ id, titulo }) => ciudadDesdeTitulo(titulo, id));
}

async function abrirCiudad(tab, ciudad, servidor) {
  const url = new URL("/", servidor);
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
    const puerto = new URL(enlace, servidor);
    const posicion = puerto.searchParams.get("position");
    if (puerto.origin !== servidor || puerto.searchParams.get("view") !== "port"
        || puerto.searchParams.get("cityId") !== ciudad.id || !/^\d+$/.test(posicion ?? "")) return [];
    return [{ id, titulo, posicion: Number(posicion) }];
  }).sort((a, b) => a.posicion - b.posicion);
}

async function abrirPuerto(tab, muelle, ciudad, servidor) {
  const control = tab.playwright.locator("#locations #" + muelle.id + '[title^="Puerto comercial ("]').filter({ visible: true });
  if (await control.count() !== 1) throw new Error("Puerto visible no inequívoco: " + muelle.titulo);
  const enlace = new URL(await control.getAttribute("href") ?? "", servidor);
  if (enlace.origin !== servidor || enlace.searchParams.get("view") !== "port"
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

function destinoDelEnlace(enlace, servidor) {
  try {
    const url = new URL(enlace, servidor);
    if (url.origin === servidor && url.searchParams.get("view") === "transport") {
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

async function abrirTransporteLateral(tab, ciudades, origen, destino, filaPrevista, servidor) {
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
  if (await boton.count() !== 1 || destinoDelEnlace(await boton.getAttribute("href"), servidor) !== destino.id) {
    return null;
  }
  await boton.click(opciones);
  await tab.playwright.locator(FORMULARIO + " #textfield_wood").waitFor({ ...opciones, state: "visible" });
  return { tipo: "menu_lateral", filaPrevista, filaConfirmada };
}

async function abrirTransportePorPuerto(tab, muelle, origen, destino, servidor) {
  const puerto = await abrirPuerto(tab, muelle, origen, servidor);
  const enlace = puerto.destinos.find(item => item.id === "js_cityBoxLink" + destino.id);
  if (normalizar(enlace?.titulo) !== "Transporte a " + destino.nombre
      || destinoDelEnlace(enlace.enlace, servidor) !== destino.id) {
    throw new Error("El puerto no ofrece la colonia elegida");
  }
  await tab.playwright.locator("#tabSendTransporter #" + enlace.id).click({ timeout: ESPERA_MS });
  return puerto.bienesPorMinuto;
}

export async function inspeccionarPuertos(tab, datos) {
  const cuenta = ambitoCuenta(datos);
  const {servidor} = cuenta;
  return conPestana(tab, async () => {
    const ciudades = await leerCiudadesPropias(tab, cuenta);
    const resultado = [];
    for (const ciudad of ciudades) {
      const muelles = await abrirCiudad(tab, ciudad, servidor);
      const puertos = [];
      for (const [indice, muelle] of muelles.entries()) {
        if (indice > 0) await abrirCiudad(tab, ciudad, servidor);
        const puerto = await abrirPuerto(tab, muelle, ciudad, servidor);
        puertos.push({ ...muelle, bienesPorMinuto: puerto.bienesPorMinuto, destinos: puerto.destinos.length });
      }
      resultado.push({ ...ciudad, puertos });
    }
    return resultado;
  });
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
  if (orden.capacidadPorMercante !== undefined
      && (!Number.isSafeInteger(orden.capacidadPorMercante) || orden.capacidadPorMercante < 1)) {
    throw new Error("Indica la capacidad efectiva por mercante");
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
  if (orden.capacidadPorMercante !== undefined && mercantes !== Math.ceil(orden.total / orden.capacidadPorMercante)) {
    throw new Error("La flota del formulario difiere del reparto. Comprueba la capacidad por mercante");
  }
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
  const cuenta = ambitoCuenta(orden);
  const {servidor} = cuenta;
  const ciudades = await leerCiudadesPropias(tab, cuenta);
  const origen = seleccionarCiudad(ciudades, orden.origen);
  const destino = seleccionarCiudad(ciudades, orden.destino);
  if (orden.previsionDestino && orden.previsionDestino.destinoId !== destino.id) {
    throw new Error("La previsión de SIMULADOR corresponde a otro destino");
  }
  const filaPrevista = predecirFilaTransporte(ciudades, origen.id, destino.id);

  let muelles = await abrirCiudad(tab, origen, servidor);
  let acceso;
  let inicial;
  let bienesPorMinuto = null;

  if (orden.posicionPuerto === undefined) {
    try {
      acceso = await abrirTransporteLateral(tab, ciudades, origen, destino, filaPrevista, servidor);
      if (acceso) {
        inicial = await leerFormulario(tab);
        comprobarRuta(inicial, origen, destino);
      }
    } catch {
      acceso = null;
    }
    if (!acceso) {
      // La vista de ciudad elimina el panel lateral obsoleto o el formulario de otra ruta.
      muelles = await abrirCiudad(tab, origen, servidor);
    }
  }

  const muelle = orden.posicionPuerto === undefined
    ? muelles[0]
    : muelles.find(item => item.posicion === orden.posicionPuerto);
  if (!muelle) throw new Error("No hay un puerto comercial verificable en la posición elegida");

  if (!acceso) {
    bienesPorMinuto = await abrirTransportePorPuerto(tab, muelle, origen, destino, servidor);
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
      jugador: cuenta.jugador,
      mundo: cuenta.mundo,
      origen: origen.id,
      destino: destino.id,
      recursos: orden.recursos,
      previsionDestino: orden.previsionDestino,
      ...(orden.necesidadId === undefined ? {} : { necesidadId: orden.necesidadId }),
      ...(orden.capacidadPorMercante === undefined ? {} : { capacidadPorMercante: orden.capacidadPorMercante }),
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

export async function confirmarEnvio(tab, borrador, { idAutorizado, diario, jugador, mundo } = {}) {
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
    const plan = await preparar(tab, vincularRegistro(borrador.orden, {jugador, mundo}));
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
export async function leerMovimientosMercantes(tab, { movimientoIds = [], abrirPanel = false, ...datos } = {}) {
  const {servidor, jugador} = ambitoCuenta(datos);
  if (!Array.isArray(movimientoIds)) throw new TypeError("Indica los IDs de movimiento en una lista");
  const ids = [...new Set(movimientoIds.map(id => identificadorMercante(id, "movimiento", true)))];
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
    }, { ids, servidor, jugador });
    let corte = await leer();
    if (!corte) throw new Error("No se ha identificado la cuenta de " + jugador + " en el mundo indicado");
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
export async function seguirEnvio(tab, registro, { abrirPanel = false, ...datos } = {}) {
  return conPestana(tab, async () => {
    if (!registro?.orden?.id || !registro?.tiempos?.llegadaEstimada) {
      throw new Error("Indica un borrador o un recibo de SHIPPER");
    }
    const cuenta = ambitoCuenta(vincularRegistro(registro.orden, datos));
    await leerCiudadesPropias(tab, cuenta);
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
