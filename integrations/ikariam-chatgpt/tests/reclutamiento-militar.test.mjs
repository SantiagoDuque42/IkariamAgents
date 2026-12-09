import assert from 'node:assert/strict';
import test from 'node:test';
import { ciudadesReclutadoras, confirmarReclutamiento, deficitReclutamiento, prepararReclutamiento } from
  '../plugin-src/skills/operativo-general/scripts/reclutamiento-militar.mjs';
import { crearPlanTrasladoReclutas, entradaPlanTrasladoReclutas, evaluarTrasladoReclutas } from
  '../plugin-src/skills/operativo-general/scripts/traslado-reclutas.mjs';

const orden = { id: 'refuerzo-espadas', cuentaId: 'cuenta-de-prueba', servidor: 'https://s74-es.ikariam.gameforge.com',
  jugador: 'Jugador de prueba', origenId: '111', unidades: { swordsman: 2 } };
const ciudades = [
  { record_id: '111', data: { island_resource: 'sulfur', buildings: { cuartel: 10 } } },
  { record_id: '222', data: { island_resource: 'wine', buildings: { cuartel: 6 } } },
  { record_id: '333', data: { island_resource: 'marble', buildings: { cuartel: 15 } } },
  { record_id: '444', data: { island_resource: 'wine', buildings: { cuartel: 0 } } },
];
const costeUnitario = { population: 1, wood: 14, wine: 0, marble: 0, crystal: 0, sulfur: 16, gold_per_hour: 4 };
const presupuesto = { oroPorHoraDisponible: 20 };
const sumarSegundos = (fecha, segundos) => new Date(Date.parse(fecha) + segundos * 1000).toISOString();

function partida() {
  const pasos = [];
  let ciudadId = '333';
  let abierto = false;
  let cantidad = 0;
  const disponibilidad = { population: 10, wood: 200, sulfur: 100 };
  const vista = {
    async leerContexto() { return { ciudadId, propias: ['111', '222', '333'], servidor: orden.servidor, jugador: orden.jugador }; },
    async seleccionarCiudad(id) { ciudadId = id; pasos.push(['ciudad', id]); },
    async abrirCuartel(id) { abierto = true; pasos.push(['cuartel', id]); },
    async leerCuartel() {
      if (!abierto) return null;
      return { campos: [{ cantidad, habilitado: true, control: 'espadas', id: 'swordsman', coste: costeUnitario }],
        coste: Object.fromEntries(Object.entries(costeUnitario).map(([k, n]) => [k, n * cantidad])),
        disponibles: disponibilidad, duracionSegundos: cantidad * 66, formarHabilitado: cantidad > 0 };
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
  return { vista, pasos, diario, disponibilidad };
}

test('elige cuarteles de vino o azufre y descuenta tropas disponibles, en formación y en traslado', () => {
  assert.deepEqual(ciudadesReclutadoras(ciudades).map(c => c.record_id), ['111', '222']);
  assert.deepEqual(deficitReclutamiento({ swordsman: 20, hoplite: 10 }, {
    disponibles: { swordsman: 8, hoplite: 10 }, enFormacion: { swordsman: 5 }, enTraslado: { swordsman: 3 },
  }), { swordsman: 4 });
});

test('el borrador conserva manutención y duración del Cuartel y permite un clic por lote', async () => {
  const { vista, pasos, diario } = partida();
  const borrador = await prepararReclutamiento(vista, orden, { ciudades, presupuesto });
  assert.deepEqual(borrador.claims, { 'city:111:population': 2, 'city:111:wood': 28, 'city:111:sulfur': 32, 'account:gold_per_hour': 8 });
  assert.equal(borrador.duracionSegundos, 132);
  assert.deepEqual(pasos, [['ciudad', '111'], ['cuartel', '111'], ['espadas', 2]]);
  const opciones = { ordenAutorizada: orden, presupuesto, diario };
  assert.equal((await confirmarReclutamiento(vista, borrador, opciones)).estado, 'por_conciliar');
  assert.equal((await confirmarReclutamiento(vista, borrador, opciones)).reenvioBloqueado, true);
  assert.equal(pasos.filter(([paso]) => paso === 'formar').length, 1);
});

test('bloquea un origen no reclutador y los presupuestos insuficientes antes de comprometer tropas', async () => {
  const { vista, pasos } = partida();
  await assert.rejects(prepararReclutamiento(vista, { ...orden, origenId: '333' }, { ciudades, presupuesto }), /vino o azufre/);
  await assert.rejects(prepararReclutamiento(vista, orden, { ciudades, presupuesto: { oroPorHoraDisponible: 7 } }), /gold_per_hour/);
  assert.equal(pasos.some(([paso]) => ['formar', 'espadas'].includes(paso)), false);
});

test('revalida población tras reservar y deja sin confirmar una orden que perdió disponibilidad', async () => {
  const { vista, pasos, diario, disponibilidad } = partida();
  const borrador = await prepararReclutamiento(vista, orden, { ciudades, presupuesto });
  const reservar = diario.reservar;
  diario.reservar = async (...argumentos) => {
    const guardado = await reservar(...argumentos);
    disponibilidad.population = 1;
    return guardado;
  };
  const resultado = await confirmarReclutamiento(vista, borrador, { ordenAutorizada: orden, presupuesto, diario });
  assert.equal(resultado.estado, 'bloqueado');
  assert.equal(pasos.some(([paso]) => paso === 'formar'), false);
});

function lote() {
  const recibo = { estado: 'por_conciliar', orden, intentoEn: '2026-01-02T10:00:00Z' };
  const aceptacion = { origenId: '111', unidades: { swordsman: 2 }, referencia: 'cola-confirmada',
    observadoEn: sumarSegundos(recibo.intentoEn, 1), finEstimado: sumarSegundos(recibo.intentoEn, 132) };
  const plan = crearPlanTrasladoReclutas(recibo, aceptacion);
  const finFormacion = { ...aceptacion, referencia: 'formacion-completa', loteRef: aceptacion.referencia,
    observadoEn: sumarSegundos(recibo.intentoEn, 135) };
  const inventario = { account_id: orden.cuentaId, servidor: orden.servidor, jugador: orden.jugador,
    secciones: { tropas: { cobertura: 'completa', observed_at: sumarSegundos(recibo.intentoEn, 138), ciudades: [
      { id: '111', completa: true, unidades: { swordsman: 3 } },
      { id: '222', completa: true, unidades: { hoplite: 70 } },
      { id: '333', completa: true, unidades: {} },
    ] } } };
  return { plan, recibo, aceptacion, inventario, finFormacion, reservasPorCiudad: { '111': { swordsman: 1 } } };
}

test('el alta prioritaria requiere acreditación del Cuartel y la ETA no libera el lote', () => {
  const { plan, recibo, aceptacion, inventario } = lote();
  assert.equal(crearPlanTrasladoReclutas(recibo, { ...aceptacion, unidades: { swordsman: 3 } }), null);
  assert.equal(entradaPlanTrasladoReclutas(plan).data.priority, 'high');
  assert.equal(evaluarTrasladoReclutas(plan, { inventario }).propuesta, null);
});

test('tras finalizar propone el destino necesario o el grueso del ejército y respeta las reservas', () => {
  const { plan, ...datos } = lote();
  const evaluado = evaluarTrasladoReclutas(plan, datos);
  assert.equal(evaluado.propuesta.orden.destinoId, '222');
  assert.deepEqual(evaluado.propuesta.orden.unidades, { swordsman: 2 });
  assert.equal(evaluarTrasladoReclutas(plan, { ...datos, destinoNecesario: '333' }).propuesta.orden.destinoId, '333');
  assert.equal(evaluarTrasladoReclutas(plan, { ...datos, destinoNecesario: '111' }).plan.estado, 'incorporado');
  assert.equal(evaluarTrasladoReclutas(plan, { ...datos, reservasPorCiudad: { '111': { swordsman: 2 } } }).propuesta, null);
});

test('un traslado incierto o en marcha bloquea otro y la llegada exige el mismo movimiento', () => {
  const { plan, ...datos } = lote();
  const preparado = evaluarTrasladoReclutas(plan, datos).plan;
  assert.equal(evaluarTrasladoReclutas(preparado, { ...datos, intentoPendiente: true }).propuesta, null);
  const movimiento = { idOrden: plan.id, origenId: '111', destinoId: '222', unidades: { swordsman: 2 },
    referencia: 'mov-1', observadoEn: sumarSegundos(datos.finFormacion.observadoEn, 30), estado: 'salida' };
  const enMarcha = evaluarTrasladoReclutas(preparado, { ...datos, movimiento }).plan;
  assert.equal(enMarcha.estado, 'en_traslado');
  assert.equal(evaluarTrasladoReclutas(enMarcha, { ...datos, movimiento: { ...movimiento, referencia: 'mov-2', estado: 'llegada' } }).plan.estado, 'en_traslado');
  assert.equal(evaluarTrasladoReclutas(enMarcha, { ...datos, movimiento: { ...movimiento, estado: 'llegada' } }).plan.estado, 'entregado');
});
