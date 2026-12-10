import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { ciudadesConAstillero, confirmarReclutamiento, crearVistaAstillero, prepararReclutamiento } from
  '../plugin-src/skills/operativo-general/scripts/reclutamiento-militar.mjs';
import { crearPlanTrasladoReclutas, entradaPlanTrasladoReclutas, evaluarTrasladoReclutas } from
  '../plugin-src/skills/operativo-general/scripts/traslado-reclutas.mjs';

const orden = { id: 'submarino-1', cuentaId: 'cuenta-de-prueba', servidor: 'https://s74-es.ikariam.gameforge.com',
  jugador: 'Jugador de prueba', origenId: '111', modo: 'naval', unidades: { submarine: 1 } };
const ciudades = [
  { record_id: '111', data: { island_resource: 'marble', buildings: { astillero_guerra: 20 } } },
  { record_id: '222', data: { island_resource: 'wine', buildings: { cuartel: 15 } } },
  { record_id: '333', data: { island_resource: 'sulfur', buildings: { astillero_guerra: 0 } } },
];
const coste = { population: 3, wood: 103, wine: 0, marble: 0, crystal: 525, sulfur: 75, gold_per_hour: 50 };
const presupuesto = { oroPorHoraDisponible: 100 };
const tiempo = '2026-01-02T10:00:00Z';
const sumar = (n) => new Date(Date.parse(tiempo) + n * 1000).toISOString();

function partida() {
  let abierto = false;
  let cantidad = 0;
  const pasos = [];
  const vista = {
    async leerContexto() { return { ciudadId: '111', propias: ['111', '222', '333'], servidor: orden.servidor, jugador: orden.jugador }; },
    async seleccionarCiudad(id) { pasos.push(['ciudad', id]); },
    async abrirAstillero(id) { abierto = true; pasos.push(['astillero', id]); },
    async leerAstillero() {
      if (!abierto) return null;
      return { campos: [{ cantidad, habilitado: true, control: 'submarine', id: 'submarine', coste }],
        coste: Object.fromEntries(Object.entries(coste).map(([k, n]) => [k, n * cantidad])),
        disponibles: { population: 10, wood: 200, crystal: 600, sulfur: 200 },
        duracionSegundos: cantidad * 2565, formarHabilitado: cantidad > 0 };
    },
    async ponerCantidad(control, valor) { cantidad = valor; pasos.push([control, valor]); },
    async formar() { pasos.push(['formar']); },
  };
  const estados = new Map();
  const diario = {
    async leer(id) { return estados.get(id); },
    async reservar(id, intento) {
      if (estados.has(id)) return false;
      estados.set(id, intento);
      return true;
    },
    async guardar(id, recibo) { estados.set(id, recibo); },
  };
  return { vista, pasos, diario };
}

test('el Astillero reconoce el nombre naval del juego y lee cristal de la ficha y del resumen', async () => {
  const visible = { getClientRects() { return [1]; } };
  const importesResumen = { citizens: '3', wood: '103', wine: '0', crystal: '525', sulfur: '75', upkeep: '50', time: '42m 45s\nPrima' };
  const fichas = [{ nombre: 'Submarino', precios: { citizens: 3, wood: 103, glass: 525, sulfur: 75, upkeep: 50 } },
    { nombre: 'Barco-lanza llamas', precios: { citizens: 4, wood: 51, sulfur: 172, upkeep: 25 } }];
  const campos = fichas.map(({ nombre, precios }, fila) => ({ ...visible, id: `js_barracksBuyTextfield${fila + 1}`,
    value: fila ? '0' : '1', closest() { return { querySelector(selector) {
      if (selector.startsWith('[id^=')) return { innerText: nombre };
      const importe = precios[selector.replace('ul li.', '')];
      return importe == null ? null : { innerText: `Precio:\n${importe}` };
    } }; } }));
  const panel = { ...visible, querySelector(selector) {
    if (selector === '#button_recruit') return { ...visible, disabled: false, getAttribute: () => null };
    if (selector === '#accumulatedResourcesCosts') return { querySelector: clave => ({ innerText: importesResumen[clave.replace('li.', '')] }) };
    return null;
  }, querySelectorAll: () => campos };
  const document = { querySelector: selector => selector === '#buildForm' ? panel : { innerText: 'Astillero de guerra' },
    getElementById: () => ({ innerText: '7\u00a0000' }) };
  const tab = { playwright: { evaluate: async (fn, arg) => runInNewContext(`(${fn})(arg)`, {
    document, getComputedStyle: () => ({ visibility: 'visible' }), arg,
  }) } };
  const formulario = await crearVistaAstillero(tab, [{ name: 'Submarino', id: 'submarine' },
    { name: 'Barco lanza-llamas', id: 'fire_ship' }]).leerAstillero();
  assert.equal(formulario.campos[0].coste.crystal, 525);
  assert.equal(formulario.campos[1].id, 'fire_ship');
  assert.equal(formulario.coste.crystal, 525);
  assert.equal(formulario.disponibles.crystal, 7000);
  assert.equal(formulario.duracionSegundos, 2565);
});

test('prepara barcos en ciudades con Astillero, preserva sus costes y evita un segundo clic', async () => {
  assert.deepEqual(ciudadesConAstillero(ciudades).map(c => c.record_id), ['111']);
  const { vista, pasos, diario } = partida();
  const borrador = await prepararReclutamiento(vista, orden, { ciudades, presupuesto });
  assert.equal(borrador.orden.modo, 'naval');
  assert.deepEqual(borrador.claims, { 'city:111:population': 3, 'city:111:wood': 103, 'city:111:crystal': 525,
    'city:111:sulfur': 75, 'account:gold_per_hour': 50 });
  assert.deepEqual(pasos, [['ciudad', '111'], ['astillero', '111'], ['submarine', 1]]);
  await assert.rejects(confirmarReclutamiento(vista, borrador, { ordenAutorizada: { ...orden, modo: 'terrestre' },
    diario, presupuesto }), /orden aprobada/);
  const opciones = { ordenAutorizada: orden, diario, presupuesto };
  assert.equal((await confirmarReclutamiento(vista, borrador, opciones)).estado, 'por_conciliar');
  assert.equal((await confirmarReclutamiento(vista, borrador, opciones)).reenvioBloqueado, true);
  assert.equal(pasos.filter(([paso]) => paso === 'formar').length, 1);
});

test('verifica el cristal libre y exige un Astillero antes de seleccionar una cantidad', async () => {
  const { vista, pasos } = partida();
  await assert.rejects(prepararReclutamiento(vista, { ...orden, origenId: '222' }, { ciudades, presupuesto }), /Astillero/);
  await assert.rejects(prepararReclutamiento(vista, orden, { ciudades, presupuesto: {
    ...presupuesto, compromisos: { 'city:111:crystal': 100 },
  } }), /crystal/);
  assert.equal(pasos.some(([paso]) => paso === 'submarine' || paso === 'formar'), false);
});

test('el traslado espera la construcción y usa solo la sección naval para elegir destino y verificar llegada', () => {
  const lote = { referencia: 'cola-1', origenId: '111', unidades: { submarine: 1 }, observadoEn: sumar(2), finEstimado: sumar(2567) };
  const plan = crearPlanTrasladoReclutas({ orden, estado: 'por_conciliar', intentoEn: tiempo }, lote);
  assert.equal(entradaPlanTrasladoReclutas(plan).data.title, 'Traslado de barcos de guerra');
  assert.ok(plan.id.startsWith('refuerzo-flota-'));
  const inventario = { account_id: orden.cuentaId, servidor: orden.servidor, jugador: orden.jugador, secciones: {
    barcos: { cobertura: 'completa', observed_at: sumar(2600), ciudades: [
      { id: '111', completa: true, unidades: { submarine: 2 } },
      { id: '222', completa: true, unidades: { steam_ram: 30 } },
      { id: '333', completa: true, unidades: {} },
    ] },
    tropas: { cobertura: 'completa', observed_at: sumar(2600), ciudades: [
      { id: '111', completa: true, unidades: { swordsman: 2 } },
      { id: '333', completa: true, unidades: { hoplite: 900 } },
    ] },
  } };
  assert.equal(evaluarTrasladoReclutas(plan, { inventario }).propuesta, null);
  const datos = { inventario, reservasPorCiudad: { '111': { submarine: 1 } },
    finFormacion: { ...lote, referencia: 'fin-1', loteRef: lote.referencia, observadoEn: sumar(2577) } };
  const preparado = evaluarTrasladoReclutas(plan, datos);
  assert.equal(preparado.propuesta.orden.tipo, 'barcos');
  assert.equal(preparado.propuesta.orden.destinoId, '222');
  assert.equal(evaluarTrasladoReclutas(plan, { ...datos, destinoNecesario: '333' }).propuesta.orden.destinoId, '333');
  const movimiento = { idOrden: plan.id, origenId: '111', destinoId: '222', unidades: { submarine: 1 },
    referencia: 'flota-1', observadoEn: sumar(2640), tipo: 'barcos', estado: 'salida' };
  const enMarcha = evaluarTrasladoReclutas(preparado.plan, { movimiento }).plan;
  assert.equal(enMarcha.estado, 'en_traslado');
  assert.equal(evaluarTrasladoReclutas(enMarcha, { movimiento: { ...movimiento, estado: 'llegada', tipo: 'tropas' } }).plan.estado, 'en_traslado');
  assert.equal(evaluarTrasladoReclutas(enMarcha, { movimiento: { ...movimiento, estado: 'llegada' } }).plan.estado, 'entregado');
});
