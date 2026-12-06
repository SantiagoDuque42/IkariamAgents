/**
 * GENERAL · Inventario por ciudad desde el resumen del consejero militar.
 * La cuenta, las ciudades propias y el panel se identifican en la vista activa.
 */

const MODOS = { tropas: 'land', barcos: 'naval' };
const CIUDADES_PROPIAS = '#dropDown_js_citySelectContainer li.ownCity[selectvalue]';
const TIEMPO_ESPERA = 12_000;
const texto = valor => String(valor ?? '').replace(/\s+/g, ' ').trim();
const clave = valor => texto(valor).normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .toLowerCase().replace(/[-–—]+/g, ' ');
const coordenadas = valor => texto(valor).match(/\b(\d{1,3})\s*:\s*(\d{1,3})\b/)?.slice(1).join(':') ?? null;
const nombreCiudad = valor => texto(texto(valor).replace(/\[\s*\d{1,3}\s*:\s*\d{1,3}\s*\]/g, ' '));

function cantidadMilitar(valor, guionEsCero) {
  const visible = texto(valor);
  if (guionEsCero && /^[-–—]$/.test(visible)) return 0;
  if (!/^(?:\d+|\d{1,3}(?:[. ]\d{3})+)$/.test(visible)) return null;
  const cantidad = Number(visible.replace(/[. ]/g, ''));
  return Number.isSafeInteger(cantidad) ? cantidad : null;
}

function catalogoPropio(catalogo) {
  const porId = new Map(catalogo.filter(unidad => unidad.faction !== 'barbarian').map(unidad => [unidad.id, unidad]));
  const porNombre = new Map();
  for (const unidad of porId.values()) {
    for (const etiqueta of [unidad.name, ...(Array.isArray(unidad.aliases) ? unidad.aliases : [])]) {
      const nombre = clave(etiqueta);
      if (!nombre) continue;
      if (!porNombre.has(nombre)) porNombre.set(nombre, unidad.id);
      else if (porNombre.get(nombre) !== unidad.id) porNombre.set(nombre, null);
    }
  }
  return { porId, porNombre };
}

function leerUnidades(fila, tipos, guionEsCero) {
  const unidades = new Map();
  const conflictivas = new Set();
  const incidencias = [];
  for (const celda of fila.unidades ?? []) {
    const etiquetas = [celda.nombre, ...(celda.etiquetas ?? [])];
    const idsLeidos = etiquetas.map(etiqueta => tipos.porNombre.get(clave(etiqueta))).filter(Boolean);
    if (tipos.porId.has(celda.id)) idsLeidos.push(celda.id);
    const ids = new Set(idsLeidos);
    const id = ids.size === 1 ? idsLeidos[0] : null;
    const n = cantidadMilitar(celda.cantidad, guionEsCero);
    if (!id || n == null) {
      incidencias.push({ unidad: id ?? etiquetas.find(Boolean) ?? celda.id ?? null,
        motivo: id ? 'cantidad no acreditada' : 'unidad no identificada' });
      continue;
    }
    if (unidades.has(id) && unidades.get(id) !== n) conflictivas.add(id);
    unidades.set(id, n);
  }
  for (const id of conflictivas) {
    unidades.delete(id);
    incidencias.push({ unidad: id, motivo: 'cantidades discrepantes' });
  }
  const observado = unidades.size > 0 || fila.vaciaVerificada === true;
  const completa = observado && incidencias.length === 0 && fila.parcial !== true;
  return { observado, completa, unidades: Object.fromEntries([...unidades].sort()), incidencias };
}

function identificarCiudad(fila, propias) {
  if (fila.ciudadId != null) return propias.find(ciudad => ciudad.id === String(fila.ciudadId));
  const puntos = coordenadas(fila.coordenadas ?? fila.ciudad);
  const candidatas = propias.filter(ciudad => clave(ciudad.nombre) === clave(nombreCiudad(fila.ciudad))
    && (!puntos || puntos === ciudad.coordenadas));
  return candidatas.length === 1 ? candidatas[0] : undefined;
}

function filaDeTotales(nombre) {
  return /^(?:total(?:es)?|total del imperio|produccion|reclutamiento)\s*:?$/.test(clave(nombre));
}

function guardarFila(registros, conflictos, id, entrada, incidencias) {
  if (conflictos.has(id)) return;
  const anterior = registros.get(id);
  if (anterior && JSON.stringify(anterior) !== JSON.stringify(entrada)) {
    conflictos.add(id);
    registros.delete(id);
    incidencias.push({ lugar: id, motivo: 'filas incompatibles en la misma lectura' });
  } else {
    registros.set(id, entrada);
  }
}

export function interpretarSeccionMilitar(seccion, propias, catalogo, modo) {
  const tipos = catalogoPropio(catalogo);
  const guarniciones = new Map();
  const despliegues = new Map();
  const ciudadesEnConflicto = new Set();
  const desplieguesEnConflicto = new Set();
  const incidencias = [];
  const guionEsCero = seccion?.guionEsCero === true;

  for (const fila of seccion?.filas ?? []) {
    if ((fila.clase && fila.clase !== 'guarnicion') || (!fila.ciudadId && filaDeTotales(fila.ciudad))) continue;
    const ciudad = identificarCiudad(fila, propias);
    if (!ciudad) {
      incidencias.push({ lugar: texto(fila.ciudad) || fila.ciudadId || null, motivo: 'ciudad propia no identificada' });
      continue;
    }
    const { observado, completa, unidades, incidencias: avisos } = leerUnidades(fila, tipos, guionEsCero);
    incidencias.push(...avisos.map(aviso => ({ ciudadId: ciudad.id, ...aviso })));
    if (observado) guardarFila(guarniciones, ciudadesEnConflicto, ciudad.id,
      { ...ciudad, completa, unidades }, incidencias);
  }

  for (const fila of seccion?.despliegues ?? []) {
    const referencia = texto(fila.referencia);
    const lugar = texto(fila.lugar);
    const { observado, completa, unidades, incidencias: avisos } = leerUnidades(fila, tipos, guionEsCero);
    if (!['en_transito', 'estacionadas_fuera'].includes(fila.estado) || !referencia || !lugar || !observado) {
      incidencias.push({ lugar: lugar || null, motivo: 'despliegue sin ubicación o referencia acreditada' });
      continue;
    }
    incidencias.push(...avisos.map(aviso => ({ referencia, ...aviso })));
    guardarFila(despliegues, desplieguesEnConflicto, referencia,
      { referencia, estado: fila.estado, lugar, completa, unidades }, incidencias);
  }

  const ciudades = propias.flatMap(ciudad => guarniciones.has(ciudad.id) ? [guarniciones.get(ciudad.id)] : []);
  const ciudadesPendientes = propias.filter(ciudad => !guarniciones.get(ciudad.id)?.completa).map(ciudad => ciudad.id);
  const totalesEnCiudades = {};
  for (const ciudad of ciudades) for (const [id, n] of Object.entries(ciudad.unidades)) {
    totalesEnCiudades[id] = (totalesEnCiudades[id] ?? 0) + n;
  }
  return { modo, ciudades, ciudadesPendientes, totalesEnCiudades, despliegues: [...despliegues.values()], incidencias,
    cobertura: !seccion ? 'no_visible' : ciudadesPendientes.length || incidencias.length ? 'parcial' : 'completa',
    referencia: seccion?.referencia ?? null };
}

function normalizarCiudades(propias) {
  const ciudades = propias.map(({ id, nombre, coordenadas: puntos }) => ({
    id: texto(id), nombre: nombreCiudad(nombre), coordenadas: coordenadas(puntos ?? nombre),
  }));
  if (!ciudades.length || ciudades.some(ciudad => !/^\d+$/.test(ciudad.id) || !ciudad.nombre)
      || new Set(ciudades.map(ciudad => ciudad.id)).size !== ciudades.length) {
    throw new Error('Hace falta la lista inequívoca de ciudades propias del desplegable');
  }
  return ciudades;
}

async function verificarCuenta(vista, cuenta) {
  const datos = await vista.leerCuenta();
  if (datos.servidor !== cuenta.servidor || texto(datos.jugador) !== cuenta.jugador) {
    throw new Error('La vista militar pertenece a otra cuenta o mundo');
  }
  return normalizarCiudades(datos.ciudades);
}

export async function leerInventarioMilitar(vista, { cuenta, catalogo, registrar } = {}) {
  const servidor = new URL(cuenta?.servidor).origin;
  const jugador = texto(cuenta?.jugador);
  const account_id = texto(cuenta?.account_id);
  if (!/^https:\/\/s\d+-[a-z0-9]+\.ikariam\.gameforge\.com$/.test(servidor) || !jugador || !account_id) {
    throw new Error('Indica la cuenta, el jugador y el mundo que se van a inventariar');
  }
  const unidades = catalogo?.units ?? catalogo;
  for (const tipo of Object.values(MODOS)) {
    if (!Array.isArray(unidades?.[tipo]) || !unidades[tipo].length) throw new Error('Falta el catálogo ' + tipo);
  }
  const identidad = { account_id, servidor, jugador };
  const propios = await verificarCuenta(vista, identidad);
  await vista.abrirInventario();
  const inventario = { ...identidad, fuente: 'Consejero militar · +', secciones: {} };
  for (const [modo, tipo] of Object.entries(MODOS)) {
    let seccion;
    let bloqueo;
    try {
      seccion = await vista.leerSeccion(modo);
    } catch (error) {
      bloqueo = texto(error?.message) || 'lectura interrumpida';
    }
    const actual = await verificarCuenta(vista, identidad);
    if (actual.map(ciudad => ciudad.id).sort().join(',') !== propios.map(ciudad => ciudad.id).sort().join(',')) {
      throw new Error('Cambió el conjunto de ciudades propias durante la lectura');
    }
    const lectura = interpretarSeccionMilitar(seccion, propios, unidades[tipo], modo);
    if (bloqueo) lectura.incidencias.push({ motivo: 'sección pendiente de lectura', detalle: bloqueo.slice(0, 240) });
    inventario.secciones[modo] = { ...lectura, observed_at: new Date().toISOString() };
  }
  if (registrar) await registrar(inventario);
  return inventario;
}

function cambiosDeUnidades(actuales, anteriores) {
  return Object.fromEntries(Object.entries(actuales).filter(([id, cantidad]) => cantidad !== anteriores?.[id]));
}

function resumirSeccion(actual, anterior) {
  const { observed_at, cobertura, ciudadesPendientes, referencia } = actual;
  const base_observed_at = anterior?.observed_at ?? null;
  const resumen = { observed_at, base_observed_at, cobertura, referencia, ciudadesPendientes };
  if (anterior && Date.parse(observed_at) <= Date.parse(base_observed_at)) {
    return { ...resumen, estado: 'revisar_fecha_del_corte' };
  }
  const ciudadesPrevias = new Map((anterior?.ciudades ?? []).map(ciudad => [ciudad.id, ciudad]));
  const desplieguesPrevios = new Map((anterior?.despliegues ?? []).map(fila => [fila.referencia, fila]));
  const desplieguesLeidos = new Set(actual.despliegues.map(fila => fila.referencia));
  const ciudades = actual.ciudades.flatMap(ciudad => {
    const previa = ciudadesPrevias.get(ciudad.id);
    const unidades = cambiosDeUnidades(ciudad.unidades, previa?.unidades);
    if (previa?.completa === ciudad.completa && !Object.keys(unidades).length) return [];
    return [{ id: ciudad.id, completa: ciudad.completa, unidades }];
  });
  const despliegues = actual.despliegues.flatMap(fila => {
    const previa = desplieguesPrevios.get(fila.referencia);
    const unidades = cambiosDeUnidades(fila.unidades, previa?.unidades);
    if (previa?.estado === fila.estado && previa.lugar === fila.lugar && previa.completa === fila.completa
        && !Object.keys(unidades).length) return [];
    return [{ ...fila, unidades }];
  });
  return {
    ...resumen,
    ciudades_leidas: actual.ciudades.map(ciudad => ciudad.id),
    ciudades,
    despliegues,
    despliegues_por_conciliar: [...desplieguesPrevios.keys()].filter(id => !desplieguesLeidos.has(id)),
    incidencias: actual.incidencias.length,
  };
}

export function resumirInventarioMilitar(inventario, anterior) {
  const { account_id, servidor, jugador, fuente, secciones } = inventario;
  const base = anterior && anterior.account_id === account_id && anterior.servidor === servidor
    && anterior.jugador === jugador ? anterior.secciones : null;
  return {
    account_id, servidor, jugador, fuente,
    secciones: Object.fromEntries(Object.entries(secciones).map(([modo, actual]) => {
      const previa = base?.[modo];
      return [modo, resumirSeccion(actual, Number.isFinite(Date.parse(previa?.observed_at)) ? previa : null)];
    })),
  };
}

function celdasDeUnidades(nombres, cantidades, omitir = () => false) {
  return nombres.flatMap((nombre, i) => omitir(i) || filaDeTotales(nombre.texto) ? [] : [{
    id: nombre.unidadId, nombre: nombre.texto, etiquetas: nombre.etiquetas, cantidad: cantidades[i]?.texto,
  }]);
}

function leerCuadricula(filas, { orientacion, encabezado = 0 }) {
  const titulos = filas[encabezado];
  if (!titulos?.length || !['ciudades_en_filas', 'ciudades_en_columnas'].includes(orientacion)) {
    throw new Error('Indica el encabezado y la disposición de la tabla militar observada');
  }
  const datos = filas.slice(encabezado + 1)
    .filter(fila => fila.length > 1 && (fila[0].ciudadId || !filaDeTotales(fila[0].texto)));
  if ([titulos, ...datos].some(fila => fila.length !== titulos.length || fila.some(celda => celda.combinada))) {
    throw new Error('La cuadrícula militar requiere leer explícitamente sus celdas combinadas');
  }
  if (orientacion === 'ciudades_en_filas') {
    return datos.map(fila => ({
      ciudadId: fila[0].ciudadId, ciudad: fila[0].texto, unidades: celdasDeUnidades(titulos, fila, i => i === 0),
    }));
  }
  return titulos.flatMap((ciudad, i) => i === 0 || (!ciudad.ciudadId && filaDeTotales(ciudad.texto)) ? [] : [{
    ciudadId: ciudad.ciudadId, ciudad: ciudad.texto,
    unidades: celdasDeUnidades(datos.map(fila => fila[0]), datos.map(fila => fila[i])),
  }]);
}

/**
 * Los localizadores del signo +, la vista y cada sección proceden de la
 * interfaz visible. Para tablas, el adaptador lee el DOM sin modificarlo.
 */
export function crearVistaInventarioMilitar(tab, controles) {
  const pagina = tab.playwright;
  const visibleUnico = async localizador => {
    await localizador.waitFor({ state: 'visible', timeout: TIEMPO_ESPERA });
    if (await localizador.count() !== 1) throw new Error('El control o panel militar no es inequívoco');
    return localizador;
  };
  return {
    leerCuenta() {
      return pagina.evaluate(selector => ({
        servidor: location.origin,
        jugador: document.querySelector('#avatarPictureSmall')?.parentElement?.querySelector('a[title]')?.title,
        ciudades: [...document.querySelectorAll(selector)].map(nodo => {
          const enlace = nodo.querySelector('a');
          return { id: nodo.getAttribute('selectvalue'), nombre: enlace?.title || enlace?.innerText };
        }),
      }), CIUDADES_PROPIAS);
    },
    async abrirInventario() {
      const mas = await visibleUnico(await controles.masConsejeroMilitar(tab));
      await mas.click();
      await visibleUnico(await controles.panelDeInventario(tab));
    },
    async leerSeccion(modo) {
      const seccion = await controles.seccion(tab, modo);
      if (!seccion?.tabla) return seccion;
      const tabla = await visibleUnico(seccion.tabla);
      const cuadricula = await tabla.evaluate((elemento, encabezado) => [...elemento.rows].filter(fila => fila.getClientRects().length)
        .map((fila, i) => [...fila.cells].filter(celda => celda.getClientRects().length).map((celda, j) => {
          const datos = { texto: celda.innerText.trim(), combinada: celda.colSpan !== 1 || celda.rowSpan !== 1 };
          if (i !== encabezado && j !== 0) return datos;
          const enlaces = [...celda.querySelectorAll('a[href*="cityId="]')];
          const ids = new Set(enlaces.map(enlace => new URL(enlace.href).searchParams.get('cityId')).filter(Boolean));
          const etiquetas = [...celda.querySelectorAll('[title], img[alt], [aria-label]')]
            .flatMap(nodo => ['title', 'alt', 'aria-label'].map(atributo => nodo.getAttribute(atributo))).filter(Boolean);
          return { ...datos, etiquetas: [...etiquetas, celda.title].filter(Boolean),
            ciudadId: celda.getAttribute('data-city-id') ?? (ids.size === 1 ? [...ids][0] : null),
            unidadId: celda.getAttribute('data-unit-id') };
        })), seccion.encabezado ?? 0);
      const { tabla: _, ...contexto } = seccion;
      return { ...contexto, filas: leerCuadricula(cuadricula, contexto) };
    },
  };
}
