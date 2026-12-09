import { crearVistaTrasladoMilitar } from './traslado-militar.mjs';

const MATERIALES = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];
const GASTOS = ['population', ...MATERIALES, 'gold_per_hour'];
const RECURSOS_RECLUTADORES = new Set(['wine', 'sulfur']);
const CUARTEL = { nombre: 'Cuartel', vista: 'barracks', leer: 'leerCuartel', abrir: 'abrirCuartel' };
const ASTILLERO = { nombre: 'Astillero de guerra', vista: 'shipyard', leer: 'leerAstillero', abrir: 'abrirAstillero' };
const PESTANAS_EN_USO = new WeakSet();
const ESPERA_MS = 12_000;
const PANEL = '#buildForm';
const FORMAR = '#button_recruit';
const CAMPO = /^js_barracksBuyTextfield\d+$/;
const texto = valor => String(valor ?? '').replace(/\s+/g, ' ').trim();
const entero = valor => Number.isSafeInteger(valor) && valor >= 0;
const dinero = valor => Number.isFinite(valor) && valor >= 0;
const edificioDe = orden => orden.modo === 'naval' ? ASTILLERO : CUARTEL;

export function ciudadesReclutadoras(ciudades) {
  return ciudades.filter(({ data }) => RECURSOS_RECLUTADORES.has(data?.island_resource) && entero(data?.buildings?.cuartel) && data.buildings.cuartel > 0);
}

export function ciudadesConAstillero(ciudades) {
  return ciudades.filter(({ data }) => entero(data?.buildings?.astillero_guerra) && data.buildings.astillero_guerra > 0);
}

function cantidades(unidades) {
  const entradas = Object.entries(unidades ?? {});
  if (entradas.some(([id, n]) => !/^[a-z0-9][a-z0-9_-]*$/.test(id) || !entero(n))) {
    throw new Error('Las cantidades deben ser enteras y usar IDs del catálogo militar');
  }
  return Object.fromEntries(entradas.filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)));
}

export function deficitReclutamiento(objetivo, { disponibles = {}, enFormacion = {}, enTraslado = {} } = {}) {
  const inventarios = [disponibles, enFormacion, enTraslado].map(cantidades);
  return cantidades(Object.fromEntries(Object.entries(cantidades(objetivo)).map(([id, n]) => [id,
    Math.max(0, n - inventarios.reduce((suma, inventario) => suma + (inventario[id] ?? 0), 0))])));
}

function normalizarOrden(orden) {
  const { id, cuentaId, jugador, origenId, destinoId = null, modo = 'terrestre' } = orden;
  const unidades = cantidades(orden.unidades);
  if (!/^[a-z0-9][a-z0-9._:-]{0,109}$/.test(id ?? '') || !cuentaId || !texto(jugador) || !/^\d+$/.test(origenId)
      || (destinoId != null && !/^\d+$/.test(destinoId)) || !Object.keys(unidades).length
      || (modo !== 'terrestre' && modo !== 'naval')
      || !/^https:\/\/s\d+-[a-z0-9]+\.ikariam\.gameforge\.com$/.test(orden.servidor ?? '')) {
    throw new Error('Indica la cuenta, el mundo, el origen y un lote militar válido');
  }
  return { id, cuentaId, servidor: orden.servidor, jugador: texto(jugador), origenId: String(origenId),
    destinoId: destinoId == null ? null : String(destinoId), unidades, ...(modo === 'naval' ? { modo } : {}) };
}

async function conPestana(vista, operar) {
  const tab = vista.tab ?? vista;
  if (PESTANAS_EN_USO.has(tab)) throw new Error('Hay un reclutamiento en preparación en esta pestaña');
  PESTANAS_EN_USO.add(tab);
  try { return await operar(); } finally { PESTANAS_EN_USO.delete(tab); }
}

async function verificarContexto(vista, orden, enOrigen) {
  const actual = await vista.leerContexto();
  const propias = (actual.propias ?? []).map(String);
  if (actual.servidor !== orden.servidor || texto(actual.jugador) !== orden.jugador || !propias.includes(orden.origenId)
      || (orden.destinoId && !propias.includes(orden.destinoId)) || (enOrigen && String(actual.ciudadId) !== orden.origenId)) {
    throw new Error('Cambió la cuenta o la ciudad del edificio militar');
  }
}

async function leerFormulario(vista, orden) {
  await verificarContexto(vista, orden, true);
  const edificio = edificioDe(orden);
  const form = await vista[edificio.leer]();
  if (!Array.isArray(form?.campos) || !form.campos.length || form.campos.some(c => !c.control || !entero(c.cantidad))
      || new Set(form.campos.map(c => c.control)).size !== form.campos.length) {
    throw new Error(`El formulario de ${edificio.nombre} no se puede leer con seguridad`);
  }
  return form;
}

function calcularCoste(lote) {
  return Object.fromEntries(GASTOS.map(clave => {
    const valida = clave === 'gold_per_hour' ? dinero : entero;
    const coste = lote.reduce((suma, campo) => suma + (valida(campo.coste?.[clave]) ? campo.cantidad * campo.coste[clave] : NaN), 0);
    if (!valida(coste)) throw new Error('Falta el coste de ' + clave + ' en el formulario');
    return [clave, coste];
  }));
}

function claveReserva(origenId, clave) {
  return clave === 'gold_per_hour' ? 'account:gold_per_hour' : `city:${origenId}:${clave}`;
}

function verificarPresupuesto(form, orden, coste, { oroPorHoraDisponible, compromisos = {} } = {}) {
  for (const clave of GASTOS) {
    if (!coste[clave]) continue;
    const disponible = clave === 'gold_per_hour' ? oroPorHoraDisponible : form.disponibles?.[clave];
    const comprometido = compromisos[claveReserva(orden.origenId, clave)] ?? 0;
    if (!dinero(disponible) || !dinero(comprometido) || coste[clave] > disponible - comprometido) {
      throw new Error('Saldo insuficiente o sin verificar para ' + clave);
    }
  }
}

async function verificarBorrador(vista, orden, presupuesto) {
  const form = await leerFormulario(vista, orden);
  const seleccion = form.campos.filter(c => c.cantidad > 0);
  if (seleccion.some(c => !c.id || !c.habilitado) || new Set(seleccion.map(c => c.id)).size !== seleccion.length
      || JSON.stringify(cantidades(Object.fromEntries(seleccion.map(c => [c.id, c.cantidad])))) !== JSON.stringify(orden.unidades)) {
    throw new Error('Las cantidades seleccionadas no coinciden con la orden');
  }
  const coste = form.coste;
  if (form.formarHabilitado !== true || !entero(form.duracionSegundos) || !form.duracionSegundos
      || !GASTOS.every(k => (k === 'gold_per_hour' ? dinero : entero)(coste?.[k]))) {
    throw new Error('El botón ¡Formar! o el resumen del lote aún no están disponibles');
  }
  verificarPresupuesto(form, orden, coste, presupuesto);
  return { coste, duracionSegundos: form.duracionSegundos, disponibles: form.disponibles };
}

export async function prepararReclutamiento(vista, solicitud, { ciudades, presupuesto } = {}) {
  return conPestana(vista, async () => {
    const orden = normalizarOrden(solicitud);
    const edificio = edificioDe(orden);
    const elegibles = (edificio === ASTILLERO ? ciudadesConAstillero : ciudadesReclutadoras)(ciudades ?? []);
    if (!elegibles.some(c => String(c.record_id) === orden.origenId)) {
      throw new Error(edificio === ASTILLERO ? 'La ciudad debe ser propia y tener un Astillero de guerra registrado'
        : 'La ciudad debe ser propia, de vino o azufre y tener un Cuartel registrado');
    }
    await verificarContexto(vista, orden, false);
    const anterior = await vista[edificio.leer]();
    if (anterior?.campos?.some(c => c.cantidad > 0)) {
      throw new Error(`Ya hay un borrador en ${edificio.nombre}`);
    }
    await vista.seleccionarCiudad(orden.origenId);
    await verificarContexto(vista, orden, true);
    await vista[edificio.abrir](orden.origenId);
    const form = await leerFormulario(vista, orden);
    if (form.campos.some(c => c.cantidad > 0)) throw new Error(`Ya hay un borrador en ${edificio.nombre}`);
    const lote = Object.entries(orden.unidades).map(([id, cantidad]) => {
      const candidatos = form.campos.filter(c => c.id === id && c.habilitado);
      if (candidatos.length !== 1) throw new Error(`${edificio.nombre} no permite identificar o formar ${id}`);
      return { ...candidatos[0], cantidad };
    });
    verificarPresupuesto(form, orden, calcularCoste(lote), presupuesto);
    const tocados = new Map();
    try {
      for (const { control, cantidad } of lote) {
        tocados.set(control, cantidad);
        await vista.ponerCantidad(control, cantidad);
      }
      const resumen = await verificarBorrador(vista, orden, presupuesto);
      const claims = Object.fromEntries(GASTOS.filter(k => resumen.coste[k] > 0)
        .map(k => [claveReserva(orden.origenId, k), resumen.coste[k]]));
      return { orden, estado: 'borrador', ...resumen, claims };
    } catch (error) {
      const actual = await leerFormulario(vista, orden);
      for (const c of actual.campos.filter(c => tocados.get(c.control) === c.cantidad)) {
        await vista.ponerCantidad(c.control, 0);
      }
      throw error;
    }
  });
}

export async function confirmarReclutamiento(vista, borrador, { ordenAutorizada, presupuesto, diario } = {}) {
  return conPestana(vista, async () => {
    const orden = normalizarOrden(ordenAutorizada ?? {});
    if (borrador?.estado !== 'borrador' || JSON.stringify(orden) !== JSON.stringify(borrador.orden)) {
      throw new Error('EXECUTOR debe aportar la orden aprobada que coincide con el borrador');
    }
    if (['leer', 'reservar', 'guardar'].some(metodo => typeof diario?.[metodo] !== 'function')) {
      throw new Error('EXECUTOR debe aportar el diario persistente de despachos');
    }
    const anterior = await diario.leer(orden.id);
    if (anterior) return { ...anterior, reenvioBloqueado: true };
    const inicial = await verificarBorrador(vista, orden, presupuesto);
    const mismoCoste = actual => GASTOS.every(k => actual.coste[k] === borrador.coste[k]);
    if (!mismoCoste(inicial)) throw new Error('El coste de reclutamiento ha cambiado');
    const intento = { ...borrador, ...inicial, estado: 'dispatch_pending', intentoEn: new Date().toISOString() };
    if (await diario.reservar(orden.id, intento) !== true) {
      return { ...((await diario.leer(orden.id)) ?? intento), reenvioBloqueado: true };
    }
    let recibo = { ...intento, estado: 'bloqueado' };
    try {
      const actual = await verificarBorrador(vista, orden, presupuesto);
      if (!mismoCoste(actual)) throw new Error('El coste ha cambiado tras reservar el lote');
      recibo = { ...intento, ...actual, estado: 'por_conciliar' };
      await vista.formar();
    } catch (error) { recibo.detalle = error.message; }
    await diario.guardar(orden.id, recibo);
    return recibo;
  });
}

function numero(valor, decimal = false) {
  let limpio = String(valor ?? '').replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(limpio)) limpio = limpio.replaceAll('.', '');
  if (!(decimal ? /^\d+([.,]\d+)?$/ : /^\d+$/).test(limpio)) return null;
  return Number(limpio.replace(',', '.'));
}

function segundos(valor) {
  const tiempo = texto(valor);
  if (!/^(\d+\s*[dhms]\s*)+$/i.test(tiempo)) return null;
  const factores = { d: 86400, h: 3600, m: 60, s: 1 };
  return [...tiempo.toLowerCase().matchAll(/(\d+)\s*([dhms])/g)].reduce((total, [, n, tipo]) => total + Number(n) * factores[tipo], 0);
}

function crearVistaEdificioMilitar(tab, catalogo, edificio) {
  const pagina = tab.playwright;
  const ciudades = crearVistaTrasladoMilitar(tab, { leerIsla: async () => null });
  const normalizar = nombre => texto(nombre).normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLocaleLowerCase('es');
  const idsPorNombre = new Map(catalogo.map(u => [normalizar(u.name), u.id]));

  async function unica(localizador) {
    await localizador.waitFor({ state: 'visible', timeout: ESPERA_MS });
    if (await localizador.count() !== 1) throw new Error(`El control de ${edificio.nombre} debe ser inequívoco`);
    return localizador;
  }

  return {
    tab, leerContexto: ciudades.leerContexto, seleccionarCiudad: ciudades.seleccionarCiudad,
    async [edificio.abrir](id) {
      if (!/^\d+$/.test(id)) throw new Error('El edificio militar requiere una ciudad propia identificada');
      const enlace = pagina.locator(`a[href*="view=${edificio.vista}"][href*="cityId=${id}&"]`).filter({ visible: true });
      if (!(await enlace.count())) {
        const ciudad = pagina.locator('#changeCityForm a[title="Mostrar ciudad"]')
          .or(pagina.getByRole('link', { name: 'Mostrar ciudad', exact: true }));
        await (await unica(ciudad)).click();
      }
      await (await unica(enlace)).click();
      await unica(pagina.getByRole('heading', { name: edificio.nombre, exact: true }));
      await unica(pagina.locator(PANEL));
    },
    async [edificio.leer]() {
      const raw = await pagina.evaluate(({ panel, boton, gastos, nombre }) => {
        const visible = nodo => nodo?.getClientRects().length && getComputedStyle(nodo).visibility !== 'hidden';
        const form = document.querySelector(panel);
        const submit = form?.querySelector(boton);
        if (!visible(form) || !visible(submit) || document.querySelector('#js_mainBoxHeaderTitle')?.innerText.trim() !== nombre) return null;
        const campo = clave => clave === 'population' ? 'citizens' : clave === 'gold_per_hour' ? 'upkeep' : clave;
        const costeUnitario = (unidad, clave) => unidad?.querySelector(`ul li.${campo(clave)}`)
          ?? (clave === 'crystal' ? unidad?.querySelector('ul li.glass') : null);
        const resumen = form.querySelector('#accumulatedResourcesCosts');
        return {
          disponibles: Object.fromEntries(gastos.filter(k => k !== 'gold_per_hour').map(k => [k, document.getElementById('js_GlobalMenu_' + campo(k))?.innerText])),
          campos: [...form.querySelectorAll('input[id^="js_barracksBuyTextfield"]')].filter(visible).map(input => {
            const unidad = input.closest('.unit');
            return { nombre: unidad?.querySelector('[id^="js_barracksUnitName"]')?.innerText, control: input.id,
              cantidad: input.value, habilitado: !input.disabled && !input.readOnly,
              coste: Object.fromEntries(gastos.map(k => [k, costeUnitario(unidad, k)?.innerText.split('\n').at(-1) ?? '0'])) };
          }),
          coste: Object.fromEntries(gastos.map(k => [k, resumen?.querySelector('li.' + campo(k))?.innerText ?? (k === 'marble' && resumen ? '0' : null)])),
          duracion: resumen?.querySelector('li.time')?.innerText.split('\n')[0],
          formarHabilitado: !submit.disabled && submit.getAttribute('aria-disabled') !== 'true',
        };
      }, { panel: PANEL, boton: FORMAR, gastos: GASTOS, nombre: edificio.nombre });
      if (!raw) return null;
      const leerCostes = valores => Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, numero(v, k === 'gold_per_hour')]));
      return { ...raw, coste: leerCostes(raw.coste), disponibles: leerCostes(raw.disponibles), duracionSegundos: segundos(raw.duracion),
        campos: raw.campos.map(c => ({ ...c, id: idsPorNombre.get(normalizar(c.nombre)), cantidad: numero(c.cantidad), coste: leerCostes(c.coste) })) };
    },
    async ponerCantidad(control, cantidad) {
      if (!CAMPO.test(control) || !entero(cantidad)) throw new Error('Campo o cantidad de reclutamiento inválidos');
      const campo = await unica(pagina.locator(`${PANEL} #${control}`));
      await campo.press('ControlOrMeta+a');
      await campo.pressSequentially(String(cantidad));
      await campo.press('Tab');
    },
    async formar() {
      const boton = await unica(pagina.locator(`${PANEL} ${FORMAR}`));
      if (!(await boton.isEnabled())) throw new Error('El botón ¡Formar! dejó de estar disponible');
      await boton.click();
    },
  };
}

export function crearVistaCuartel(tab, catalogoTerrestre) {
  return crearVistaEdificioMilitar(tab, catalogoTerrestre, CUARTEL);
}

export function crearVistaAstillero(tab, catalogoNaval) {
  return crearVistaEdificioMilitar(tab, catalogoNaval, ASTILLERO);
}
