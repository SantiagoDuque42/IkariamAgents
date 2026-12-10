import assert from 'node:assert/strict';
import test from 'node:test';
import catalogo from '../data/combat-units.json' with { type: 'json' };
import { draftBarbarianCampaign, evaluateBarbarianCampaign } from '../lib/icariam/barbarian-campaign.mjs';
import { barbarianVillage } from '../lib/icariam/barbarian-expedition.mjs';
import { calcularReservaLocalBarbara, planificarTurnoBarbaros, prepararAccionBarbaros } from '../plugin-src/skills/operativo-general/scripts/campana-barbaros.mjs';
import { planificarFarmeoBarbaros } from '../plugin-src/skills/operativo-general/scripts/farmeo-barbaros.mjs';
import { simulateCombat } from '../lib/icariam/combat.mjs';

const cuenta = { account_id: 'atlas-prueba', jugador: 'Jugador de prueba', servidor: 'https://s74-es.ikariam.gameforge.com' };
const ciudades = [
  { id: '6002', nombre: 'Marmoria', coordenadas: '20:33' },
  { id: '6056', nombre: 'Novaria', coordenadas: '19:30' },
  { id: '6054', nombre: 'Sulfuria', coordenadas: '18:30' },
  { id: '6049', nombre: 'Vinaria', coordenadas: '20:31' },
];
const marmoria = { id: 'farmeo-barbaros-marmoria', islandKey: '20:33', baseCityId: '6002', status: 'active',
  targetLevel: 50, allowPartial: true, ...draftBarbarianCampaign('farmeo-barbaros-marmoria', null, 50) };
const novaria = { ...marmoria, id: 'farmeo-barbaros-43-90', islandKey: '19:30', baseCityId: '6056' };
const fuerza = { 'steam-giant': 25, mortar: 12, 'sulphur-carabineer': 21, bombardier: 5, swordsman: 60 };
const espacio = { wood: 20000, wine: 20000, marble: 20000, crystal: 20000, sulfur: 20000 };

function aldea(campana, nivel = 1) {
  const aldea = barbarianVillage(nivel);
  return { nivel, atacable: true, coords: campana.islandKey, servidor: cuenta.servidor, cuenta: cuenta.jugador,
    observadoEn: new Date().toISOString(),
    guarnicion: { tropas: aldea.army, muralla: aldea.wallLevel, pendientes: [] },
    botin: { madera: aldea.loot.wood, vino: aldea.loot.wine, marmol: aldea.loot.marble,
      cristal: aldea.loot.crystal, azufre: aldea.loot.sulfur },
  };
}

function estadoDePrueba({ campanas = [marmoria], movimientos = [] } = {}) {
  const actuales = new Map(campanas.map(campana => [campana.islandKey, campana]));
  const inventario = { '6002': {}, '6056': {}, '6054': fuerza, '6049': { ...fuerza, 'steam-giant': 30 } };
  const pasos = [];
  let nivel = 1;
  return {
    inventario, actuales, pasos, fijarNivel(nuevo) { nivel = nuevo; },
    opciones: {
      cuenta, catalogo, campanas, movimientos, basesProtegidas: ['6054'],
      reservasPorCiudad: { '6002': {}, '6056': {}, '6049': { 'steam-giant': 5 }, '6054': {} },
      vistaInventario: {
        async leerCuenta() { return { ...cuenta, ciudades }; },
        async abrirInventario() { pasos.push('inventario'); },
        async leerSeccion(modo) {
          return modo === 'tropas' ? { filas: Object.entries(inventario).map(([ciudadId, unidades]) => ({
            ciudadId, vaciaVerificada: true,
            unidades: Object.entries(unidades).map(([id, cantidad]) => ({ id, cantidad })),
          })) } : null;
        },
      },
      async leerAldea(campana) { pasos.push(campana.islandKey); return aldea(campana, nivel); },
      async datosDeTurno() { return { available_ships: 148, fleet_total: 148, warehouse_space: espacio }; },
      async evaluar({ island_key, observation }) {
        const campaign = evaluateBarbarianCampaign(actuales.get(island_key), observation);
        actuales.set(island_key, campaign);
        return { campaign };
      },
    },
  };
}

test('Marmoria planifica el lote desde tropas AFK, espera su llegada y repite el saqueo en el siguiente nivel', async () => {
  const f = estadoDePrueba();
  const [inicio] = (await planificarTurnoBarbaros(f.opciones)).planes;
  assert.deepEqual(f.pasos, ['inventario', '20:33']);
  const [traslado] = inicio.transferencias;
  assert.equal(traslado.orden.origenId, '6049');
  assert.equal(traslado.orden.destinoId, '6002');
  assert.deepEqual(traslado.orden.unidades, fuerza);
  assert.equal(inicio.saqueo, null);

  f.inventario['6049'] = { 'steam-giant': 5 };
  const movimiento = { campanaId: marmoria.id, origenId: '6049', destinoId: '6002',
    estado: 'en_transito', referencia: 'mov-1', tropas: fuerza };
  const [enCamino] = (await planificarTurnoBarbaros({ ...f.opciones, movimientos: [movimiento, movimiento] })).planes;
  assert.deepEqual(f.actuales.get('20:33').incoming, fuerza);
  assert.deepEqual(enCamino.transferencias, []);
  assert.equal(enCamino.saqueo, null);

  f.inventario['6002'] = fuerza;
  const [listo] = (await planificarTurnoBarbaros(f.opciones)).planes;
  assert.equal(listo.saqueo.nivel, 1);
  assert.equal(listo.saqueo.baseCityId, '6002');
  assert.equal(f.actuales.get('20:33').raid.readyThrough, 10);
  const [pendiente] = (await planificarTurnoBarbaros({ ...f.opciones, saqueosPendientes: [marmoria.id] })).planes;
  assert.equal(pendiente.saqueo, null);
  f.fijarNivel(2);
  const [siguiente] = (await planificarTurnoBarbaros(f.opciones)).planes;
  assert.equal(siguiente.saqueo.nivel, 2);
});

test('Novaria usa el mismo inventario sin volver a ofrecer las tropas reservadas para Marmoria', async () => {
  const f = estadoDePrueba({ campanas: [marmoria, novaria] });
  const { planes } = await planificarTurnoBarbaros(f.opciones);
  assert.deepEqual(f.pasos, ['inventario', '20:33', '19:30']);
  assert.equal(planes[0].transferencias.length, 1);
  assert.deepEqual(planes[1].transferencias, []);
  assert.equal(planes[1].saqueo, null);
  const g = estadoDePrueba({ campanas: [novaria] });
  const [soloMdma] = (await planificarTurnoBarbaros(g.opciones)).planes;
  assert.equal(soloMdma.transferencias[0].orden.destinoId, '6056');
});

test('un traslado incierto se reserva una sola vez y no se usa como prueba de llegada', async () => {
  const f = estadoDePrueba();
  const movimiento = { campanaId: marmoria.id, origenId: '6049', destinoId: '6002',
    estado: 'por_conciliar', referencia: 'intento-1', tropas: fuerza };
  const [pendiente] = (await planificarTurnoBarbaros({ ...f.opciones, movimientos: [movimiento, movimiento] })).planes;
  assert.deepEqual(pendiente.transferencias, []);
  assert.deepEqual(f.actuales.get('20:33').incoming, {});
  assert.equal(pendiente.saqueo, null);
});

test('un intento incierto impide repetir el mismo refuerzo desde otro donante', async () => {
  const f = estadoDePrueba();
  const movimiento = { campanaId: marmoria.id, origenId: '6049', destinoId: '6002',
    estado: 'por_conciliar', referencia: 'intento-1', tropas: fuerza };
  const [pendiente] = (await planificarTurnoBarbaros({ ...f.opciones, movimientos: [movimiento],
    guarnicionesLocales: { '6054': { tropas: { hoplite: 5 }, referencia: 'Guarnición observada' } },
  })).planes;
  assert.deepEqual(pendiente.transferencias, []);
  assert.deepEqual(pendiente.tropasPorConciliar, fuerza);
  assert.deepEqual(f.actuales.get('20:33').incoming, {});
});

test('el lote de campaña se prepara con el script de traslado tras cotejar su vigencia', async () => {
  const f = estadoDePrueba();
  const [plan] = (await planificarTurnoBarbaros(f.opciones)).planes;
  const [propuesta] = plan.transferencias;
  const campanaVigente = f.actuales.get('20:33');
  let ciudadId, islaId, abierta;
  const campos = Object.entries(f.inventario['6049']).map(([id, disponible]) => ({ id, control: id, disponible, cantidad: 0 }));
  const pasos = [];
  const vistaTraslado = {
    async leerContexto() { return { ...cuenta, ciudadId, islaId, propias: ciudades.map(ciudad => ciudad.id) }; },
    async seleccionarCiudad(id) { ciudadId = id; pasos.push(id); },
    async verIsla() { islaId = '4060'; pasos.push('Ver isla'); },
    async abrirCiudadEnIsla(id) { pasos.push(id); },
    async elegirEnvio(accion) { abierta = true; pasos.push(accion); },
    async leerFormulario() { return abierta ? { tipo: 'tropas', origenId: '6049', destinoId: '6002',
      campos: structuredClone(campos), mercantesNecesarios: 2, mercantesLibres: 5 } : null; },
    async ponerCantidad(control, cantidad) { campos.find(campo => campo.control === control).cantidad = cantidad; },
  };
  await assert.rejects(prepararAccionBarbaros(propuesta, { vistaTraslado, idAccion: 'lote-1',
    campanaVigente: { ...campanaVigente, order: null } }), /refuerzos pendientes/);
  const borrador = await prepararAccionBarbaros(propuesta, { vistaTraslado, idAccion: 'lote-1', campanaVigente });
  assert.equal(borrador.estado, 'borrador');
  assert.deepEqual(pasos, ['6002', 'Ver isla', '6049', '6002', 'Enviar tropas']);
});

test('Sulfuria conserva la guarnición y puede ceder el lote inicial a Marmoria', async () => {
  const f = estadoDePrueba();
  f.inventario['6049'] = {};
  f.inventario['6054'] = { 'steam-giant': 335, mortar: 28, 'sulphur-carabineer': 133, bombardier: 24, swordsman: 300 };
  const minimo = { 'steam-giant': 310, mortar: 16, 'sulphur-carabineer': 112, bombardier: 19, swordsman: 240 };
  const cesionesAutorizadas = [{ origenId: '6054', destinoId: '6002', hastaNivel: 10,
    unidades: fuerza, minimoEnOrigen: minimo, referencia: 'Instrucción de Mario y corte de inventario' }];
  const [conCesion] = (await planificarTurnoBarbaros({ ...f.opciones, cesionesAutorizadas })).planes;
  assert.equal(conCesion.transferencias[0].orden.origenId, '6054');
  assert.deepEqual(conCesion.transferencias[0].orden.unidades, fuerza);
  assert.deepEqual(conCesion.transferencias[0].unidadesReservadas, minimo);
  f.inventario['6054'].mortar = 20;
  const [parcial] = (await planificarTurnoBarbaros({ ...f.opciones, cesionesAutorizadas })).planes;
  assert.equal(parcial.transferencias[0].orden.unidades.mortar, 4);
  assert.deepEqual(parcial.faltantes, { mortar: 8 });
  assert.equal(parcial.saqueo, null);
});

test('una guarnición calculada permite donar el excedente de cualquier base protegida', async () => {
  const f = estadoDePrueba();
  f.inventario['6049'] = {};
  f.inventario['6054'] = { ...fuerza, mortar: 28, swordsman: 100 };
  const [plan] = (await planificarTurnoBarbaros({ ...f.opciones, guarnicionesLocales: {
    '6054': { tropas: { mortar: 16, swordsman: 70 }, referencia: 'Simulación de la aldea local' },
  } })).planes;
  assert.equal(plan.transferencias[0].orden.unidades.mortar, 12);
  assert.equal(plan.transferencias[0].orden.unidades.swordsman, 30);
  assert.deepEqual(plan.faltantes, { swordsman: 30 });
});

test('la reserva local usa la artillería para la muralla y cuenta con espadachines en los flancos', async () => {
  const pueblo = { ...aldea(marmoria, 10), materiales: 3000 };
  const base = { pueblo, catalogo: catalogo.land, referencia: 'Vista del pueblo y simulación',
    simularBatalla: opciones => simulateCombat({ ...opciones, units: catalogo.land }) };
  const sinFlancos = await calcularReservaLocalBarbara({ ...base, disponibles: { ...fuerza, swordsman: 0 } });
  assert.equal(sinFlancos.estado, 'ejercito_insuficiente');
  const conFlancos = await calcularReservaLocalBarbara({ ...base, disponibles: fuerza });
  assert.equal(conFlancos.estado, 'calculada');
  assert.equal(conFlancos.tropas.swordsman, 60);
  assert.ok(conFlancos.tropas.mortar > 0);
  const sinMuralla = await calcularReservaLocalBarbara({
    ...base, pueblo: { ...aldea(marmoria), materiales: 500 }, disponibles: fuerza,
  });
  assert.equal(sinMuralla.estado, 'calculada');
  assert.ok(!sinMuralla.tropas.mortar);
});

test('el preparador de Sulfuria puede limitar las tropas a lo asignado en una campaña', async () => {
  const pueblo = { ...aldea(marmoria), materiales: 400 };
  const ficha = { mercantes: 5, unidades: [
    { nombre: 'Hoplita', id: 'cargo_army_1', disponible: 500 },
    { nombre: 'Gigante a vapor', id: 'cargo_army_2', disponible: 500 },
  ] };
  const plan = await planificarFarmeoBarbaros(pueblo, ficha, { catalogo: catalogo.land,
    tropasAsignadas: { hoplite: 5 },
    simularBatalla: opciones => simulateCombat({ ...opciones, units: catalogo.land }),
  });
  assert.equal(plan.estado, 'planificado');
  assert.ok(plan.tropas.hoplite <= 5 && plan.tropas.hoplite > 0);
  assert.deepEqual(Object.keys(plan.tropas), ['hoplite']);
});
