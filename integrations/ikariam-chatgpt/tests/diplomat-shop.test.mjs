import test from 'node:test';
import assert from 'node:assert/strict';
import { conciliarTienda, confirmarTienda, crearAccionTienda, crearRegistroTienda, planificarTienda }
  from '../plugin-src/skills/operativo-diplomat/scripts/tienda.mjs';

const scope = { account_id: 'atlas-demo', world: 's74-es', city_id: '6052' };

function caso(side = 'sell', now = new Date().toISOString()) {
  const orden = { ...scope, intent_id: 'venta-prueba', side, resource: 'wine',
    unit_gold: 8, max_quantity: 500, max_merchants: 1 };
  const oferta = { ...scope, side, resource: 'wine', unit_gold: 8, quantity_min: 15000,
    destination_city_id: '6625', destination_city: 'Isla', buyer_or_seller: 'Jugador',
    distance: 5, observed_at: now, source_ref: 'game:market/demo' };
  const presupuesto = { ...scope, stock: 10000, reserve: 9000, free_merchants: 3, ordinary_capacity: 500,
    gold_available: 2400, free_storage: 400, observed_at: now };
  return { orden, oferta, presupuesto };
}

test('limita el sentido, precio, vinos reservados y mercantes de una venta', () => {
  const { orden, oferta, presupuesto } = caso();
  const input = { orden, presupuesto, ofertas: [oferta, { ...oferta, unit_gold: 7 }, { ...oferta, side: 'buy' }] };
  const { operation } = planificarTienda(input);
  assert.equal(operation.quantity, 500);
  assert.equal(operation.gross_gold, 4000);
  assert.deepEqual(crearAccionTienda(operation).claims, { 'account:merchant-ships': 1, 'city:6052:wine': 500 });
  assert.equal(crearAccionTienda(operation).domain, 'diplomacy');
  assert.equal(planificarTienda({ ...input, presupuesto: { ...presupuesto, stock: 9200 } }).operation.quantity, 200);
  assert.equal(planificarTienda({ ...input, presupuesto: { ...presupuesto, free_merchants: 0 } }).reason, 'sin_mercantes');
  assert.equal(planificarTienda({ ...input, ofertas: [{ ...oferta, observed_at: '2020-01-01' }] }).status, 'pending');
});

test('limita la compra al oro y al espacio de llegada de la ciudad', () => {
  const { orden, oferta, presupuesto } = caso('buy');
  const { operation } = planificarTienda({ orden, ofertas: [oferta], presupuesto });
  assert.equal(operation.quantity, 300);
  assert.equal(crearAccionTienda(operation).action_type, 'buy_market_goods');
  assert.deepEqual(crearAccionTienda(operation).claims, { 'account:merchant-ships': 1, 'account:gold': 2400 });
});

function simulacion({ cambiaFicha = false, fallaClic = false, compite = false } = {}) {
  const { orden, oferta, presupuesto } = caso();
  const { operation } = planificarTienda({ orden, ofertas: [oferta], presupuesto });
  const form = { button: 'Vender bienes', limit: 'Precio mínimo', destination_city: 'Isla',
    counterparty_matches: true, unit_gold: 8, quantity_min: 15000, limit_gold: 8, quantity: 500,
    merchants: 1, capacity: 500, premium_transports: 0, premium_gold: 0, premium_items: 0,
    other_quantity: false, gross_gold: 4000, enabled: true };
  const evidence = { ...scope, ...oferta, status: 'in_transit', quantity: 500, reference: 'flota-001' };
  const llamadas = { clicks: 0, readForm: 0, receipt: null };
  const vista = {
    verificarSesion: async () => {},
    reabrirOferta: async () => oferta,
    prepararFormulario: async () => {},
    leerFormulario: async () => {
      llamadas.readForm++;
      return cambiaFicha && llamadas.readForm > 1 ? { ...form, limit_gold: 7 } : form;
    },
    pulsarConfirmar: async () => {
      llamadas.clicks++;
      if (fallaClic) throw new Error('Se perdió la respuesta');
    },
    leerComprobante: async () => ({ ...evidence, observed_at: new Date().toISOString() }),
  };
  const diario = {
    leer: async () => llamadas.receipt,
    reservar: async (_id, intento) => {
      if (compite) return false;
      llamadas.receipt = intento;
      return true;
    },
    guardar: async (_id, recibo) => { llamadas.receipt = recibo; },
  };
  const contexto = { diario, leerPresupuesto: async () => presupuesto,
    autorizacion: { ...scope, action: crearAccionTienda(operation), reference: 'autorizacion' } };
  return { vista, operation, contexto, llamadas, evidence };
}

test('el despacho no se repite y el oro solo consta al liquidar', async () => {
  const { vista, operation, contexto, llamadas, evidence } = simulacion();
  const recibo = await confirmarTienda(vista, operation, contexto);
  assert.equal(recibo.status, 'in_transit');
  assert.equal((await confirmarTienda(vista, operation, contexto)).status, 'in_transit');
  assert.equal(llamadas.clicks, 1);
  assert.equal(crearRegistroTienda(recibo, { player_key: 'jugador' }).action.gold, undefined);
  vista.leerComprobante = async () => ({ ...evidence, status: 'confirmed', quantity: 300, gold: 2400,
    observed_at: new Date().toISOString() });
  const liquidado = await conciliarTienda(vista, recibo);
  assert.equal(liquidado.status, 'confirmed');
  assert.equal(crearRegistroTienda(liquidado, { player_key: 'jugador' }).action.cargo.wine, 300);
  assert.equal(crearRegistroTienda(liquidado, { player_key: 'jugador' }).action.gold, 2400);
});

test('un cambio de precio o una reserva concurrente impiden el clic', async () => {
  const a = simulacion({ cambiaFicha: true });
  assert.equal((await confirmarTienda(a.vista, a.operation, a.contexto)).status, 'failed_no_effect');
  assert.equal(a.llamadas.clicks, 0);
  const b = simulacion({ compite: true });
  await assert.rejects(confirmarTienda(b.vista, b.operation, b.contexto), /Cambió el diario/);
  assert.equal(b.llamadas.clicks, 0);
});

test('un clic de resultado incierto queda reservado para conciliación', async () => {
  const { vista, operation, contexto, llamadas } = simulacion({ fallaClic: true });
  assert.equal((await confirmarTienda(vista, operation, contexto)).status, 'unknown');
  assert.equal((await confirmarTienda(vista, operation, contexto)).status, 'unknown');
  assert.equal(llamadas.clicks, 1);
});
