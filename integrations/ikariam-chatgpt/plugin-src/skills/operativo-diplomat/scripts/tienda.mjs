import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export const REGISTRO_TIENDA = 'ops-diplomat-tienda-v1';
export const RECURSOS = {
  wood: 'Madera', wine: 'Vino', marble: 'Mármol', crystal: 'Cristal', sulfur: 'Azufre',
};
const MODOS = {
  buy: { label: 'Comprar bienes', column: 'Precio de compra', limit: 'Precio máximo', button: '¡Comprar bienes!' },
  sell: { label: 'Vender bienes', column: 'Precio de venta', limit: 'Precio mínimo', button: 'Vender bienes' },
};
const texto = value => String(value ?? '').replace(/\s+/gu, ' ').trim().normalize('NFC');
const idCiudad = id => typeof id === 'string' && /^\d+$/.test(id);
const positivo = n => Number.isSafeInteger(n) && n > 0;
const natural = n => Number.isSafeInteger(n) && n >= 0;
const fecha = value => Date.parse(value ?? '');
const actual = (value, now) => fecha(value) <= now && now - fecha(value) <= 5 * 60_000;

function enteroVisible(value) {
  const raw = texto(value);
  if (!/^\d+$|^\d{1,3}(?:[ .]\d{3})+$/.test(raw)) return null;
  const result = Number(raw.replace(/[ .]/g, ''));
  return natural(result) ? result : null;
}

function cantidadMinima(value) {
  const raw = texto(value);
  const abreviada = /^(\d+)(?:,(\d+))?\s*([kM])$/i.exec(raw);
  if (!abreviada) return enteroVisible(raw);
  const [, parte, decimales = '', escala] = abreviada;
  const factor = escala.toLowerCase() === 'm' ? 1_000_000 : 1_000;
  const margen = factor / 10 ** decimales.length / 2;
  const minimo = Math.max(0, Math.floor(Number(parte + '.' + decimales) * factor - margen));
  return natural(minimo) ? minimo : null;
}

function precioVisible(value) {
  const precio = /^([\d. ]+)\s+por pieza$/i.exec(texto(value));
  return precio ? enteroVisible(precio[1]) : null;
}

function mismoAlcance(a, b) {
  return Boolean(a?.account_id && a.account_id === b?.account_id && a.world
    && a.world === b.world && a.city_id === b.city_id && idCiudad(a.city_id));
}

function mismaOferta(a, b) {
  return mismoAlcance(a, b) && a.side === b.side && a.resource === b.resource
    && a.destination_city_id === b.destination_city_id && a.destination_city === b.destination_city
    && a.buyer_or_seller === b.buyer_or_seller && a.unit_gold === b.unit_gold;
}

export function planificarTienda({ orden, ofertas, presupuesto, ahora = Date.now() }) {
  const pendiente = reason => ({ status: 'pending', reason });
  if (!orden?.intent_id || !orden.account_id || !orden.world || !idCiudad(orden.city_id)
      || !MODOS[orden.side] || !RECURSOS[orden.resource]
      || !positivo(orden.unit_gold) || !positivo(orden.max_quantity) || !positivo(orden.max_merchants)
      || (orden.min_quantity != null && (!positivo(orden.min_quantity) || orden.min_quantity > orden.max_quantity))) {
    return pendiente('orden_incompleta');
  }
  if (!mismoAlcance(orden, presupuesto) || !actual(presupuesto.observed_at, ahora)
      || !natural(presupuesto.free_merchants) || !positivo(presupuesto.ordinary_capacity)) {
    return pendiente('presupuesto_sin_verificar');
  }
  if (!presupuesto.free_merchants) return pendiente('sin_mercantes');
  const barcos = Math.min(orden.max_merchants, presupuesto.free_merchants);
  let disponible;
  if (orden.side === 'sell') {
    if (!natural(presupuesto.stock) || !natural(presupuesto.reserve)) return pendiente('reserva_sin_verificar');
    disponible = presupuesto.stock - presupuesto.reserve;
  } else {
    if (!natural(presupuesto.gold_available) || !natural(presupuesto.free_storage)) {
      return pendiente('oro_o_almacen_sin_verificar');
    }
    disponible = Math.min(presupuesto.free_storage, Math.floor(presupuesto.gold_available / orden.unit_gold));
  }
  if (disponible <= 0) return pendiente('sin_margen_de_recursos');

  const elegibles = ofertas.filter(o => mismoAlcance(orden, o) && actual(o.observed_at, ahora)
    && o.side === orden.side && o.resource === orden.resource && o.unit_gold === orden.unit_gold
    && idCiudad(o.destination_city_id) && o.destination_city_id !== orden.city_id
    && texto(o.destination_city) && texto(o.buyer_or_seller) && o.source_ref
    && (!orden.destination_city_id || orden.destination_city_id === o.destination_city_id)
    && (!orden.buyer_or_seller || orden.buyer_or_seller === o.buyer_or_seller)
    && positivo(o.quantity_min) && natural(o.distance));
  const propuestas = elegibles.flatMap(oferta => {
    const quantity = Math.min(orden.max_quantity, oferta.quantity_min, disponible, barcos * presupuesto.ordinary_capacity);
    if (quantity < (orden.min_quantity ?? 1) || !positivo(quantity * orden.unit_gold)) return [];
    return [{
      ...oferta, intent_id: orden.intent_id, quantity,
      merchants: Math.ceil(quantity / presupuesto.ordinary_capacity), gross_gold: quantity * orden.unit_gold,
    }];
  });
  propuestas.sort((a, b) => b.quantity - a.quantity || a.distance - b.distance
    || a.destination_city_id.localeCompare(b.destination_city_id));
  return propuestas.length ? { status: 'ready', operation: propuestas[0] } : pendiente('sin_oferta_elegible');
}

export function crearAccionTienda(operacion) {
  const { account_id, world, intent_id, side, city_id, destination_city_id, buyer_or_seller,
    resource, unit_gold, quantity, merchants, gross_gold, source_ref } = operacion;
  const id = 'tienda:' + createHash('sha256').update(JSON.stringify([account_id, world, intent_id])).digest('hex');
  return {
    id, idempotency_key: id, domain: 'diplomacy', module_id: 'operativo-diplomat',
    action_type: side === 'sell' ? 'sell_market_goods' : 'buy_market_goods', city_id,
    instructions: `${MODOS[side].label} a ${buyer_or_seller} en la ciudad ${destination_city_id}: ${quantity} de ${RECURSOS[resource]} a ${unit_gold} de oro por unidad.`,
    costs_known: true, cost_source_ref: source_ref,
    claims: { 'account:merchant-ships': merchants,
      ...(side === 'sell' ? { [`city:${city_id}:${resource}`]: quantity } : { 'account:gold': gross_gold }) },
    depends_on: [],
    preconditions: ['Oferta abierta con contraparte, recurso y precio verificados',
      'Presupuesto de mercantes y recursos disponible en la ciudad de origen'],
    evidence_required: 'Movimiento mercante nuevo o comprobante nativo con contraparte y cargamento verificables',
    diplomacy: { kind: 'trade', target: { player_alias: buyer_or_seller, city_id: destination_city_id } },
    order_effect: { origin_id: city_id, target_id: destination_city_id,
      parameters: { intent_id, side, resource, quantity, unit_gold, buyer_or_seller } },
    approval_requirement: 'Alcance aprobado para esta operación en oro del juego',
  };
}

export async function conciliarTienda(vista, intento) {
  const operacion = intento.operation;
  const evidence = await vista.leerComprobante(operacion, intento.observed_at);
  const enTransito = evidence?.status === 'in_transit' && evidence?.quantity === operacion.quantity;
  const sinIntercambio = evidence?.status === 'unfilled' && evidence.quantity === 0;
  const liquidado = evidence?.status === 'confirmed' && positivo(evidence?.quantity)
    && evidence.quantity <= operacion.quantity && natural(evidence.gold)
    && (operacion.side === 'sell' ? evidence.gold >= evidence.quantity * operacion.unit_gold
      : evidence.gold <= evidence.quantity * operacion.unit_gold);
  if ((!enTransito && !liquidado && !sinIntercambio) || !mismoAlcance(operacion, evidence)
      || evidence.side !== operacion.side || evidence.resource !== operacion.resource
      || evidence.buyer_or_seller !== operacion.buyer_or_seller || evidence.destination_city_id !== operacion.destination_city_id
      || !evidence.reference || !evidence.source_ref || !(fecha(evidence.observed_at) >= fecha(intento.observed_at))
      || (intento.evidence && evidence.reference !== intento.evidence.reference)) return intento;
  return { ...intento, status: evidence.status, evidence };
}

export function crearRegistroTienda(recibo, { player_key, partner_city_key, expected_revision } = {}) {
  const { operation: o, evidence } = recibo;
  if (!player_key || !evidence || evidence.status !== recibo.status
      || (recibo.status !== 'in_transit' && recibo.status !== 'confirmed')) {
    throw new Error('Hace falta un comprobante conciliado y la ficha de la contraparte');
  }
  return { account_id: o.account_id, action: { type: 'receipt', channel: 'shop',
    direction: o.side === 'sell' ? 'outgoing' : 'incoming', cargo: { [o.resource]: evidence.quantity },
    occurred_at: evidence.occurred_at ?? evidence.observed_at, reference: evidence.reference, evidence: evidence.source_ref,
    state: recibo.status, own_city_id: o.city_id, player_key,
    ...(partner_city_key && { partner_city_key }), ...(Number.isInteger(expected_revision) && { expected_revision }),
    ...(recibo.status === 'confirmed' && { gold: evidence.gold }),
  } };
}

function verificarFormulario(form, operacion) {
  if (!form || form.button !== MODOS[operacion.side].button || form.limit !== MODOS[operacion.side].limit
      || form.destination_city !== operacion.destination_city || !form.counterparty_matches
      || form.unit_gold !== operacion.unit_gold || !(form.quantity_min >= operacion.quantity)
      || form.limit_gold !== operacion.unit_gold || form.quantity !== operacion.quantity
      || form.merchants !== operacion.merchants || form.capacity < operacion.quantity || !natural(form.capacity)
      || form.premium_transports !== 0 || form.premium_gold !== 0 || form.premium_items !== 0
      || form.other_quantity || form.gross_gold !== operacion.gross_gold || !form.enabled) {
    throw new Error('Cambió la cotización, el cargamento, el destino o el transporte de la vista previa');
  }
}

export async function confirmarTienda(vista, operacion, { autorizacion, diario, leerPresupuesto }) {
  const accion = crearAccionTienda(operacion);
  if (!mismoAlcance(autorizacion, operacion) || !autorizacion.reference
      || !isDeepStrictEqual(autorizacion.action, accion)) throw new Error('Falta la orden aprobada para esta operación');
  const id = accion.idempotency_key;
  const anterior = await diario.leer(id);
  if (anterior && anterior.status !== 'failed_no_effect') return anterior;

  await vista.verificarSesion(operacion);
  const vigente = await vista.reabrirOferta(operacion);
  const validacion = planificarTienda({ orden: {
    ...operacion, max_quantity: operacion.quantity, min_quantity: operacion.quantity,
    max_merchants: operacion.merchants,
  }, ofertas: [vigente].filter(Boolean), presupuesto: await leerPresupuesto(operacion) });
  if (!mismaOferta(operacion, vigente) || validacion.status !== 'ready'
      || validacion.operation.merchants !== operacion.merchants) throw new Error('La oferta o el presupuesto han cambiado');
  await vista.prepararFormulario(operacion);
  verificarFormulario(await vista.leerFormulario(operacion), operacion);

  const intento = { idempotency_key: id, operation: operacion, status: 'dispatch_pending',
    authorization_ref: autorizacion.reference, observed_at: new Date().toISOString() };
  if (await diario.reservar(id, intento, { anterior, claims: accion.claims }) !== true) {
    throw new Error('Cambió el diario o la disponibilidad de los recursos');
  }
  try {
    await vista.verificarSesion(operacion);
    verificarFormulario(await vista.leerFormulario(operacion), operacion);
  } catch (error) {
    const fallo = { ...intento, status: 'failed_no_effect', reason: error.message };
    await diario.guardar(id, fallo);
    return fallo;
  }
  let resultado = { ...intento, status: 'unknown' };
  try {
    await vista.pulsarConfirmar(operacion);
    resultado = await conciliarTienda(vista, resultado);
  } catch {
    // La reserva sobrevive a una respuesta de envío ausente o ambigua.
  }
  await diario.guardar(id, resultado);
  return resultado;
}

export function crearVistaTienda(tab, { scope, verificarCuenta, leerComprobante }) {
  const ui = tab.playwright;
  const filtro = '#branchOffice #finder';
  const ficha = '#takeOffer';
  const visible = locator => locator.waitFor({ state: 'visible', timeout: 5000 });
  const click = locator => locator.click({ timeout: 5000 });
  const scopeUrl = async () => {
    const url = new URL(await tab.url());
    if (url.hostname !== `${scope.world}.ikariam.gameforge.com`
        || (url.searchParams.get('currentCityId') ?? url.searchParams.get('cityId')) !== scope.city_id
        || await verificarCuenta(scope) !== true) throw new Error('Cuenta, mundo o ciudad de la Tienda fuera de alcance');
    return url;
  };

  async function leerOfertas(side, resource, { radio, reabrir = false } = {}) {
    const url = await scopeUrl();
    const modo = MODOS[side];
    if (!modo || !RECURSOS[resource]) throw new Error('Filtro de Tienda desconocido');
    if (await ui.locator(ficha).isVisible()) await click(ui.locator(ficha + ' .close'));
    if (reabrir && await ui.locator('#branchOffice').isVisible()) {
      await click(ui.locator('#branchOffice .close'));
    }
    if (!await ui.locator('#branchOffice').isVisible()) {
      await click(ui.locator('a[title^="Tienda ("][href^="?view=branchOffice&"]').filter({ visible: true }));
    }
    if (!await ui.locator(filtro).isVisible()) {
      await click(ui.locator('#branchOffice').getByText('Comercio de mercancía', { exact: true }));
    }
    const radios = ui.locator(filtro + ' .radio.image');
    if (await radios.count() !== 2) throw new Error('Controles de compra y venta sin verificar');
    const index = side === 'buy' ? 0 : 1;
    const etiqueta = await radios.nth(index).evaluate(element => element.parentElement.nextElementSibling.innerText);
    if (texto(etiqueta) !== modo.label) throw new Error('Cambió el selector de compra y venta');
    await click(radios.nth(index));
    const selector = ui.locator(filtro + ' #searchResource');
    const elegido = await selector.evaluate(select => select.selectedOptions[0]?.textContent?.trim());
    if (elegido !== RECURSOS[resource]) {
      await selector.selectOption({ label: RECURSOS[resource] }, { timeout: 5000 });
    }
    if (radio != null) {
      if (!positivo(radio)) throw new Error('Radio de búsqueda inválido');
      const rango = ui.locator(filtro + ' #rangeSelect');
      const actual = await rango.evaluate(select => select.selectedOptions[0]?.textContent?.trim());
      if (actual !== String(radio)) await rango.selectOption({ label: String(radio) }, { timeout: 5000 });
    }
    await visible(ui.locator(filtro).getByRole('link', { name: modo.column, exact: true }));
    const datos = await ui.evaluate(({ filtro, column, resourceLabel }) => {
      const tables = [...document.querySelectorAll(filtro + ' table')];
      const results = tables.find(table => [...table.querySelectorAll('tr:first-child th, tr:first-child td')]
        .some(cell => cell.innerText.trim() === column));
      if (!results) return [];
      return [...results.rows].flatMap(row => {
        const cells = [...row.cells];
        const offset = cells.length - 6;
        const link = cells.at(-1)?.querySelector('a');
        if ((offset !== 0 && offset !== 1) || !link || !link.getClientRects().length
            || cells[2 + offset]?.querySelector('img')?.alt !== resourceLabel) return [];
        return [{ href: link.getAttribute('href'), identity: cells[0].innerText.trim(),
          quantity: cells[1 + offset].innerText, price: cells[3 + offset].innerText,
          distance: cells[4 + offset].innerText }];
      });
    }, { filtro, column: modo.column, resourceLabel: RECURSOS[resource] });
    const observed_at = new Date().toISOString();
    return datos.flatMap(row => {
      if (!row.href?.startsWith('?view=takeOffer&')) return [];
      const dest = new URL(row.href, url).searchParams;
      const destination_city_id = dest.get('destinationCityId');
      const match = /^(.*?)\s*\n\s*\(([^\n]+)\)$/s.exec(row.identity);
      if (dest.get('cityId') !== scope.city_id || !idCiudad(destination_city_id) || !match) return [];
      return [{ ...scope, side, resource, observed_at, href: row.href,
        source_ref: `game:${scope.world}/branchOffice/${scope.city_id}/${destination_city_id}/${observed_at}`,
        destination_city_id, destination_city: texto(match[1]), buyer_or_seller: texto(match[2]),
        quantity_min: cantidadMinima(row.quantity), unit_gold: precioVisible(row.price), distance: enteroVisible(row.distance) }];
    });
  }

  function fila(resource) {
    return ui.locator(ficha + ' #transportGoods tr').filter({
      has: ui.getByRole('img', { name: RECURSOS[resource], exact: true }),
    });
  }

  return {
    verificarSesion: async operation => {
      if (!mismoAlcance(scope, operation)) throw new Error('La operación pertenece a otra cuenta o ciudad');
      await scopeUrl();
    },
    leerOfertas,
    reabrirOferta: async operation => {
      const ofertas = (await leerOfertas(operation.side, operation.resource, { reabrir: true })).filter(o => mismaOferta(o, operation));
      if (ofertas.length !== 1) return null;
      const oferta = ofertas[0];
      await click(ui.locator(filtro + ' a[href=' + JSON.stringify(oferta.href) + ']'));
      await visible(ui.locator(ficha + ' #transportGoods'));
      return oferta;
    },
    prepararFormulario: async operation => {
      const escribir = async (control, value) => {
        await control.press('ControlOrMeta+a', { timeout: 5000 });
        await control.pressSequentially(String(value), { timeout: 5000 });
        await control.press('Tab', { timeout: 5000 });
      };
      await escribir(ui.locator(ficha + ' #selectedTransportersInput'), operation.merchants);
      await escribir(fila(operation.resource).locator('input[id^="price_"]'), operation.unit_gold);
      await escribir(fila(operation.resource).locator('input[id^="textfield_"]'), operation.quantity);
    },
    leerFormulario: async operation => {
      const visibleForm = await ui.locator(ficha).evaluate((form, resourceLabel) => {
        const goods = form.querySelector('#transportGoods');
        const rows = [...goods.querySelectorAll('tr')];
        const row = rows.find(row => row.querySelector('img')?.alt === resourceLabel);
        const val = (element, selector) => element?.querySelector(selector)?.value;
        const summary = form.querySelector('#missionSummary')?.innerText;
        return {
          button: val(form, '#submit'), enabled: Boolean(form.querySelector('#submit:enabled:not([aria-disabled="true"])')),
          limit: rows[0]?.cells[3]?.innerText, unit: row?.cells[2]?.innerText, demand: row?.cells[1]?.innerText,
          limit_gold: val(row, 'input[id^="price_"]'), quantity: val(row, 'input[id^="textfield_"]'),
          merchants: val(form, '#selectedTransportersInput'),
          premium_transports: val(form, '#textfield_premium') ?? '0',
          premium_gold: form.querySelector('#jetAmbrosiaCosts')?.innerText ?? '0',
          premium_items: form.querySelector('#jetItemCosts')?.innerText ?? '0',
          other_quantities: rows.filter(candidate => candidate !== row)
            .flatMap(row => val(row, 'input[id^="textfield_"]') ?? []),
          gold: form.querySelector('#goldSaldo')?.innerText,
          capacity: /Capacidad de transporte total:\s*([\d. \u00a0\u202f]+)/.exec(goods.innerText)?.[1],
          summary, mission: form.querySelector('#mission')?.innerText,
        };
      }, RECURSOS[operation.resource], { timeout: 5000 });
      const destination_city = texto(visibleForm.summary?.split('Objetivo:').at(-1));
      const mision = texto(visibleForm.mission);
      const alias = operation.buyer_or_seller;
      return {
        button: texto(visibleForm.button), limit: texto(visibleForm.limit), enabled: visibleForm.enabled,
        destination_city: visibleForm.summary?.includes('Objetivo:') ? destination_city : '',
        counterparty_matches: mision.includes(' a ' + alias + '.') || mision.includes(' de ' + alias + '.'),
        unit_gold: precioVisible(visibleForm.unit), quantity_min: cantidadMinima(visibleForm.demand),
        limit_gold: enteroVisible(visibleForm.limit_gold), quantity: enteroVisible(visibleForm.quantity),
        merchants: enteroVisible(visibleForm.merchants), capacity: enteroVisible(visibleForm.capacity),
        premium_transports: enteroVisible(visibleForm.premium_transports), premium_gold: enteroVisible(visibleForm.premium_gold),
        premium_items: enteroVisible(visibleForm.premium_items), gross_gold: enteroVisible(visibleForm.gold),
        other_quantity: visibleForm.other_quantities.some(quantity => enteroVisible(quantity) !== 0),
      };
    },
    pulsarConfirmar: operation => click(ui.locator(ficha).getByRole('button', { name: MODOS[operation.side].button, exact: true })),
    leerComprobante,
  };
}
