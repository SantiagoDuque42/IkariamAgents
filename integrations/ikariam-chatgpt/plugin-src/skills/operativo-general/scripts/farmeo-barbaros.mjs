/**
 * GENERAL · Prepara un saqueo NPC en la isla de la ciudad de origen.
 * Recibe una pestaña Work y el catálogo y simulador de combate de Ikariam.
 * Las únicas escrituras en el juego son cantidades de un formulario local.
 */

const ESPERA = 12_000;
const CIUDAD = '#changeCityForm .dropDownButton a';
const OPCIONES_CIUDAD = '#dropDown_js_citySelectContainer li[selectvalue]';
const MAPA_ISLA = '#js_islandLink a';
const PUEBLO = '#barbarianVillage.mainContentBox';
const FORMULARIO = '#plunderForm';
const CAMPOS_DE_BOTIN = Object.freeze({
  oro: 'gold', madera: 'resource', vino: 'tradegood1', marmol: 'tradegood2',
  cristal: 'tradegood3', azufre: 'tradegood4',
});

const NOMBRES_BÁRBAROS = Object.freeze({
  'aporreador barbaro': 'barbarian-scout',
  'explorador barbaro': 'barbarian-scout',
  'explorador barbaro (garrote)': 'barbarian-scout',
  'gran hacha barbara': 'barbarian-axe-swinger',
  'gran hacha barbaro': 'barbarian-axe-swinger',
  'caminante de guerra barbaro': 'barbarian-war-walker',
  'clavacuchillos barbaro': 'barbarian-knifeman',
  'lanzahachas barbaro': 'barbarian-axe-thrower',
  'ariete barbaro': 'barbarian-ram',
  'catapulta barbara': 'barbarian-catapult',
  'dirigible barbaro': 'barbarian-dirigible',
  'caza barbaro': 'barbarian-fighter',
});

const ID_BÁRBAROS_VERIFICADOS = Object.freeze({ s320: 'barbarian-scout', s324: 'barbarian-ram' });
const PESTAÑAS_EN_USO = new WeakSet();
const TEXTO_RUINAS = /\ben ruinas\b|\ben reconstrucci[oó]n\b|\bse (?:est[áa] )?reconstru\w*\b|\b(?:aldea|pueblo) (?:est[áa] )?destruid[oa]/i;

const texto = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const clave = value => texto(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const suma = numeros => numeros.reduce((acumulado, numero) => acumulado + numero, 0);

function entero(valor, etiqueta) {
  const visible = texto(valor);
  const resultado = Number(visible.replace(/[ .]/g, ''));
  if (!/^(?:\d+|\d{1,3}(?:[ .]\d{3})+)$/.test(visible) || !Number.isSafeInteger(resultado)) {
    throw new Error(`Cifra no verificable para ${etiqueta} (${visible})`);
  }
  return resultado;
}

export function mercantesParaBotin({ materiales, peso = 0, porTropas = 0, capacidad = 500 }) {
  materiales = entero(materiales, 'materiales');
  peso = entero(peso, 'peso de las tropas');
  porTropas = entero(porTropas, 'mercantes para las tropas');
  capacidad = entero(capacidad, 'capacidad por mercante');
  if (!capacidad || !Number.isSafeInteger(materiales + peso)) throw new Error('Capacidad de carga inválida');
  const total = Math.max(porTropas, Math.ceil((materiales + peso) / capacidad));
  return { materiales, peso, porTropas, capacidad, total, extra: total - porTropas };
}

// Los niveles de la aldea y del campo terrestre son escalas distintas.
export function campoDelPueblo(nivel) {
  const tramo = [9, 29, 39, 49, 50].findIndex(maximo => nivel <= maximo);
  if (!Number.isInteger(nivel) || nivel < 1 || tramo < 0) throw new Error('Nivel de bárbaros fuera del catálogo');
  return [4, 9, 16, 24, 25][tramo];
}

function leerGuarnicion(columnas, tablaPresente, sinTropas) {
  const tropas = Object.create(null);
  let muralla = 0;
  const pendientes = [];
  if (!tablaPresente && !sinTropas) pendientes.push('guarnición no visible');
  for (const { nombre, sprite, cantidad } of columnas) {
    if (sprite === 's314' || ['muro', 'muralla', 'muralla de la ciudad'].includes(clave(nombre))) {
      muralla = entero(texto(cantidad).replace(/^nivel\s+/i, ''), 'nivel de muralla');
      continue;
    }
    const unidades = entero(cantidad, nombre || sprite);
    if (!unidades) continue;
    const id = ID_BÁRBAROS_VERIFICADOS[sprite] ?? NOMBRES_BÁRBAROS[clave(nombre)];
    if (!id) pendientes.push(`${nombre || sprite} ×${unidades}`);
    else tropas[id] = (tropas[id] ?? 0) + unidades;
  }
  return { tropas, muralla, pendientes, columnas };
}

async function contexto(tab) {
  const url = new URL(await tab.url());
  if (url.protocol !== 'https:' || !/^s\d+-es\.ikariam\.gameforge\.com$/.test(url.hostname)) {
    throw new Error('Abre una partida de Ikariam en español');
  }
  const datos = await tab.playwright.evaluate(selector => {
    const isla = document.querySelector('#js_islandBread');
    return {
      ciudad: document.querySelector(selector)?.innerText,
      cuenta: document.querySelector('a[href*="view=optionsAccount"][href*="page=account"]')?.innerText,
      reloj: document.querySelector('#servertime')?.innerText,
      isla: isla?.innerText,
      enlaceIsla: isla?.getAttribute('href'),
    };
  }, CIUDAD);
  const ciudad = texto(datos.ciudad);
  const coords = ciudad.match(/^\[(\d+:\d+)\] .+/)?.[1];
  const cuenta = texto(datos.cuenta);
  if (!coords || !cuenta) throw new Error('No se pudo identificar la ciudad activa y la cuenta');
  const islaId = datos.enlaceIsla && new URL(datos.enlaceIsla, url).searchParams.get('islandId');
  return { servidor: url.origin, cuenta, ciudad, coords, islaId, isla: texto(datos.isla), reloj: texto(datos.reloj) };
}

async function seleccionarCiudad(tab, origen, actual) {
  const objetivo = texto(origen);
  if (!objetivo || objetivo === actual.ciudad) return actual;
  await tab.playwright.locator(CIUDAD).click({ timeout: ESPERA });
  const opciones = tab.playwright.locator(`${OPCIONES_CIUDAD} a`).filter({ visible: true });
  const ciudades = await opciones.evaluateAll(enlaces => enlaces.map(enlace => ({
    id: enlace.closest('li')?.getAttribute('selectvalue'), nombre: enlace.innerText,
  })));
  const coincidencias = ciudades.filter(({ id, nombre }) => {
    const etiqueta = texto(nombre);
    return objetivo === id || objetivo === etiqueta || objetivo === etiqueta.replace(/^\[\d+:\d+\] /, '');
  });
  if (coincidencias.length !== 1 || !/^\d+$/.test(coincidencias[0].id ?? '')) {
    throw new Error(`Elige una ciudad inequívoca (nombre con coordenadas o ID) para ${objetivo}`);
  }
  const id = coincidencias[0].id;
  const etiqueta = texto(coincidencias[0].nombre);
  await tab.playwright.locator(`${OPCIONES_CIUDAD}[selectvalue="${id}"] a`).click({ timeout: ESPERA });
  const patron = etiqueta.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  const etiquetaExacta = new RegExp(`^\\s*${patron}\\s*$`);
  await tab.playwright.locator(CIUDAD).filter({ hasText: etiquetaExacta }).waitFor({ state: 'visible', timeout: ESPERA });
  // Cargar la ciudad tras cambiar el selector fija el origen de la siguiente vista.
  if (typeof tab.goto === 'function') {
    const direccion = new URL('/', actual.servidor);
    direccion.search = new URLSearchParams({ view: 'city', cityId: id, currentCityId: id });
    if (await tab.url() !== direccion.href) await tab.goto(direccion.href);
    await tab.playwright.locator(CIUDAD).filter({ hasText: etiquetaExacta }).waitFor({ state: 'visible', timeout: ESPERA });
  }
  const seleccionada = await contexto(tab);
  if (seleccionada.ciudad !== etiqueta || seleccionada.cuenta !== actual.cuenta) {
    throw new Error('La selección de la ciudad cambió');
  }
  return seleccionada;
}

function mismaIsla(a, b) {
  return a.servidor === b.servidor && a.cuenta === b.cuenta && a.ciudad === b.ciudad
    && a.islaId === b.islaId && /^\d+$/.test(a.islaId ?? '') && b.isla.includes(`[${b.coords}]`);
}

export async function leerPuebloBarbaro(tab, { origen, cuenta } = {}) {
  const actual = await contexto(tab);
  if (cuenta && actual.cuenta !== cuenta) throw new Error('La cuenta activa no coincide con la solicitada');
  const seleccionada = await seleccionarCiudad(tab, origen, actual);
  await tab.playwright.locator(MAPA_ISLA).click({ timeout: ESPERA });
  const mapa = tab.playwright.locator('#barbarianLink');
  await mapa.waitFor({ state: 'visible', timeout: ESPERA });
  const isla = await contexto(tab);
  if (!mismaIsla({ ...seleccionada, islaId: isla.islaId }, isla)) throw new Error('El mapa pertenece a otra isla');
  await mapa.click({ timeout: ESPERA });
  const panel = tab.playwright.locator(PUEBLO);
  await panel.waitFor({ state: 'visible', timeout: ESPERA });
  if (!mismaIsla(isla, await contexto(tab))) {
    throw new Error('Cambió la ciudad de origen al abrir el pueblo bárbaro');
  }
  const vista = await panel.evaluate((elemento, recursos) => {
    const normal = valor => String(valor ?? '').replace(/\s+/g, ' ').trim();
    const cabecera = [...elemento.querySelectorAll('tr')].filter(fila => fila.cells.length === 2);
    const nivel = cabecera.find(fila => /^Nivel\s*:$/i.test(normal(fila.cells[0].innerText)));
    const nombre = cabecera.find(fila => /^Nombre\s*:$/i.test(normal(fila.cells[0].innerText)));
    const tabla = elemento.querySelector('table.militaryList');
    const filas = [...(tabla?.rows ?? [])];
    const columnas = filas.flatMap((fila, i) => [...fila.cells].flatMap((celda, j) => {
      const icono = celda.querySelector('.army');
      return icono ? [{
        sprite: [...icono.classList].find(c => /^s\d+$/.test(c)),
        nombre: icono.querySelector('.tooltip')?.textContent || icono.title,
        cantidad: filas[i + 1]?.cells[j]?.innerText,
      }] : [];
    }));
    const saquear = [...document.querySelectorAll('#js_islandBarbarianPlundering')]
      .find(a => a.getClientRects().length && a.getAttribute('aria-disabled') !== 'true' && !a.classList.contains('disabled'));
    return {
      nivel: nivel?.cells[1]?.innerText, nombre: nombre?.cells[1]?.innerText,
      botin: Object.fromEntries(Object.entries(recursos).map(([recurso, sufijo]) => [
        recurso, elemento.querySelector(`#js_islandBarbarianResource${sufijo}`)?.innerText,
      ])),
      estado: elemento.innerText, columnas, tablaPresente: !!tabla && columnas.length > 0,
      enlace: saquear?.getAttribute('href'),
    };
  }, CAMPOS_DE_BOTIN);

  const enlace = vista.enlace && new URL(vista.enlace, isla.servidor);
  const parametros = enlace?.searchParams;
  const saqueoInsular = enlace?.origin === isla.servidor && parametros.get('view') === 'plunder'
    && parametros.get('barbarianVillage') === '1' && parametros.get('destinationCityId') === '0'
    && parametros.get('islandId') === isla.islaId && !parametros.has('action');
  const lineasEstado = vista.estado.split('\n').map(texto).filter(Boolean);
  const indiceRuinas = lineasEstado.findIndex(linea => TEXTO_RUINAS.test(linea));
  const reconstruccion = indiceRuinas < 0 ? null : lineasEstado[indiceRuinas];
  const lineaSiguiente = lineasEstado[indiceRuinas + 1];
  const plazoVisible = reconstruccion && /^\d+(?::\d+){1,2}$|^\d+\s*(?:d|h|m|s)(?:\s*\d+\s*(?:h|m|s))*$/i.test(lineaSiguiente ?? '')
    ? lineaSiguiente : null;
  const base = { ...isla, observadoEn: new Date().toISOString(), nombre: texto(vista.nombre),
    nivel: vista.nivel == null ? null : entero(vista.nivel, 'nivel del pueblo') };
  if (reconstruccion || !saqueoInsular) {
    return { ...base, atacable: false, estado: reconstruccion ? 'reconstruccion' : 'saqueo_no_disponible',
      reconstruccion, plazoVisible };
  }
  const botin = Object.fromEntries(Object.entries(vista.botin).map(([recurso, n]) => [recurso, entero(n, recurso)]));
  const materiales = suma(Object.keys(CAMPOS_DE_BOTIN).filter(r => r !== 'oro').map(r => botin[r]));
  const guarnicion = leerGuarnicion(vista.columnas, vista.tablaPresente, /\b(?:sin tropas|no quedan tropas|no hay unidades)\b/i.test(vista.estado));
  return { ...base, botin, materiales, guarnicion, atacable: true, enlaceSaquear: enlace.href };
}

async function fichaFormulario(tab) {
  const vista = await tab.playwright.locator(FORMULARIO).evaluate(formulario => {
    const campo = selector => formulario.querySelector(selector);
    return {
      origen: campo('p')?.innerText, destino: campo('p strong')?.innerText,
      unidades: [...formulario.querySelectorAll('ul.assignUnits li[title]')].flatMap(fila => {
        const entrada = fila.querySelector('input[type="text"][id^="cargo_army_"]');
        return entrada ? [{ nombre: fila.title, id: entrada.id, cantidad: entrada.value,
          disponible: fila.querySelector('.amount')?.innerText }] : [];
      }),
      mercantes: document.querySelector('li[title="Barcos mercantes disponibles/total"]')?.innerText,
      porTropas: campo('#transporterCount')?.innerText,
      extra: campo('#extraTransporter')?.value,
      peso: campo('.sum_weight')?.innerText,
      capacidad: campo('#totalFreight')?.innerText,
      viaje: campo('#journeyTime')?.innerText,
      vuelta: campo('#returnTime')?.innerText,
    };
  });
  const mercantes = texto(vista.mercantes).match(/^([\d .]+)\s*\([\d .]+\)$/)?.[1];
  return {
    ...vista, mercantes: entero(mercantes, 'mercantes libres'),
    porTropas: entero(vista.porTropas, 'mercantes de tropa'), extra: entero(vista.extra, 'mercantes extra'),
    peso: entero(vista.peso, 'peso a transportar'), capacidad: entero(vista.capacidad, 'espacio de botín'),
    unidades: vista.unidades.map(u => ({ ...u, cantidad: entero(u.cantidad, u.nombre), disponible: entero(u.disponible, u.nombre) })),
  };
}

function formularioVacio(ficha) {
  return ficha.extra === 0 && ficha.porTropas === 0 && ficha.unidades.every(u => u.cantidad === 0);
}

async function comprobarDestino(tab, pueblo, ficha) {
  const actual = await contexto(tab);
  const origen = pueblo.ciudad.replace(/^\[\d+:\d+\] /, '');
  if (!mismaIsla(pueblo, actual) || clave(ficha.destino) !== 'pueblo de los barbaros'
      || !texto(ficha.origen).includes(`de ${origen} saquear`)) {
    throw new Error('El formulario no corresponde al pueblo y ciudad verificados');
  }
}

export async function abrirFormularioBarbaro(tab, pueblo) {
  if (!pueblo.atacable) throw new Error('La aldea no tiene un saqueo disponible');
  const actual = await contexto(tab);
  if (!mismaIsla(pueblo, actual)) throw new Error('Cambió la isla antes de abrir el formulario');
  const abrir = tab.playwright.locator('#js_islandBarbarianPlundering').filter({ visible: true });
  const enlace = await abrir.getAttribute('href');
  if (!enlace || new URL(enlace, actual.servidor).href !== pueblo.enlaceSaquear) throw new Error('Cambió el enlace Saquear');
  await abrir.click({ timeout: ESPERA });
  await tab.playwright.locator(FORMULARIO).waitFor({ state: 'visible', timeout: ESPERA });
  const ficha = await fichaFormulario(tab);
  await comprobarDestino(tab, pueblo, ficha);
  return ficha;
}

function indexarUnidades(ficha, catalogo) {
  const nombres = new Map(catalogo.filter(u => !u.id.startsWith('barbarian-')).map(u => [clave(u.name), u]));
  return ficha.unidades.flatMap(u => {
    const tipo = nombres.get(clave(u.nombre));
    return tipo && u.disponible > 0 ? [{ ...tipo, casilla: u.id, disponible: u.disponible }] : [];
  });
}

function grupo(autorizadas, roles, casillas, factor, unidadPreferida) {
  let espacios = casillas.slots;
  const unidades = {};
  const conjunto = autorizadas.filter(u => roles.includes(u.role) && u.size > 0).sort((a, b) => {
    const puntuacion = u => u.role === 'front' ? u.hp / u.size : u.damage * u.accuracy / u.size;
    const preferencia = Number(b.id === unidadPreferida) - Number(a.id === unidadPreferida);
    return preferencia || puntuacion(b) - puntuacion(a);
  });
  for (const unidad of conjunto) {
    const porCasilla = Math.floor(casillas.capacity / unidad.size);
    if (!porCasilla || espacios <= 0) continue;
    const cantidad = Math.min(unidad.disponible, Math.ceil(espacios * porCasilla * factor));
    unidades[unidad.id] = cantidad;
    espacios -= Math.ceil(Math.min(cantidad, espacios * porCasilla) / porCasilla);
  }
  return unidades;
}

export async function planificarFarmeoBarbaros(pueblo, ficha, {
  catalogo, simularBatalla, taller = {}, capacidad = 500, mercantesReservados = 0, formacion = {},
  tropasAsignadas, limiteBotin,
} = {}) {
  const materiales = limiteBotin == null ? pueblo.materiales : Math.min(pueblo.materiales, entero(limiteBotin, 'botín previsto'));
  const mercantes = mercantesParaBotin({ materiales, capacidad });
  const libres = Math.max(0, ficha.mercantes - entero(mercantesReservados, 'mercantes reservados'));
  const base = { mercantes, libres, faltan: Math.max(0, mercantes.total - libres) };
  if (pueblo.guarnicion.pendientes.length) return { ...base, estado: 'guarnicion_pendiente' };
  if (!Array.isArray(catalogo) || typeof simularBatalla !== 'function') throw new Error('Faltan catálogo y simulador de GENERAL');

  const inventario = indexarUnidades(ficha, catalogo);
  const unidades = tropasAsignadas == null ? inventario : inventario.map(unidad => ({
    ...unidad, disponible: Math.min(unidad.disponible, entero(tropasAsignadas[unidad.id] ?? 0, unidad.nombre)),
  })).filter(unidad => unidad.disponible > 0);
  const defensa = pueblo.guarnicion.tropas;
  const defensores = catalogo.filter(u => defensa[u.id] > 0);
  if (defensores.length !== Object.keys(defensa).length) return { ...base, estado: 'guarnicion_fuera_del_catalogo' };
  const infanteria = unidades.find(u => u.role === 'front') ?? unidades.find(u => u.role === 'flank');
  if (!infanteria) return { ...base, estado: 'sin_primera_linea' };
  if (pueblo.guarnicion.muralla && !unidades.some(u => u.role === 'artillery')) {
    return { ...base, estado: 'falta_asedio' };
  }

  const escenario = { mode: 'land', fieldLevel: campoDelPueblo(pueblo.nivel), wallLevel: pueblo.guarnicion.muralla,
    sides: [{ ...taller, army: {} }, { army: defensa }] };
  const simular = (army, seed, maxRounds) => simularBatalla({ ...escenario, seed, maxRounds,
    sides: [{ ...escenario.sides[0], army }, escenario.sides[1]] });
  const referencia = await simular({ [infanteria.id]: 1 }, 17, 1);
  const lineas = referencia.field?.lanes;
  const roles = ['front', 'flank', 'ranged', 'artillery', 'air', 'antiAir'];
  if (!roles.every(rol => Number.isInteger(lineas?.[rol]?.slots) && Number.isInteger(lineas[rol].capacity))) {
    throw new Error('El simulador no devolvió las líneas del campo');
  }
  const necesitaAire = defensores.some(u => ['antiAir', 'air'].includes(u.role));
  const tieneMuralla = pueblo.guarnicion.muralla > 0;
  if (lineas.flank.slots > 0 && !unidades.some(u => u.id === 'swordsman')) {
    return { ...base, estado: 'faltan_espadachines' };
  }
  const amenazas = suma(Object.values(defensa));
  const probados = new Set();
  const victorias = [];
  const factores = amenazas <= 50 && !tieneMuralla ? [0.2, 0.5, 1, 2] : [0.6, 1, 1.5, 2];
  const candidatos = factores.map(factor => ({ factor }));
  if (formacion.gigantesEnFrente && unidades.some(u => u.id === 'steam-giant' && u.role === 'front')) {
    candidatos.unshift(...factores.map(factor => ({ factor, pesadaPreferida: 'steam-giant' })));
  }
  const rolesDelFrente = unidades.some(u => u.role === 'front') ? ['front'] : ['flank'];
  for (const { factor, pesadaPreferida } of candidatos) {
    const frente = grupo(unidades, rolesDelFrente, lineas.front, factor, pesadaPreferida);
    const disponibles = unidades.map(u => ({ ...u, disponible: u.disponible - (frente[u.id] ?? 0) })).filter(u => u.disponible > 0);
    const factorFlancos = formacion.llenarFlancos === false ? factor : Math.max(1, factor);
    const tropas = {
      ...frente,
      ...Object.fromEntries(Object.entries(grupo(disponibles, ['flank'], lineas.flank, factorFlancos, 'swordsman'))
        .map(([id, n]) => [id, (frente[id] ?? 0) + n])),
      ...grupo(disponibles, ['ranged'], lineas.ranged, factor),
      ...(tieneMuralla ? grupo(disponibles, ['artillery'], lineas.artillery, Math.max(1, factor)) : {}),
      ...grupo(disponibles, ['air'], lineas.air, factor),
      ...grupo(disponibles, necesitaAire ? ['antiAir'] : [], lineas.antiAir, factor),
    };
    const cocinero = disponibles.find(u => u.role === 'morale');
    if (cocinero && amenazas > 50) tropas[cocinero.id] = Math.min(cocinero.disponible, Math.ceil(10 * factor));
    const firma = JSON.stringify(tropas);
    if (!Object.keys(frente).length || probados.has(firma)) continue;
    probados.add(firma);
    const resultados = [];
    for (const semilla of [17, 67]) {
      const resultado = await simular(tropas, semilla, 20);
      if (resultado.winner !== 'attack' || !resultado.sides?.[0]?.remaining
          || resultado.excluded?.some(grupo => Object.keys(grupo).length)) break;
      const bajas = suma(Object.entries(tropas).map(([id, n]) => Math.max(0, n - (resultado.sides[0].remaining[id] ?? 0))));
      resultados.push({ semilla, ganador: resultado.winner, rondas: resultado.rounds?.length ?? null,
        bajas, advertencias: resultado.warnings ?? [] });
    }
    if (resultados.length === 2) victorias.push({ tropas, resultados, bajas: Math.max(...resultados.map(r => r.bajas)) });
  }
  const propuesta = victorias.sort((a, b) => {
    const preferencia = formacion.gigantesEnFrente
      ? Number(Boolean(b.tropas['steam-giant'])) - Number(Boolean(a.tropas['steam-giant'])) : 0;
    return a.bajas - b.bajas || preferencia || suma(Object.values(a.tropas)) - suma(Object.values(b.tropas));
  })[0];
  if (!propuesta) return { ...base, estado: 'sin_victoria_estimada', escenariosProbados: probados.size };
  return { ...base, ...propuesta, estado: base.faltan ? 'mercantes_insuficientes' : 'planificado',
    campo: escenario.fieldLevel, escenariosProbados: probados.size };
}

async function ponerCantidad(tab, id, n, teclear = false) {
  const campo = tab.playwright.locator(`${FORMULARIO} #${id}`);
  if (teclear) {
    await campo.press('Control+a');
    await campo.pressSequentially(String(n));
  } else {
    await campo.fill(String(n));
  }
  await campo.press('Tab');
}

async function rellenarBorrador(tab, pueblo, plan, opciones) {
  const antes = await fichaFormulario(tab);
  await comprobarDestino(tab, pueblo, antes);
  if (!formularioVacio(antes)) return { ...plan, estado: 'borrador_existente' };
  const casillas = new Map(indexarUnidades(antes, opciones.catalogo).map(u => [u.id, u]));
  const seleccion = Object.entries(plan.tropas).map(([id, n]) => ({ n, unidad: casillas.get(id) }));
  if (seleccion.some(({ unidad, n }) => !unidad || n > unidad.disponible)) return { ...plan, estado: 'inventario_cambiado' };

  const reservados = entero(opciones.mercantesReservados ?? 0, 'mercantes reservados');
  const libresAntes = Math.max(0, antes.mercantes - reservados);
  if (libresAntes < plan.mercantes.total) {
    return { ...plan, libres: libresAntes, faltan: plan.mercantes.total - libresAntes, estado: 'mercantes_insuficientes' };
  }
  const modificadas = [];
  try {
    for (const { unidad, n } of seleccion) {
      modificadas.push(unidad.casilla);
      await ponerCantidad(tab, unidad.casilla, n);
    }
    const base = await fichaFormulario(tab);
    await comprobarDestino(tab, pueblo, base);
    const mercantes = mercantesParaBotin({ materiales: plan.mercantes.materiales, peso: base.peso,
      porTropas: base.porTropas, capacidad: plan.mercantes.capacidad });
    if (opciones.maxMercantes != null && mercantes.total > opciones.maxMercantes) {
      return { ...plan, mercantes, estado: 'reserva_cambiada' };
    }
    const libres = Math.max(0, base.mercantes - reservados);
    if (mercantes.total > libres) return { ...plan, mercantes, libres, faltan: mercantes.total - libres, estado: 'mercantes_insuficientes' };
    modificadas.push('extraTransporter');
    await ponerCantidad(tab, 'extraTransporter', mercantes.extra, true);
    const ficha = await fichaFormulario(tab);
    await comprobarDestino(tab, pueblo, ficha);
    const cantidades = new Map(seleccion.map(({ unidad, n }) => [unidad.casilla, n]));
    if (ficha.unidades.some(u => u.cantidad !== (cantidades.get(u.id) ?? 0))
        || ficha.extra + ficha.porTropas !== mercantes.total || ficha.capacidad < mercantes.materiales
        || ficha.mercantes - reservados < mercantes.total) throw new Error('Ikariam recalculó la carga o la disponibilidad');
    modificadas.length = 0;
    return { ...plan, estado: 'preparado', mercantes, libres, faltan: 0,
      capacidadConfirmada: ficha.capacidad, viaje: ficha.viaje, vuelta: ficha.vuelta };
  } finally {
    if (modificadas.length) {
      const actual = await contexto(tab);
      if (mismaIsla(pueblo, actual) && await tab.playwright.locator(FORMULARIO).isVisible()) {
        for (const id of modificadas.reverse()) await ponerCantidad(tab, id, 0, id === 'extraTransporter');
      }
    }
  }
}

export async function prepararFarmeoBarbaros(tab, opciones = {}) {
  if (PESTAÑAS_EN_USO.has(tab)) throw new Error('GENERAL ya está preparando un saqueo en esta pestaña');
  PESTAÑAS_EN_USO.add(tab);
  try {
    if (await tab.playwright.locator(FORMULARIO).isVisible() && !formularioVacio(await fichaFormulario(tab))) {
      return { estado: 'borrador_existente' };
    }
    const pueblo = await leerPuebloBarbaro(tab, opciones);
    if (opciones.registrar) await opciones.registrar(pueblo);
    if ((opciones.nivelEsperado != null && pueblo.nivel !== opciones.nivelEsperado)
      || (opciones.islaEsperada && pueblo.coords !== opciones.islaEsperada)) {
      return { estado: 'aldea_cambiada', pueblo };
    }
    if (!pueblo.atacable) return { estado: pueblo.estado, pueblo };
    const ficha = await abrirFormularioBarbaro(tab, pueblo);
    const plan = await planificarFarmeoBarbaros(pueblo, ficha, opciones);
    const salida = opciones.rellenar !== false && plan.estado === 'planificado'
      ? await rellenarBorrador(tab, pueblo, plan, opciones) : plan;
    return { ...salida, pueblo, tiemposVisibles: {
      viaje: salida.viaje ?? ficha.viaje, vuelta: salida.vuelta ?? ficha.vuelta,
      etapa: salida.estado === 'preparado' ? 'borrador_verificado' : 'formulario_inicial'
    } };
  } finally {
    PESTAÑAS_EN_USO.delete(tab);
  }
}
