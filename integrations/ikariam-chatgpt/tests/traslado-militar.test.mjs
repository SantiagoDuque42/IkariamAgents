import assert from 'node:assert/strict';
import test from 'node:test';
import {
  confirmarTrasladoMilitar, crearVistaTrasladoMilitar, prepararTrasladoMilitar,
} from '../plugin-src/skills/operativo-general/scripts/traslado-militar.mjs';

const orden = {
  id: 'farmeo-barbaros-marmoria-refuerzo-10', servidor: 'https://s74-es.ikariam.gameforge.com',
  jugador: 'Jugador de prueba', origenId: '6054', destinoId: '6002',
  tipo: 'tropas', unidades: { 'steam-giant': 25, mortar: 12 },
};

function partida(solicitud = orden) {
  const pasos = [];
  let ciudadId = solicitud.origenId;
  let islaId = null;
  let abierto = false;
  const flota = solicitud.tipo === 'barcos';
  const ids = flota ? ['steam_ram', 'ram_ship'] : ['steam-giant', 'mortar', 'hoplite'];
  const formulario = {
    tipo: solicitud.tipo, origenId: solicitud.origenId, destinoId: solicitud.destinoId,
    campos: ids.map(id => ({ id, control: id, disponible: 80, cantidad: 0 })),
    mercantesNecesarios: flota ? undefined : 2, mercantesLibres: 5,
    confirmacionDisponible: true, viaje: '00:32:00',
  };
  const vista = {
    async leerContexto() {
      return { servidor: solicitud.servidor, jugador: solicitud.jugador, ciudadId, islaId,
        propias: ['6054', '6002'] };
    },
    async seleccionarCiudad(id) { pasos.push(['ciudad', id]); ciudadId = id; },
    async verIsla() { pasos.push(['isla', ciudadId]); islaId = '4060'; },
    async abrirCiudadEnIsla(id) { pasos.push(['mapa', id]); },
    async elegirEnvio(nombre, alternativa) { pasos.push(['acción', nombre, alternativa]); abierto = true; },
    async leerFormulario() { return abierto ? structuredClone(formulario) : null; },
    async ponerCantidad(control, cantidad) {
      pasos.push(['cantidad', control, cantidad]);
      formulario.campos.find(campo => campo.control === control).cantidad = cantidad;
    },
    async confirmarEnvio() { pasos.push(['confirmar']); },
  };
  return { vista, pasos, formulario };
}

function diarioDePrueba(alReservar = () => {}) {
  const visible = new Map();
  return {
    async leer(id) { return visible.get(id); },
    async reservar(id, intento) {
      if (visible.has(id)) return false;
      visible.set(id, intento);
      alReservar();
      return true;
    },
    async guardar(id, recibo) { visible.set(id, recibo); },
  };
}

test('prepara tropas pasando por el destino, su isla y el cambio al origen', async () => {
  const { vista, pasos } = partida();
  const borrador = await prepararTrasladoMilitar(vista, orden, { mercantesReservados: 3 });
  assert.deepEqual(pasos, [
    ['ciudad', '6002'], ['isla', '6002'], ['ciudad', '6054'], ['mapa', '6002'],
    ['acción', 'Enviar tropas', 'Apostar tropas'], ['cantidad', 'mortar', 12], ['cantidad', 'steam-giant', 25],
  ]);
  assert.equal(borrador.estado, 'borrador');
  assert.equal(borrador.mercantes, 2);
  assert.equal(borrador.viaje, '00:32:00');
});

test('los barcos de guerra se ajustan en la opción Enviar barcos', async () => {
  const solicitud = { ...orden, id: 'refuerzo-naval', tipo: 'barcos', unidades: { steam_ram: 16 } };
  const { vista, pasos } = partida(solicitud);
  const borrador = await prepararTrasladoMilitar(vista, solicitud);
  assert.deepEqual(pasos.slice(-2), [['acción', 'Enviar barcos', 'Apostar flotas'], ['cantidad', 'steam_ram', 16]]);
  assert.equal(borrador.mercantes, 0);
  const recibo = await confirmarTrasladoMilitar(vista, borrador, { ordenAutorizada: solicitud, diario: diarioDePrueba() });
  assert.deepEqual(pasos.at(-1), ['confirmar']);
  assert.equal(recibo.estado, 'por_conciliar');
});

test('bloquea un origen ajeno y también un cambio de isla al seleccionar el origen', async () => {
  const { vista, pasos } = partida();
  await assert.rejects(prepararTrasladoMilitar(vista, { ...orden, origenId: '999999' }), /ciudad activa/);
  assert.deepEqual(pasos, []);
  const leer = vista.leerContexto;
  vista.leerContexto = async () => {
    const contexto = await leer();
    return pasos.length < 3 ? contexto : { ...contexto, islaId: '3035' };
  };
  await assert.rejects(prepararTrasladoMilitar(vista, orden), /isla de destino/);
  assert.deepEqual(pasos.map(([paso]) => paso), ['ciudad', 'isla', 'ciudad']);
});

test('verifica el tipo y el destino del formulario antes de introducir cantidades', async () => {
  const a = partida();
  a.formulario.destinoId = orden.origenId;
  await assert.rejects(prepararTrasladoMilitar(a.vista, orden), /formulario/);
  assert.equal(a.pasos.some(([paso]) => paso === 'cantidad'), false);

  const b = partida();
  b.formulario.tipo = 'barcos';
  await assert.rejects(prepararTrasladoMilitar(b.vista, orden), /tipo de la orden/);
  assert.equal(b.pasos.some(([paso]) => paso === 'cantidad'), false);
});

test('deja intacto el borrador anterior y detecta unidades insuficientes', async () => {
  const a = partida();
  a.formulario.campos.find(campo => campo.id === 'mortar').disponible = 11;
  await assert.rejects(prepararTrasladoMilitar(a.vista, orden), /Disponibilidad insuficiente para mortar/);
  assert.equal(a.pasos.some(([paso]) => paso === 'cantidad'), false);
  const b = partida();
  await prepararTrasladoMilitar(b.vista, orden);
  const anteriores = [...b.pasos];
  await assert.rejects(prepararTrasladoMilitar(b.vista, orden), /borrador militar/);
  assert.deepEqual(b.pasos, anteriores);
});

test('descuenta mercantes comprometidos y revierte solo las asignaciones del script', async () => {
  const a = partida();
  await assert.rejects(prepararTrasladoMilitar(a.vista, orden, { mercantesReservados: 4 }), /mercantes libres/);
  assert.equal(a.formulario.campos.every(campo => campo.cantidad === 0), true);

  const b = partida();
  const poner = b.vista.ponerCantidad;
  b.vista.ponerCantidad = async (control, cantidad) => {
    await poner(control, cantidad);
    if (cantidad > 0) b.formulario.campos.find(campo => campo.id === 'hoplite').cantidad = 2;
  };
  await assert.rejects(prepararTrasladoMilitar(b.vista, orden), /cantidades del formulario cambiaron/);
  assert.deepEqual(b.formulario.campos.map(campo => campo.cantidad), [0, 0, 2]);
});

test('confirmar exige aprobar exactamente ruta, modalidad y unidades', async () => {
  const { vista, pasos } = partida();
  const borrador = await prepararTrasladoMilitar(vista, orden);
  const distinta = { ...orden, unidades: { ...orden.unidades, mortar: 13 } };
  await assert.rejects(confirmarTrasladoMilitar(vista, borrador,
    { ordenAutorizada: distinta, diario: diarioDePrueba() }), /orden aprobada/);
  assert.equal(pasos.some(([paso]) => paso === 'confirmar'), false);
});

test('revalida la guarnición del origen antes de confirmar el traslado', async () => {
  const { vista, pasos, formulario } = partida();
  const morteros = formulario.campos.find(campo => campo.id === 'mortar');
  morteros.disponible = 28;
  const borrador = await prepararTrasladoMilitar(vista, orden, { unidadesReservadas: { mortar: 16 } });
  const recibo = await confirmarTrasladoMilitar(vista, borrador, { ordenAutorizada: orden,
    diario: diarioDePrueba(() => { morteros.disponible = 27; }) });
  assert.equal(recibo.estado, 'bloqueado');
  assert.match(recibo.detalle, /reserva de origen para mortar/);
  assert.equal(pasos.some(([paso]) => paso === 'confirmar'), false);
});

test('vuelve a leer el formulario tras reservar y se detiene si cambia el coste', async () => {
  const { vista, pasos, formulario } = partida();
  const borrador = await prepararTrasladoMilitar(vista, orden);
  const diario = diarioDePrueba(() => { formulario.mercantesNecesarios = 3; });
  const recibo = await confirmarTrasladoMilitar(vista, borrador, { ordenAutorizada: orden, diario });
  assert.equal(recibo.estado, 'bloqueado');
  assert.equal(pasos.some(([paso]) => paso === 'confirmar'), false);
});

test('un mismo intento persistido puede pulsar Confirmar una sola vez', async () => {
  const a = partida();
  const b = partida();
  const [una, otra] = await Promise.all([
    prepararTrasladoMilitar(a.vista, orden), prepararTrasladoMilitar(b.vista, orden),
  ]);
  const opciones = { ordenAutorizada: orden, diario: diarioDePrueba() };
  const resultados = await Promise.all([
    confirmarTrasladoMilitar(a.vista, una, opciones), confirmarTrasladoMilitar(b.vista, otra, opciones),
  ]);
  const clics = [...a.pasos, ...b.pasos].filter(([paso]) => paso === 'confirmar');
  assert.equal(clics.length, 1);
  assert.equal(resultados.filter(recibo => recibo.reenvioBloqueado).length, 1);
  assert.equal(resultados.find(recibo => !recibo.reenvioBloqueado).estado, 'por_conciliar');
});

test('una respuesta incierta tras el clic queda pendiente de conciliación', async () => {
  const { vista, pasos } = partida();
  const original = vista.confirmarEnvio;
  vista.confirmarEnvio = async () => {
    await original();
    throw new Error('Vista interrumpida después del clic');
  };
  const borrador = await prepararTrasladoMilitar(vista, orden);
  const opciones = { ordenAutorizada: orden, diario: diarioDePrueba() };
  const recibo = await confirmarTrasladoMilitar(vista, borrador, opciones);
  assert.equal(recibo.estado, 'por_conciliar');
  assert.match(recibo.detalle, /interrumpida/);
  assert.equal((await confirmarTrasladoMilitar(vista, borrador, opciones)).reenvioBloqueado, true);
  assert.equal(pasos.filter(([paso]) => paso === 'confirmar').length, 1);
});

test('el icono de Atlas se reconoce por título y se teclean las cantidades antes de salir del campo', async () => {
  const pasos = [];
  const visible = { async waitFor() {}, async count() { return 1; } };
  const icono = { ...visible, titulo: 'Apostar tropas', async click() { pasos.push('Apostar tropas'); } };
  const noEncontrado = { ...visible, async count() { return 0; } };
  const candidato = () => ({
    coincidencia: null,
    or(otro) { this.coincidencia ??= otro.coincidencia; return this; },
    filter() { return this.coincidencia ?? noEncontrado; },
  });
  const panel = {
    ...visible,
    getByRole: candidato,
    locator(selector) {
      const resultado = candidato();
      if (selector.includes(`a[title="${icono.titulo}"]`)) resultado.coincidencia = icono;
      return resultado;
    },
  };
  const casilla = {
    ...visible,
    async press(tecla) { pasos.push(tecla); },
    async pressSequentially(valor) { pasos.push(valor); },
  };
  const vista = crearVistaTrasladoMilitar({ playwright: {} }, {
    ciudadEnMapa: () => ({ ...visible, async click() {} }),
    panelDeCiudad: () => panel,
    casilla: () => casilla,
  });
  await vista.abrirCiudadEnIsla(orden.destinoId);
  await vista.elegirEnvio('Enviar tropas', 'Apostar tropas');
  await vista.ponerCantidad('mortar', 12);
  assert.deepEqual(pasos, ['Apostar tropas', 'ControlOrMeta+a', '12', 'Tab']);
});
