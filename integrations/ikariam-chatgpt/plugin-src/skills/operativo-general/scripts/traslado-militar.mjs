/**
 * GENERAL prepara despliegues entre ciudades propias. EXECUTOR usa la orden
 * aprobada y el diario de despachos para confirmar y conciliar la salida.
 */

const ACCIONES = {
  tropas: ['Enviar tropas', 'Apostar tropas'],
  barcos: ['Enviar barcos', 'Apostar flotas'],
};
const PESTANAS_EN_USO = new WeakSet();
const ESPERA_MS = 12_000;
const SELECTOR_CIUDAD = '#js_citySelectContainer a';
const CIUDADES_PROPIAS = '#dropDown_js_citySelectContainer li.ownCity[selectvalue]';

const texto = valor => String(valor ?? '').replace(/\s+/g, ' ').trim();
const entero = valor => Number.isSafeInteger(valor) && valor >= 0;

function identificadorCiudad(valor) {
  const id = texto(valor);
  if (!/^\d+$/.test(id)) throw new Error('Indica el ID de la ciudad propia');
  return id;
}

function normalizarOrden(orden) {
  const servidor = new URL(orden.servidor);
  const jugador = texto(orden.jugador);
  const id = texto(orden.id);
  const origenId = identificadorCiudad(orden.origenId);
  const destinoId = identificadorCiudad(orden.destinoId);
  const entradas = Object.entries(orden.unidades ?? {});
  if (!/^https:\/\/s\d+-[a-z0-9]+\.ikariam\.gameforge\.com$/.test(servidor.origin) || !jugador || !id) {
    throw new Error('Indica el servidor, jugador y orden autorizable');
  }
  if (origenId === destinoId || !Object.hasOwn(ACCIONES, orden.tipo)) {
    throw new Error('Indica ciudades distintas y elige tropas o barcos');
  }
  if (entradas.some(([tipo, cantidad]) => !/^[a-z0-9][a-z0-9_-]*$/.test(tipo) || !entero(cantidad))) {
    throw new Error('Usa IDs de unidad y cantidades enteras del catálogo');
  }
  const unidades = Object.fromEntries(entradas.filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)));
  if (!Object.keys(unidades).length) throw new Error('Indica las unidades que se van a desplegar');
  return { id, servidor: servidor.origin, jugador, origenId, destinoId, tipo: orden.tipo, unidades };
}

async function conPestana(vista, operar) {
  const pestaña = vista.tab ?? vista;
  if (PESTANAS_EN_USO.has(pestaña)) throw new Error('La pestaña ya tiene un traslado militar en preparación');
  PESTANAS_EN_USO.add(pestaña);
  try {
    return await operar();
  } finally {
    PESTANAS_EN_USO.delete(pestaña);
  }
}

async function comprobarContexto(vista, orden, ciudadId, islaId) {
  const actual = await vista.leerContexto();
  const propias = Array.isArray(actual.propias) ? actual.propias.map(String) : [];
  if (actual.servidor !== orden.servidor || texto(actual.jugador) !== orden.jugador
      || !propias.includes(orden.origenId) || !propias.includes(orden.destinoId)
      || ciudadId && String(actual.ciudadId) !== ciudadId) {
    throw new Error('La cuenta o la ciudad activa no coincide con la orden');
  }
  if (islaId && String(actual.islaId) !== islaId) throw new Error('El mapa ya no muestra la isla de destino');
  return actual;
}

async function comprobarFormulario(vista, orden) {
  await comprobarContexto(vista, orden, orden.origenId);
  const formulario = await vista.leerFormulario();
  if (!formulario || formulario.tipo !== orden.tipo || String(formulario.origenId) !== orden.origenId
      || String(formulario.destinoId) !== orden.destinoId || !Array.isArray(formulario.campos)) {
    throw new Error('El formulario debe mostrar el origen, el destino y el tipo de la orden');
  }
  const campos = formulario.campos;
  if (campos.some(campo => !campo.id || !campo.control || !entero(campo.cantidad) || !entero(campo.disponible))
      || new Set(campos.map(campo => campo.id)).size !== campos.length
      || new Set(campos.map(campo => campo.control)).size !== campos.length) {
    throw new Error('Las casillas y sus existencias deben poder leerse de forma inequívoca');
  }
  return formulario;
}

function comprobarUnidades(formulario, orden, verificarCantidades, reservas) {
  const campos = new Map(formulario.campos.map(campo => [campo.id, campo]));
  const lote = Object.entries(orden.unidades).map(([id, cantidad]) => {
    const campo = campos.get(id);
    if (!campo || campo.disponible < cantidad) throw new Error('Disponibilidad insuficiente para ' + id);
    if (campo.disponible - cantidad < (reservas[id] ?? 0)) throw new Error('El lote rebasa la reserva de origen para ' + id);
    return { ...campo, cantidad };
  });
  if (verificarCantidades && formulario.campos.some(campo => campo.cantidad !== (orden.unidades[campo.id] ?? 0))) {
    throw new Error('Las cantidades del formulario cambiaron');
  }
  return lote;
}

function comprobarMercantes(formulario, orden, reservados) {
  if (!entero(reservados)) throw new Error('Indica los mercantes comprometidos del turno');
  const mercantes = formulario.mercantesNecesarios ?? (orden.tipo === 'barcos' ? 0 : null);
  if (!entero(mercantes)) throw new Error('Falta el número de mercantes que exige el despliegue');
  if (mercantes > 0 && (!entero(formulario.mercantesLibres) || formulario.mercantesLibres - reservados < mercantes)) {
    throw new Error('Faltan mercantes libres para el traslado');
  }
  return mercantes;
}

async function limpiarCantidadesPropias(vista, orden, tocados) {
  const formulario = await comprobarFormulario(vista, orden);
  const ciertos = new Map(tocados.map(campo => [campo.control, campo.cantidad]));
  for (const campo of formulario.campos) {
    if (ciertos.has(campo.control) && ciertos.get(campo.control) === campo.cantidad) {
      await vista.ponerCantidad(campo.control, 0);
    }
  }
}

function normalizarReserva(reservas = {}) {
  if (!reservas || typeof reservas !== 'object' || Array.isArray(reservas)
      || Object.values(reservas).some(cantidad => !entero(cantidad))) throw new Error('Reserva militar inválida');
  return { ...reservas };
}

export async function prepararTrasladoMilitar(vista, solicitud, { mercantesReservados = 0, unidadesReservadas } = {}) {
  return conPestana(vista, async () => {
    const orden = normalizarOrden(solicitud);
    const reservas = normalizarReserva(unidadesReservadas);
    await comprobarContexto(vista, orden);
    const existente = await vista.leerFormulario();
    if (existente?.campos?.some(campo => campo.cantidad !== 0)) throw new Error('Hay un borrador militar en la pestaña');

    await vista.seleccionarCiudad(orden.destinoId);
    await comprobarContexto(vista, orden, orden.destinoId);
    await vista.verIsla();
    const mapa = await comprobarContexto(vista, orden, orden.destinoId);
    const islaId = texto(mapa.islaId);
    if (!/^\d+$/.test(islaId)) throw new Error('Hace falta identificar la isla que se acaba de abrir');
    await vista.seleccionarCiudad(orden.origenId);
    await comprobarContexto(vista, orden, orden.origenId, islaId);
    await vista.abrirCiudadEnIsla(orden.destinoId);
    await comprobarContexto(vista, orden, orden.origenId, islaId);
    await vista.elegirEnvio(...ACCIONES[orden.tipo]);

    const inicial = await comprobarFormulario(vista, orden);
    if (inicial.campos.some(campo => campo.cantidad !== 0)) throw new Error('El formulario ya contiene unidades');
    const lote = comprobarUnidades(inicial, orden, false, reservas);
    const tocados = [];
    try {
      for (const elemento of lote) {
        tocados.push(elemento);
        await vista.ponerCantidad(elemento.control, elemento.cantidad);
      }
      const cargado = await comprobarFormulario(vista, orden);
      comprobarUnidades(cargado, orden, true, reservas);
      return { orden, estado: 'borrador', mercantes: comprobarMercantes(cargado, orden, mercantesReservados),
        viaje: texto(cargado.viaje) || null, ...(Object.keys(reservas).length ? { unidadesReservadas: reservas } : {}) };
    } catch (error) {
      try {
        if (tocados.length) await limpiarCantidadesPropias(vista, orden, tocados);
      } catch {
        throw new Error('Comprueba el borrador en la pestaña. ' + error.message, { cause: error });
      }
      throw error;
    }
  });
}

async function comprobarBorrador(vista, orden, maximoMercantes, reservados, reservas) {
  const actual = await comprobarFormulario(vista, orden);
  comprobarUnidades(actual, orden, true, reservas);
  const mercantes = comprobarMercantes(actual, orden, reservados);
  if (mercantes > maximoMercantes || actual.confirmacionDisponible !== true) {
    throw new Error('El formulario excede la reserva aprobada o impide enviar');
  }
  return { mercantes, viaje: texto(actual.viaje) || null };
}

export async function confirmarTrasladoMilitar(vista, borrador, { ordenAutorizada, diario, mercantesReservados = 0 } = {}) {
  return conPestana(vista, async () => {
    if (borrador?.estado !== 'borrador' || !ordenAutorizada || !entero(borrador?.mercantes)) {
      throw new Error('EXECUTOR debe aportar el borrador y la orden aprobada');
    }
    const orden = normalizarOrden(ordenAutorizada);
    if (JSON.stringify(orden) !== JSON.stringify(normalizarOrden(borrador.orden))) {
      throw new Error('La orden aprobada debe coincidir con ruta, tipo y unidades del borrador');
    }
    if (['leer', 'reservar', 'guardar'].some(metodo => typeof diario?.[metodo] !== 'function')) {
      throw new Error('EXECUTOR debe aportar el diario de despachos');
    }
    const anterior = await diario.leer(orden.id);
    if (anterior) return { ...anterior, reenvioBloqueado: true };

    const reservas = normalizarReserva(borrador.unidadesReservadas);
    const plan = await comprobarBorrador(vista, orden, borrador.mercantes, mercantesReservados, reservas);
    const intento = { ...plan, orden, estado: 'dispatch_pending' };
    if (await diario.reservar(orden.id, intento) !== true) {
      return { ...((await diario.leer(orden.id)) ?? intento), reenvioBloqueado: true };
    }

    let clicIntentado = false;
    let recibo;
    try {
      const confirmado = await comprobarBorrador(vista, orden, plan.mercantes, mercantesReservados, reservas);
      clicIntentado = true;
      await vista.confirmarEnvio();
      recibo = { ...intento, ...confirmado, estado: 'por_conciliar' };
    } catch (error) {
      recibo = { ...intento, estado: clicIntentado ? 'por_conciliar' : 'bloqueado', detalle: error.message };
    }
    await diario.guardar(orden.id, recibo);
    return recibo;
  });
}

/**
 * Conecta los controles comunes de la pestaña Work. Leer el mapa, el pin,
 * el panel y el formulario desde la vista observada de esa sesión.
 */
export function crearVistaTrasladoMilitar(tab, controles) {
  const pagina = tab.playwright;
  const unica = async localizador => {
    await localizador.waitFor({ state: 'visible', timeout: ESPERA_MS });
    if (await localizador.count() !== 1) throw new Error('El control debe ser visible e inequívoco');
    return localizador;
  };
  let panelCiudad;
  return {
    tab,
    async leerContexto() {
      const datos = await pagina.evaluate(({ selector, propias }) => {
        const enlace = document.querySelector(selector);
        const titulo = nodo => (nodo?.getAttribute('title') || nodo?.innerText || '').replace(/\s+/g, ' ').trim();
        const ciudades = [...document.querySelectorAll(propias)].map(nodo => ({
          id: nodo.getAttribute('selectvalue'), titulo: titulo(nodo.querySelector('a')),
        }));
        const activas = ciudades.filter(ciudad => ciudad.titulo === titulo(enlace));
        return {
          jugador: titulo(document.querySelector('#avatarPictureSmall')?.parentElement?.querySelector('a[title]')),
          ciudadId: activas.length === 1 ? activas[0].id : null,
          propias: ciudades.map(ciudad => ciudad.id),
        };
      }, { selector: SELECTOR_CIUDAD, propias: CIUDADES_PROPIAS });
      return { ...datos, servidor: new URL(await tab.url()).origin, islaId: await controles.leerIsla(tab) };
    },
    async seleccionarCiudad(id) {
      await (await unica(pagina.locator(SELECTOR_CIUDAD))).click();
      const fila = await unica(pagina.locator(CIUDADES_PROPIAS + '[selectvalue="' + identificadorCiudad(id) + '"] a'));
      const etiqueta = texto(await fila.innerText());
      if (!etiqueta) throw new Error('La ciudad seleccionada carece de etiqueta visible');
      await fila.click();
      const patron = etiqueta.replace(/[.*+?^\$\{\}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
      await pagina.locator(SELECTOR_CIUDAD).filter({ hasText: new RegExp('^\\s*' + patron + '\\s*$') })
        .waitFor({ state: 'visible', timeout: ESPERA_MS });
    },
    async verIsla() {
      await (await unica(pagina.locator('#js_islandLink a'))).click();
    },
    async abrirCiudadEnIsla(id) {
      const ciudad = await unica(await controles.ciudadEnMapa(tab, id));
      await ciudad.click();
      panelCiudad = await unica(await controles.panelDeCiudad(tab, id));
    },
    async elegirEnvio(nombre, alternativa) {
      const porEtiqueta = etiqueta => panelCiudad.getByRole('link', { name: etiqueta, exact: true })
        .or(panelCiudad.getByRole('button', { name: etiqueta, exact: true }))
        .or(panelCiudad.locator(`a[title=${JSON.stringify(etiqueta)}], button[title=${JSON.stringify(etiqueta)}]`));
      const original = porEtiqueta(nombre);
      const opciones = alternativa ? original.or(porEtiqueta(alternativa)) : original;
      await (await unica(opciones.filter({ visible: true }))).click();
    },
    leerFormulario: () => controles.leerFormulario(tab),
    async ponerCantidad(control, cantidad) {
      const campo = await unica(await controles.casilla(tab, control));
      await campo.press('ControlOrMeta+a');
      await campo.pressSequentially(String(cantidad));
      await campo.press('Tab');
    },
    async confirmarEnvio() {
      const boton = await unica(await controles.confirmacion(tab));
      if (!(await boton.isEnabled())) throw new Error('El envío dejó de estar disponible');
      await boton.click();
    },
  };
}
