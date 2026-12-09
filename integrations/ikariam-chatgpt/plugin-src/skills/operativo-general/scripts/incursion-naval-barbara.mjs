import { crearVistaTrasladoMilitar } from './traslado-militar.mjs';

const TIPO = 'attack_barbarian_fleet';
const FLOTAS = /^(?:flota(?: de (?:los )?b[aá]rbaros| b[aá]rbara)|barbarian fleet)(?:$|[\s:([–—-])/iu;
const MUNDO = /^(?:ver|mostrar) (?:el )?mundo(?:\s*\([^)]*\))?$/iu;
const FLOTA_NATIVA = '.oceanTile.barbarianFleet > a';
const FICHA_NATIVA = '#barbarianFleet';
const ICONOS_VERIFICADOS = { s221: 'barbarian_deckwrecker', s222: 'barbarian_sail_shredder', s227: 'barbarian_terror_of_the_deep' };
const ESPERA_MS = 12_000;
const PESTANAS_EN_USO = new WeakSet();
const texto = valor => String(valor ?? '').replace(/\s+/g, ' ').trim();
const cantidadValida = valor => Number.isSafeInteger(valor) && valor >= 0;
const esFlotaBarbara = nombre => FLOTAS.test(texto(nombre));

function identificadorCiudad(valor) {
  const id = texto(valor);
  if (!/^\d+$/.test(id)) throw new Error('Falta el ID de la ciudad de origen');
  return id;
}

function coordenadas(valor) {
  const par = texto(valor).replace(/^\[(.*)\]$/, '$1').trim().match(/^(\d{1,3})\s*:\s*(\d{1,3})$/);
  return par ? `${Number(par[1])}:${Number(par[2])}` : null;
}

function identidadFlota(datos) {
  const id = texto(datos?.id);
  return { id: /^[a-z0-9_-]+$/i.test(id) ? id : null, coordenadas: coordenadas(datos?.coordenadas) };
}

function coincideFlota(esperada, actual) {
  const a = identidadFlota(esperada);
  const b = identidadFlota(actual);
  if (a.coordenadas && b.coordenadas && a.coordenadas !== b.coordenadas) return false;
  return a.id && b.id ? a.id === b.id : Boolean(a.coordenadas && a.coordenadas === b.coordenadas);
}

function cantidades(entrada = {}) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)
      || Object.entries(entrada).some(([id, n]) => !/^[a-z0-9][a-z0-9_-]*$/.test(id) || !cantidadValida(n))) {
    throw new Error('Usa IDs de barcos de guerra del catálogo y cantidades enteras');
  }
  return Object.fromEntries(Object.entries(entrada).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)));
}

function mismasUnidades(a, b) {
  return JSON.stringify(cantidades(a)) === JSON.stringify(cantidades(b));
}

async function conPestana(vista, operar) {
  const pestana = vista.tab ?? vista;
  if (PESTANAS_EN_USO.has(pestana)) throw new Error('La pestaña ya tiene una incursión naval en preparación');
  PESTANAS_EN_USO.add(pestana);
  try {
    return await operar();
  } finally {
    PESTANAS_EN_USO.delete(pestana);
  }
}

async function comprobarCuenta(vista, cuenta, origenId, verificarOrigen = true) {
  const servidor = new URL(cuenta.servidor).origin;
  const actual = await vista.leerContexto();
  if (!/^https:\/\/s\d+-[a-z0-9]+\.ikariam\.gameforge\.com$/.test(servidor)
      || actual.servidor !== servidor || !cuenta.id || !cuenta.mundo || !texto(cuenta.jugador)
      || texto(actual.jugador) !== texto(cuenta.jugador) || !actual.propias?.map(String).includes(origenId)
      || (verificarOrigen && String(actual.ciudadId) !== origenId)) {
    throw new Error('La cuenta, el servidor o la ciudad de origen no coinciden con la orden');
  }
}

function confirmarFicha(ficha, marcador) {
  const identidad = identidadFlota(ficha);
  const marcadorIdentificado = marcador && (marcador.id || marcador.coordenadas);
  if (ficha?.tipo !== TIPO || !esFlotaBarbara(ficha.nombre) || (!identidad.id && !identidad.coordenadas)
      || (marcadorIdentificado && !coincideFlota(marcador, ficha))) {
    throw new Error('La ficha no acredita la identidad de la flota bárbara');
  }
  const targetId = identidad.id ? `flota-barbara:${identidad.id}` : `flota-barbara:[${identidad.coordenadas}]`;
  return { ...ficha, ...identidad, targetId };
}

export async function inspeccionarFlotaBarbara(vista, { cuenta, origenId, pista } = {}) {
  return conPestana(vista, async () => {
    const origen = identificadorCiudad(origenId);
    await comprobarCuenta(vista, cuenta, origen, false);
    const anterior = await vista.leerFormulario();
    if (anterior?.campos?.some(campo => campo.cantidad > 0)) throw new Error('Hay un borrador naval abierto');

    await vista.seleccionarCiudad(origen);
    await comprobarCuenta(vista, cuenta, origen);
    await vista.verMundo();
    if (pista) await vista.centrarMapa(pista);
    const marcadores = (await vista.leerMarcadores()).filter(marcador => esFlotaBarbara(marcador.nombre));
    const candidatos = pista ? marcadores.filter(marcador => coincideFlota(pista, marcador)) : marcadores;
    if (!candidatos.length) return { estado: 'sin_objetivo_visible', origenId: origen, pista: pista ?? null };
    if (candidatos.length !== 1) return { estado: 'objetivo_ambiguo', origenId: origen, cantidad: candidatos.length };

    const marcador = candidatos[0];
    await vista.abrirMarcador(marcador);
    const objetivo = confirmarFicha(await vista.leerObjetivo(), marcador);
    return { estado: 'objetivo_observado', cuenta, origenId: origen, objetivo };
  });
}

async function comprobarFormulario(vista, corte, catalogo) {
  await comprobarCuenta(vista, corte.cuenta, corte.origenId);
  const formulario = await vista.leerFormulario();
  if (formulario?.tipo !== TIPO || String(formulario.origenId) !== corte.origenId
      || !coincideFlota(corte.objetivo, formulario.objetivo)
      || !esFlotaBarbara(formulario.objetivo?.nombre)
      || (formulario.objetivo.nivel != null && corte.objetivo.nivel != null
        && formulario.objetivo.nivel !== corte.objetivo.nivel)
      || !Array.isArray(formulario.campos) || !formulario.campos.length) {
    throw new Error('El formulario debe acreditar origen, flota bárbara y modalidad naval');
  }
  const IDs = new Set(catalogo.filter(unidad => unidad.faction === 'player').map(unidad => unidad.id));
  const campos = formulario.campos;
  if (campos.some(campo => !IDs.has(campo.id) || !campo.control
      || !cantidadValida(campo.cantidad) || !cantidadValida(campo.disponible))
      || new Set(campos.map(campo => campo.id)).size !== campos.length
      || new Set(campos.map(campo => campo.control)).size !== campos.length) {
    throw new Error('Las casillas y existencias navales no son inequívocas');
  }
  if (formulario.mercantes !== 0 || formulario.ambrosia !== 0) {
    throw new Error('El formulario debe mostrar un despacho de barcos de guerra sin mercantes ni Ambrosía');
  }
  return formulario;
}

export async function abrirFormularioIncursionNaval(vista, corte, catalogo, { destinoBotin = corte?.origenId } = {}) {
  return conPestana(vista, async () => {
    if (corte?.estado !== 'objetivo_observado') throw new Error('Falta la observación de la flota bárbara');
    await comprobarCuenta(vista, corte.cuenta, corte.origenId);
    const objetivo = confirmarFicha(await vista.leerObjetivo(), corte.objetivo);
    if (objetivo.targetId !== corte.objetivo.targetId) throw new Error('La ficha abierta cambió de objetivo');
    const receptor = identificadorCiudad(destinoBotin);
    await vista.abrirFormularioAtaque(receptor);
    const formulario = await comprobarFormulario(vista, corte, catalogo);
    if (formulario.destinoBotinId && String(formulario.destinoBotinId) !== receptor) {
      throw new Error('Cambió la colonia receptora del botín');
    }
    return formulario;
  });
}

function comprobarFormacion(formulario, unidades, reservas, verificarCantidades) {
  const campos = new Map(formulario.campos.map(campo => [campo.id, campo]));
  for (const [id, cantidad] of Object.entries(unidades)) {
    const campo = campos.get(id);
    if (!campo || campo.disponible - (reservas[id] ?? 0) < cantidad) {
      throw new Error('La flota disponible y sus reservas no permiten enviar ' + id);
    }
  }
  if (verificarCantidades
      && formulario.campos.some(campo => campo.cantidad !== (unidades[campo.id] ?? 0))) {
    throw new Error('Las cantidades del formulario cambiaron');
  }
}

export async function prepararIncursionNaval(vista, corte, { catalogo, unidades, reservas } = {}) {
  return conPestana(vista, async () => {
    const formacion = cantidades(unidades);
    const reservadas = cantidades(reservas);
    if (!Object.keys(formacion).length) throw new Error('Indica la formación naval seleccionada por GENERAL');
    const inicial = await comprobarFormulario(vista, corte, catalogo);
    if (inicial.campos.some(campo => campo.cantidad !== 0)) throw new Error('El formulario ya contiene barcos');
    const destinoBotinId = inicial.destinoBotinId == null ? null : identificadorCiudad(inicial.destinoBotinId);
    comprobarFormacion(inicial, formacion, reservadas, false);
    const tocados = new Map();
    try {
      for (const campo of inicial.campos.filter(campo => formacion[campo.id])) {
        tocados.set(campo.control, formacion[campo.id]);
        await vista.ponerCantidad(campo.control, formacion[campo.id]);
      }
      const cargado = await comprobarFormulario(vista, corte, catalogo);
      comprobarFormacion(cargado, formacion, reservadas, true);
      if (destinoBotinId && String(cargado.destinoBotinId) !== destinoBotinId) {
        throw new Error('Cambió la colonia receptora del botín');
      }
      return { estado: 'borrador', corte, unidades: formacion, destinoBotinId, viaje: texto(cargado.viaje) || null };
    } catch (error) {
      try {
        const actual = await comprobarFormulario(vista, corte, catalogo);
        for (const campo of actual.campos.filter(campo => tocados.get(campo.control) === campo.cantidad)) {
          await vista.ponerCantidad(campo.control, 0);
        }
      } catch {
        throw new Error('Comprueba el borrador naval en la pestaña. ' + error.message, { cause: error });
      }
      throw error;
    }
  });
}

function unidadesCoinciden(serializadas, esperadas) {
  if (typeof serializadas !== 'string') return false;
  try {
    return mismasUnidades(JSON.parse(serializadas), esperadas);
  } catch {
    return false;
  }
}

function comprobarOrden(borrador, orden) {
  const { cuenta, origenId, objetivo } = borrador.corte;
  const efecto = orden?.order_effect;
  if (orden?.action_type !== TIPO || orden.account_id !== cuenta.id || orden.world !== cuenta.mundo
      || String(orden.city_id) !== origenId || efecto?.target_id !== objetivo.targetId
      || !unidadesCoinciden(efecto?.parameters?.units, borrador.unidades)
      || ((borrador.destinoBotinId || efecto?.parameters?.loot_destination)
        && texto(efecto?.parameters?.loot_destination) !== borrador.destinoBotinId)
      || !orden.decision_id || !orden.id || !orden.idempotency_key) {
    throw new Error('La orden aprobada debe coincidir con la cuenta, la flota bárbara y el lote del borrador');
  }
}

function movimientoAcreditado(intento, movimiento) {
  if (movimiento?.tipo !== TIPO || !texto(movimiento.id) || !texto(movimiento.referencia)
      || String(movimiento.origenId) !== String(intento.orden.city_id)
      || !coincideFlota(intento.objetivo, movimiento.objetivo)
      || !mismasUnidades(movimiento.unidades, intento.unidades)) return false;
  if (Array.isArray(intento.movimientosPrevios)) return !intento.movimientosPrevios.includes(String(movimiento.id));
  return Date.parse(movimiento.salida) >= Date.parse(intento.registradoEn);
}

export async function conciliarIncursionNaval(vista, intento, diario) {
  if (!['dispatch_pending', 'unknown'].includes(intento.estado)) return intento;
  const movimiento = await vista.leerMovimiento(intento);
  if (!movimientoAcreditado(intento, movimiento)) return intento;
  const recibo = { ...intento, estado: 'issued', movimiento };
  await diario.guardar(intento.orden.idempotency_key, recibo);
  return recibo;
}

export async function confirmarIncursionNaval(vista, borrador, {
  ordenAutorizada, diario, catalogo, reservas, movimientosPrevios, ahora = () => new Date(),
} = {}) {
  return conPestana(vista, async () => {
    if (borrador?.estado !== 'borrador'
        || ['leer', 'reservar', 'guardar'].some(metodo => typeof diario?.[metodo] !== 'function')) {
      throw new Error('EXECUTOR debe aportar el borrador y el diario de despachos');
    }
    comprobarOrden(borrador, ordenAutorizada);
    const { corte, unidades } = borrador;
    const orden = ordenAutorizada;
    const clave = orden.idempotency_key;
    const objetivo = corte.objetivo;
    const intento = { orden, objetivo, unidades, estado: 'dispatch_pending', registradoEn: ahora().toISOString() };
    if (movimientosPrevios != null) {
      if (!Array.isArray(movimientosPrevios) || movimientosPrevios.some(id => !texto(id))) {
        throw new Error('Los movimientos previos deben ser identificadores observados en Milicia');
      }
      intento.movimientosPrevios = movimientosPrevios.map(String);
    }
    const previo = await diario.leer(intento);
    if (previo) return { ...previo, reenvioBloqueado: true };

    const reservadas = cantidades(reservas);
    const revalidar = async () => {
      const formulario = await comprobarFormulario(vista, corte, catalogo);
      comprobarFormacion(formulario, unidades, reservadas, true);
      if (formulario.confirmacionDisponible !== true) throw new Error('El control de ataque ya no está habilitado');
      if (borrador.destinoBotinId && String(formulario.destinoBotinId) !== borrador.destinoBotinId) {
        throw new Error('Cambió la colonia receptora del botín');
      }
      if (objetivo.expiraEn && Date.parse(objetivo.expiraEn) <= ahora().getTime()) {
        throw new Error('La ventana observada de la flota bárbara ha caducado');
      }
    };
    await revalidar();
    if (await diario.reservar(intento) !== true) {
      return { ...((await diario.leer(intento)) ?? intento), reenvioBloqueado: true };
    }

    let clicIntentado = false;
    let recibo;
    try {
      await revalidar();
      clicIntentado = true;
      await vista.confirmarEnvio();
      recibo = { ...intento, estado: 'unknown' };
    } catch (error) {
      recibo = { ...intento, estado: clicIntentado ? 'unknown' : 'failed', detalle: error.message };
    }
    await diario.guardar(clave, recibo);
    if (!clicIntentado) return recibo;
    return conciliarIncursionNaval(vista, recibo, diario);
  });
}

function controlPorEtiqueta(raiz, etiqueta) {
  return raiz.getByRole('link', { name: etiqueta })
    .or(raiz.getByRole('button', { name: etiqueta }));
}

function coordenadasDeCasilla(casilla, referencias) {
  const objetivo = casilla.match(/^tile_(\d+)_(\d+)$/);
  if (!objetivo) return null;
  const posibles = referencias.flatMap(([id, titulo]) => {
    const local = id.match(/^tile_(\d+)_(\d+)$/);
    const mundo = titulo.match(/\[(\d{1,3}):(\d{1,3})\]/);
    if (!local || !mundo) return [];
    return [`${Number(mundo[1]) + Number(objetivo[1]) - Number(local[1])}:${Number(mundo[2]) + Number(objetivo[2]) - Number(local[2])}`];
  });
  return posibles.length >= 2 && new Set(posibles).size === 1 ? coordenadas(posibles[0]) : null;
}

async function leerMarcadoresNativos(mapa) {
  const mar = mapa.locator(FLOTA_NATIVA).filter({ visible: true });
  const datos = await mar.evaluateAll(nodos => nodos.map((nodo, indice) => {
    const casilla = nodo.parentElement;
    return { indice, idCasilla: casilla.id,
      referencias: [...casilla.parentElement.children].filter(vecina => vecina.title)
        .map(vecina => [vecina.id, vecina.title]) };
  }));
  return datos.map(({ indice, idCasilla, referencias }) => ({
    nombre: 'Flota de los bárbaros',
    coordenadas: coordenadasDeCasilla(idCasilla, referencias),
    idCasilla,
    nativo: true,
    control: mar.nth(indice),
  }));
}

async function leerMarcadoresVisibles(mapa) {
  const nativos = await leerMarcadoresNativos(mapa);
  if (nativos.length) return nativos;
  const titulos = mapa.locator('[title^="flota " i], [aria-label^="flota " i], img[alt^="flota " i], [title^="barbarian fleet" i]');
  const localizadores = controlPorEtiqueta(mapa, FLOTAS)
    .or(mapa.getByRole('img', { name: FLOTAS })).or(titulos).filter({ visible: true });
  const datos = await localizadores.evaluateAll((nodos, patron) => {
    const reconocida = new RegExp(patron, 'iu');
    const distintos = new Map();
    nodos.forEach((nodo, indice) => {
      const posibles = [nodo.getAttribute('aria-label'), nodo.getAttribute('title'), nodo.getAttribute('alt'),
        nodo.innerText, nodo.querySelector('img')?.alt];
      const nombre = posibles.map(valor => valor?.trim()).find(valor => valor && reconocida.test(valor));
      if (!nombre) return;
      const boton = nodo.closest('a,button,[role="link"],[role="button"]') ?? nodo;
      const coordenadas = nombre.match(/\[(\d{1,3}\s*:\s*\d{1,3})\]/)?.[1];
      const previa = distintos.get(boton);
      if (!previa || (coordenadas && !previa.coordenadas)) distintos.set(boton, { indice, nombre, coordenadas });
    });
    return [...distintos.values()];
  }, FLOTAS.source);
  return datos.map(({ indice, ...marcador }) => ({ ...marcador, control: localizadores.nth(indice) }));
}

async function leerFichaNativa(panel, marcador) {
  const datos = await panel.evaluate(nodo => {
    const encabezados = [...nodo.querySelectorAll('h3')];
    const titulo = encabezados.find(h => /^flota de los b[aá]rbaros$/iu.test(h.innerText.trim()));
    const militares = encabezados.find(h => /^barcos de guerra de la flota de los b[aá]rbaros$/iu.test(h.innerText.trim()));
    let tabla = militares?.nextElementSibling;
    if (!tabla?.matches('table')) tabla = militares?.parentElement?.querySelector('table');
    const cabecera = tabla?.rows[0];
    const cantidades = tabla?.rows[1];
    const escuadras = [...(cabecera?.cells ?? [])].map((celda, indice) => ({
      icono: [...(celda.querySelector('.fleet')?.classList ?? [])].find(c => /^s\d+$/.test(c)),
      cantidad: Number(cantidades?.cells[indice]?.innerText.replace(/[.\s]/g, '')),
    }));
    const nivel = nodo.innerText.match(/Nivel:\s*(\d+)/iu)?.[1];
    return { nombre: titulo?.innerText.trim(), nivel: nivel == null ? null : Number(nivel),
      tiempoRestante: nodo.innerText.match(/Tiempo disponible[^:\n]*:\s*([^\n]+)/iu)?.[1]?.trim(),
      escuadras };
  });
  const defensores = Object.fromEntries(datos.escuadras.filter(e => ICONOS_VERIFICADOS[e.icono] && cantidadValida(e.cantidad))
    .map(e => [ICONOS_VERIFICADOS[e.icono], e.cantidad]));
  const defensoresSinIdentificar = datos.escuadras.filter(e => !ICONOS_VERIFICADOS[e.icono] || !cantidadValida(e.cantidad));
  return { tipo: TIPO, coordenadas: marcador?.coordenadas, ...datos, defensores, defensoresSinIdentificar };
}

export function crearVistaIncursionNaval(tab, controles = {}) {
  const pagina = tab.playwright;
  const comun = crearVistaTrasladoMilitar(tab, { ...controles, leerIsla: () => null });
  let mapa;
  let marcadorAbierto;
  let destinoBotinId;
  let receptorEnFormulario;
  const unica = async localizador => {
    const visible = localizador.filter({ visible: true });
    await visible.waitFor({ state: 'visible', timeout: ESPERA_MS });
    if (await visible.count() !== 1) throw new Error('El control naval debe ser visible e inequívoco');
    return visible;
  };
  const seleccionarReceptor = async (menu, receptor) => {
    await menu.selectOption(receptor);
    const elegido = await menu.evaluate(el => el.value);
    if (elegido !== receptor) throw new Error('El juego no seleccionó la colonia receptora del botín');
    return elegido;
  };
  return {
    tab,
    leerContexto: comun.leerContexto,
    async seleccionarCiudad(id) {
      if (String((await comun.leerContexto()).ciudadId) !== String(id)) await comun.seleccionarCiudad(id);
    },
    async verMundo() {
      marcadorAbierto = null;
      destinoBotinId = null;
      receptorEnFormulario = null;
      const enlace = controles.verMundo ? await controles.verMundo(tab)
        : pagina.locator('#js_worldMapLink a').or(controlPorEtiqueta(pagina, MUNDO));
      await (await unica(enlace)).click();
      mapa = await unica(controles.mapa ? await controles.mapa(tab) : pagina.locator('#worldmap_iso #worldmap'));
    },
    centrarMapa: pista => controles.centrarMapa?.(tab, mapa, pista),
    leerMarcadores: () => controles.leerMarcadores ? controles.leerMarcadores(tab, mapa) : leerMarcadoresVisibles(mapa),
    async abrirMarcador(marcador) {
      if (marcador.nativo) {
        const vigente = (await leerMarcadoresNativos(mapa))
          .find(candidato => candidato.idCasilla === marcador.idCasilla && candidato.coordenadas === marcador.coordenadas);
        if (!vigente) throw new Error('El marcador nativo cambió tras la lectura del mapa');
        await (await unica(vigente.control)).click();
        marcadorAbierto = vigente;
        return;
      }
      const control = await unica(marcador.control);
      const vigente = await control.evaluate((nodo, esperado) => [nodo.getAttribute('aria-label'), nodo.getAttribute('title'),
        nodo.getAttribute('alt'), nodo.innerText, nodo.querySelector('img')?.alt]
        .some(valor => valor?.trim() === esperado), marcador.nombre);
      if (!vigente) throw new Error('El marcador cambió tras la lectura del mapa');
      await control.click();
      marcadorAbierto = marcador;
    },
    async leerObjetivo() {
      return controles.leerObjetivo ? controles.leerObjetivo(tab)
        : leerFichaNativa(await unica(pagina.locator(FICHA_NATIVA)), marcadorAbierto);
    },
    async abrirFormularioAtaque(receptor) {
      receptorEnFormulario = null;
      destinoBotinId = null;
      const entrada = controles.abrirFormulario ? await controles.abrirFormulario(tab)
        : pagina.locator('#js_islandBarbarianPlundering');
      const boton = await unica(entrada);
      const bloqueo = await boton.evaluate(el => el.closest('.disabled,[aria-disabled="true"]') ? el.title || el.innerText : null);
      if (bloqueo) throw new Error(bloqueo);
      const selector = pagina.locator('#js_destinationCities select[name="lootDestination"]');
      if (await selector.count()) {
        destinoBotinId = await seleccionarReceptor(await unica(selector), receptor);
      }
      await boton.click();
      const formulario = pagina.locator('#blockadeForm').filter({ visible: true });
      if (!controles.abrirFormulario) await unica(formulario);
      if (await formulario.count() !== 1) return;
      const directo = formulario.locator('select[name="lootDestination"]').filter({ visible: true });
      const destino = await directo.count() ? directo
        : formulario.locator('select').filter({ has: pagina.locator(`option[value="${receptor}"]`), visible: true });
      if (await destino.count()) {
        receptorEnFormulario = await unica(destino);
        destinoBotinId = await seleccionarReceptor(receptorEnFormulario, receptor);
      }
    },
    async leerFormulario() {
      if (!controles.leerFormulario) return null;
      const formulario = await comun.leerFormulario();
      if (!formulario) return null;
      const receptor = receptorEnFormulario ? await receptorEnFormulario.evaluate(el => el.value) : destinoBotinId;
      if (receptor && formulario.destinoBotinId != null && String(formulario.destinoBotinId) !== receptor) {
        throw new Error('La colonia receptora visible cambió');
      }
      return receptor ? { ...formulario, destinoBotinId: receptor } : formulario;
    },
    ponerCantidad: comun.ponerCantidad,
    confirmarEnvio: comun.confirmarEnvio,
    leerMovimiento: intento => controles.leerMovimiento(tab, intento),
  };
}
