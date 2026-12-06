import { isDeepStrictEqual } from 'node:util';
import { leerInventarioCiudad, normalizarInventarioDOM } from './inventario-ciudad.mjs';

const materiales = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];

// Runs in the browser's read-only DOM scope. No reads from application state.
export function capturarVistaCiudad({ origen, cuenta, ciudadId, lugar }) {
  const normalizar = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
  const visibles = (selector, root = document) => [...root.querySelectorAll(selector)].filter(element =>
    element.getClientRects().length && !element.closest('[hidden], [aria-hidden="true"]')
    && (element.checkVisibility?.({ checkVisibilityCSS: true, checkOpacity: true }) ?? true));
  const unico = (selector, root) => {
    const matches = visibles(selector, root);
    return matches.length === 1 ? matches[0] : null;
  };
  const texto = element => normalizar(element?.innerText);
  const numero = value => {
    if (!/^(?:\d+|\d{1,3}(?:[. ]\d{3})+)$/u.test(value)) return null;
    const parsed = Number(value.replace(/[. ]/gu, ''));
    return Number.isSafeInteger(parsed) ? parsed : null;
  };
  if (location.origin !== origen) return { error: 'servidor_distinto' };
  const perfil = unico('a[href*="view=optionsAccount"]');
  if (!perfil || normalizar(perfil.getAttribute('title') || texto(perfil)) !== cuenta) {
    return { error: 'cuenta_no_verificada' };
  }
  const seleccion = unico('#changeCityForm #js_citySelectContainer a[title]');
  const intendencia = unico('#locations #js_CityPosition0Link');
  const href = intendencia?.getAttribute('href') ?? '';
  const lugarSeleccionado = normalizar(seleccion?.getAttribute('title') || texto(seleccion));
  if (lugarSeleccionado !== lugar || href.match(/[?&]cityId=(\d+)(?:&|$)/u)?.[1] !== ciudadId) {
    return { error: 'ciudad_no_verificada' };
  }
  const fechaVisible = texto(unico('#servertime'));
  if (!fechaVisible) return { error: 'reloj_ausente' };

  const indicador = key => numero(texto(unico('#topnaviResources #js_GlobalMenu_' + key)));
  const stocks = {};
  for (const material of ['wood', 'wine', 'marble', 'crystal', 'sulfur']) {
    const value = indicador(material);
    if (value !== null) stocks[material] = value;
  }
  const contador = texto(unico('#topnaviResources li.transporters')).match(/^([\d. ]+) \(([\d. ]+)\)$/u);
  const free = indicador('freeTransporters') ?? numero(contador?.[1] ?? '');
  const total = indicador('maxTransporters') ?? numero(contador?.[2] ?? '');
  const flota = free !== null && total !== null && free <= total ? { free, total } : null;
  const labels = visibles('#locations a[id^="js_CityPosition"][id$="Link"]').flatMap(element => {
    const position = Number(element.id.match(/^js_CityPosition(\d+)Link$/u)?.[1]);
    const label = normalizar(element.getAttribute('title') || element.getAttribute('aria-label'));
    return Number.isInteger(position) && position <= 24 && label ? [{ position, label }] : [];
  });

  const panel = unico('#constructionList');
  const rows = panel ? visibles(':scope > .currentUnit, :scope > li', panel) : [];
  const entradas = rows.map(row => {
    const nombre = texto(unico('.amount', row));
    const level = Number(nombre.match(/\bNivel\s+(\d+)\b/iu)?.[1]);
    const icon = unico('.buildingImg', row);
    const building = [...(icon?.classList ?? [])].find(key => key !== 'buildingImg') ?? null;
    const remaining = texto(unico('.countdown, .time', row)).replace(/ hasta terminación$/iu, '') || null;
    return {
      state: row.classList.contains('currentUnit') ? 'active' : 'queued',
      building,
      level: Number.isSafeInteger(level) && level > 0 ? level : null,
      remaining,
    };
  });
  const vacia = /^(?:no hay (?:edificios|construcciones|obras)|no se está construyendo)/iu.test(texto(panel));
  const cola = entradas.length && entradas.every(row => row.level !== null) ? entradas : (vacia ? [] : null);
  return { fechaVisible, stocks, labels, flota, cola, ciudadId };
}

function relojISO(fecha) {
  const match = fecha.match(/^(\d\d)\.(\d\d)\.(\d{4}) (\d{1,2}):(\d\d):(\d\d) (CET|CEST)$/u);
  if (!match) return null;
  const [, dia, mes, anio, hora, min, seg, zona] = match;
  const iso = anio + '-' + mes + '-' + dia + 'T' + hora.padStart(2, '0') + ':' + min + ':' + seg
    + (zona === 'CEST' ? '+02:00' : '+01:00');
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

const bytes = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length;

function desdeAX(screen, options) {
  const inventario = leerInventarioCiudad({ ...options, cityScreen: screen });
  const flotaLeida = screen.match(/Barcos mercantes disponibles\/total\s*\n\s*\d+ link Description: ([\d.\s]+) \(([\d.\s]+)\)/u);
  const [free, total] = flotaLeida ? flotaLeida.slice(1).map(s => Number(s.replace(/[.\s]/gu, ''))) : [];
  const flota = Number.isSafeInteger(free) && Number.isSafeInteger(total) && free <= total ? { free, total } : null;
  const arbolCola = screen.split(/^\s*\d+ content list constructionList\s*$/mu)[1]?.split(/^\t{0,3}\d+\s/mu, 1)[0] ?? '';
  const niveles = [...arbolCola.matchAll(/\btext (?:.+? \(Nivel\s+(\d+)\)|\d+\. Nivel\s+(\d+))\s*$/gimu)]
    .map(match => Number(match[1] ?? match[2]));
  return { inventario, flota, niveles };
}

function compararParidad(dom, ax, inventario, observedAt) {
  if (!dom || !ax || !inventario) return null;
  const stocksComparables = materiales.filter(key => Object.hasOwn(dom.stocks, key) && Object.hasOwn(ax.inventario.stocks, key));
  const niveles = dom.cola?.map(entrada => entrada.level);
  return {
    desfase_segundos: Math.abs(Date.parse(observedAt) - Date.parse(ax.inventario.observed_at)) / 1000,
    stocks_comprobados: stocksComparables.length,
    stocks_distintos: stocksComparables.filter(key => dom.stocks[key] !== ax.inventario.stocks[key]),
    flota: dom.flota && ax.flota ? isDeepStrictEqual(dom.flota, ax.flota) : null,
    niveles_cola: niveles?.length && ax.niveles.length ? isDeepStrictEqual(niveles, ax.niveles) : null,
    inventario: inventario.complete && ax.inventario.complete
      ? Object.entries(inventario.buildings).length === Object.entries(ax.inventario.buildings).length
        && Object.entries(inventario.buildings).every(([key, level]) => ax.inventario.buildings[key] === level
          && ax.inventario.positions[key] === inventario.positions[key])
      : null,
  };
}

function prepararCorte({ ficha, ciudad, inventario, flota, cola, anterior, fuente }) {
  const { observation_batch: lote, observed_at: observado_en, stocks: recursos } = inventario;
  const ambito = { account_id: ficha.account_id, mundo: ficha.mundo, servidor: ficha.servidor, ciudad_id: String(ciudad.id) };
  const base = anterior?.fuente === fuente
    && isDeepStrictEqual(anterior.ambito, ambito) && Number.isFinite(Date.parse(anterior.observado_en)) ? anterior : null;
  if (base) {
    const diferencia = Date.parse(observado_en) - Date.parse(base.observado_en);
    if (diferencia < 0) return { rechazado: 'lectura_anterior' };
    if (diferencia === 0) {
      const repetida = isDeepStrictEqual(recursos, base.recursos)
        && isDeepStrictEqual(flota, base.flota) && isDeepStrictEqual(cola, base.cola)
        && isDeepStrictEqual(lote.data, base.inventario?.data);
      return { rechazado: repetida ? 'lectura_repetida' : 'requiere_conciliacion' };
    }
  }
  const cambios = {};
  const recursosCambiados = Object.fromEntries(Object.entries(recursos)
    .filter(([clave, valor]) => base?.recursos?.[clave] !== valor));
  if (Object.keys(recursosCambiados).length) cambios.recursos = recursosCambiados;
  if (flota && !isDeepStrictEqual(flota, base?.flota)) cambios.flota = flota;
  if (cola && !isDeepStrictEqual(cola, base?.cola)) cambios.cola = cola;
  const verificados = { observado_en, recursos: Object.keys(recursos), flota: flota !== null, cola: cola !== null };
  const faltantes = materiales.filter(key => !Object.hasOwn(recursos, key)).map(key => 'recursos.' + key);
  if (!flota) faltantes.push('flota');
  if (!cola) faltantes.push('cola');
  const corte = {
    ambito, id: lote.id, base_id: base?.id ?? null, observado_en, fuente,
    recursos, flota, cola, inventario: lote, inventario_completo: inventario.complete,
  };
  return { corte, cambios, verificados, faltantes };
}

export async function leerCiudadCompacta(tab, {
  ficha, ciudad, anterior, modo = 'sombra', capturarAX,
  knownBuildings = {}, knownPositions = {}, requerirInventario = false,
}) {
  if (!['sombra', 'compacta', 'ax'].includes(modo)) throw TypeError('Modo de lectura desconocido.');
  if (!ficha?.account_id || !ficha.cuenta || !ficha.mundo || !/^s\d+-[a-z]{2,3}$/u.test(ficha.servidor)
    || !/^\d+$/u.test(String(ciudad?.id)) || !ciudad.name || !Number.isInteger(ciudad.x) || !Number.isInteger(ciudad.y)) {
    throw TypeError('Faltan datos verificados de la cuenta o la ciudad.');
  }
  const origen = 'https://' + ficha.servidor + '.ikariam.gameforge.com';
  const lugar = '[' + ciudad.x + ':' + ciudad.y + '] ' + ciudad.name;
  const opciones = {
    accountId: ficha.account_id, alias: ficha.cuenta, world: ficha.mundo, server: ficha.servidor,
    city: ciudad, knownBuildings, knownPositions,
  };
  const comienzo = Date.now();
  let llamadas = 0;
  let bytesAX = null;
  const medir = () => ({ modo, llamadas, duracion_ms: Date.now() - comienzo });
  const obtenerDOM = async () => {
    llamadas++;
    try {
      return await tab.playwright.evaluate(capturarVistaCiudad, { origen, cuenta: ficha.cuenta, ciudadId: String(ciudad.id), lugar });
    } catch {
      return { error: 'lector_dom_no_disponible' };
    }
  };
  const obtenerAX = async () => {
    if (!capturarAX && typeof tab.getAXState !== 'function') return null;
    llamadas++;
    try {
      const screen = await (capturarAX ? capturarAX(tab) : tab.getAXState({ emit: false, disableDiffing: true }));
      bytesAX = bytes(screen);
      const urlAX = screen.match(/^\s*\d+ AXWebArea [^\n]+?, URL: (\S+)/mu)?.[1];
      let cityUrl = urlAX ? (urlAX.startsWith('http') ? urlAX : 'https://' + urlAX) : undefined;
      if (!cityUrl && typeof tab.url === 'function') {
        llamadas++;
        cityUrl = await tab.url();
      }
      return desdeAX(screen, { ...opciones, cityUrl });
    } catch {
      return null;
    }
  };
  const [dom, parAX] = modo === 'sombra'
    ? await Promise.all([obtenerDOM(), obtenerAX()])
    : [modo === 'ax' ? null : await obtenerDOM(), null];
  const observado = dom?.fechaVisible ? relojISO(dom.fechaVisible) : null;
  const candidato = observado && dom.ciudadId === String(ciudad.id) ? dom : null;
  let inventarioDOM;
  try {
    if (candidato) {
      inventarioDOM = normalizarInventarioDOM({
        ...opciones, labels: candidato.labels, stocks: candidato.stocks, observedAt: observado,
      });
    }
  } catch {
    // A duplicated or ambiguous position can be read with the existing AX reader.
  }
  const incompleto = !inventarioDOM || materiales.some(key => !Object.hasOwn(candidato.stocks, key))
    || !candidato.flota || candidato.cola === null || (requerirInventario && !inventarioDOM.complete);
  const ax = modo === 'sombra' ? parAX : (modo === 'ax' || incompleto ? await obtenerAX() : null);
  const usarDOM = inventarioDOM && (modo === 'sombra' || !ax);
  const fuentes = usarDOM
    ? { inventario: inventarioDOM, flota: candidato.flota, cola: candidato.cola, fuente: 'dom' }
    : (ax ? { inventario: ax.inventario, flota: ax.flota, cola: null, fuente: 'ax' } : null);
  const diagnostico = {
    ...medir(), bytes_dom: dom ? bytes(dom) : null, bytes_ax: bytesAX,
    respaldo: modo === 'compacta' && Boolean(ax),
    paridad: compararParidad(candidato, ax, inventarioDOM, observado),
    motivo: !candidato ? (dom?.error ?? (modo === 'ax' ? null : 'reloj_o_ciudad_no_verificados')) : null,
  };
  const resultado = fuentes ? prepararCorte({ ficha, ciudad, anterior, ...fuentes }) : null;
  if (!resultado || resultado.rechazado) {
    return {
      estado: resultado?.rechazado ?? 'lector_no_disponible', estado_ciudad: 'desconocida',
      estado_flota: 'desconocida', corte: null, diagnostico,
    };
  }
  const parcial = resultado.faltantes.length > 0;
  return {
    ...resultado,
    estado: modo === 'sombra' ? 'sombra' : (diagnostico.respaldo ? 'respaldo' : (parcial ? 'parcial' : 'valida')),
    estado_ciudad: Object.keys(resultado.corte.recursos).length === materiales.length ? 'verificada' : 'parcial',
    estado_inventario: resultado.corte.inventario_completo ? 'completo' : 'parcial',
    estado_flota: resultado.corte.flota ? 'verificada' : 'desconocida',
    inventario_vigente: modo === 'sombra' ? ax?.inventario.observation_batch ?? null : resultado.corte.inventario,
    diagnostico,
  };
}

export function resumenLecturaCiudad(resultado) {
  if (!resultado) return null;
  const { estado, estado_inventario, corte, cambios, verificados, faltantes, diagnostico } = resultado;
  const resumen = {
    estado, estado_inventario, id: corte?.id, base_id: corte?.base_id,
    ambito: corte?.ambito, cambios, verificados, faltantes,
  };
  return { ...resumen, diagnostico: { ...diagnostico, bytes_resumen: bytes(resumen) } };
}
