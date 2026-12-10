import assert from 'node:assert/strict';
import test from 'node:test';
import {
  crearVistaInventarioMilitar, interpretarSeccionMilitar, leerInventarioMilitar,
} from '../plugin-src/skills/operativo-general/scripts/inventario-militar.mjs';

const cuenta = {
  account_id: 'atlas-prueba', servidor: 'https://s74-es.ikariam.gameforge.com', jugador: 'Jugador de prueba',
};
const ciudades = [
  { id: '6002', nombre: 'Marmoria', coordenadas: '20:33' },
  { id: '6054', nombre: 'Sulfuria', coordenadas: '18:30' },
];
const catalogo = {
  land: [{ id: 'hoplite', name: 'Hoplita' }, { id: 'swordsman', name: 'Espadachín' }],
  naval: [{ id: 'steam_ram', name: 'Barco-espolón de vapor' }],
};
const unidad = (nombre, cantidad) => ({ nombre, cantidad });
const marmoria = (nombre, cantidad) => ({ ciudadId: '6002', unidades: [unidad(nombre, cantidad)] });

test('el signo más abre el inventario general de tropas y barcos de la cuenta', async () => {
  const pasos = [];
  const vista = {
    async leerCuenta() { return { ...cuenta, ciudades }; },
    async abrirInventario() { pasos.push('+ militar'); },
    async leerSeccion(modo) {
      pasos.push(modo);
      return modo === 'tropas'
        ? { filas: [marmoria('Hoplita', '1.204'), { ciudad: '[18:30] Sulfuria', unidades: [unidad('Espadachin', 24)] }] }
        : { filas: [marmoria('Barco espolón de vapor', 5), { ciudadId: '6054', vaciaVerificada: true }] };
    },
  };
  let registrado;
  const resultado = await leerInventarioMilitar(vista, { cuenta, catalogo: { units: catalogo },
    registrar: async inventario => { registrado = inventario; } });
  assert.deepEqual(pasos, ['+ militar', 'tropas', 'barcos']);
  assert.equal(registrado, resultado);
  assert.deepEqual(resultado.secciones.tropas.totalesEnCiudades, { hoplite: 1204, swordsman: 24 });
  assert.deepEqual(resultado.secciones.barcos.totalesEnCiudades, { steam_ram: 5 });
  assert.equal(resultado.secciones.barcos.cobertura, 'completa');
});

test('una lectura parcial conserva el cero observado y marca las ciudades pendientes', () => {
  const filas = [
    { ciudadId: '6002', unidades: [unidad('Hoplita', 0), unidad('Espadachín', '—')] },
  ];
  const resultado = interpretarSeccionMilitar({ filas }, ciudades, catalogo.land, 'tropas');
  assert.deepEqual(resultado.ciudades[0].unidades, { hoplite: 0 });
  assert.deepEqual(resultado.ciudadesPendientes, ['6002', '6054']);
  assert.equal(resultado.incidencias[0].motivo, 'cantidad no acreditada');
  assert.equal(interpretarSeccionMilitar({ filas, guionEsCero: true }, ciudades, catalogo.land, 'tropas')
    .ciudades[0].unidades.swordsman, 0);
  assert.equal(interpretarSeccionMilitar(null, ciudades, catalogo.naval, 'barcos').cobertura, 'no_visible');
});

test('distingue ciudades con el mismo nombre por ID o coordenadas verificadas', () => {
  const propias = [...ciudades, { id: '107000', nombre: 'Marmoria', coordenadas: '21:33' }];
  const resultado = interpretarSeccionMilitar({ filas: [
    { ciudad: 'Marmoria', unidades: [unidad('Hoplita', 12)] },
    { ciudad: 'Marmoria [21:33]', unidades: [unidad('Hoplita', 32)] },
    marmoria('Hoplita', 10),
  ] }, propias, catalogo.land, 'tropas');
  assert.deepEqual(resultado.ciudades.map(({ id, unidades }) => [id, unidades.hoplite]), [['6002', 10], ['107000', 32]]);
  assert.deepEqual(resultado.ciudadesPendientes, ['6054']);
  assert.equal(resultado.incidencias.length, 1);
});

test('totales, producción y despliegues quedan fuera del recuento en guarnición', () => {
  const filas = [
    marmoria('Hoplita', 10),
    { ciudad: 'Total:', unidades: [unidad('Hoplita', 90)] },
    { ...marmoria('Hoplita', 60), clase: 'produccion' },
    { ...marmoria('Hoplita', 25), clase: 'ajena' },
    { ciudadId: '6054', vaciaVerificada: true },
  ];
  const desplegadas = { estado: 'en_transito', lugar: 'Sulfuria → Marmoria', referencia: 'mov-1',
    unidades: [unidad('Hoplita', 5)] };
  const resultado = interpretarSeccionMilitar({ filas, despliegues: [desplegadas, desplegadas] },
    ciudades, catalogo.land, 'tropas');
  assert.deepEqual(resultado.totalesEnCiudades, { hoplite: 10 });
  assert.deepEqual(resultado.despliegues[0].unidades, { hoplite: 5 });
  assert.equal(resultado.despliegues.length, 1);
  assert.equal(resultado.cobertura, 'completa');
});

test('las lecturas idénticas se deduplican y los conflictos quedan pendientes', () => {
  const original = marmoria('Hoplita', 10);
  const coinciden = interpretarSeccionMilitar({ filas: [original, original] }, ciudades, catalogo.land, 'tropas');
  assert.equal(coinciden.totalesEnCiudades.hoplite, 10);
  const discrepan = interpretarSeccionMilitar({ filas: [original, marmoria('Hoplita', 11)] }, ciudades, catalogo.land, 'tropas');
  assert.deepEqual(discrepan.totalesEnCiudades, {});
  assert.ok(discrepan.ciudadesPendientes.includes('6002'));
});

test('cantidades e identidades ambiguas quedan fuera del recuento', () => {
  const seccion = { filas: [{ ciudadId: '6002', unidades: [
    { id: 'hoplite', nombre: 'Espadachín', cantidad: 11 },
    unidad('Hoplita', '1.2'),
    unidad('Cañón misterioso', 2),
    unidad('Espadachín', 4),
  ] }] };
  const resultado = interpretarSeccionMilitar(seccion, ciudades, catalogo.land, 'tropas');
  assert.deepEqual(resultado.totalesEnCiudades, { swordsman: 4 });
  assert.equal(resultado.incidencias.length, 3);
  assert.equal(resultado.ciudades[0].completa, false);
});

test('un cambio de cuenta impide registrar una mezcla de inventarios', async () => {
  let lecturas = 0;
  let guardado = false;
  const vista = {
    async leerCuenta() {
      return { ...cuenta, ciudades, jugador: ++lecturas < 3 ? cuenta.jugador : 'Otra cuenta' };
    },
    async abrirInventario() {},
    async leerSeccion() { return { filas: [] }; },
  };
  await assert.rejects(leerInventarioMilitar(vista, { cuenta, catalogo, registrar: () => { guardado = true; } }),
    /otra cuenta o mundo/);
  assert.equal(guardado, false);
});

test('una sección naval interrumpida conserva las tropas ya observadas', async () => {
  const vista = {
    async leerCuenta() { return { ...cuenta, ciudades }; },
    async abrirInventario() {},
    async leerSeccion(modo) {
      if (modo === 'barcos') throw new Error('La sección naval no terminó de cargar');
      return { filas: [marmoria('Hoplita', 40)] };
    },
  };
  const resultado = await leerInventarioMilitar(vista, { cuenta, catalogo });
  assert.deepEqual(resultado.secciones.tropas.totalesEnCiudades, { hoplite: 40 });
  assert.equal(resultado.secciones.barcos.cobertura, 'no_visible');
  assert.match(resultado.secciones.barcos.incidencias[0].detalle, /no terminó de cargar/);
});

test('el adaptador Work lee encabezados con iconos y tablas en ambas orientaciones', async () => {
  const pasos = [];
  const localizador = (adicionales = {}) => ({ async waitFor() {}, async count() { return 1; }, ...adicionales });
  const celda = (texto, datos = {}) => ({ texto, combinada: false, ...datos });
  const tablas = {
    tropas: [
      [celda('Ciudad'), celda('', { etiquetas: ['Hoplita'] }), celda('Total')],
      [celda('Marmoria', { ciudadId: '6002' }), celda('30'), celda('30')],
      [celda('Sulfuria', { ciudadId: '6054' }), celda('20'), celda('20')],
      [celda('Total'), celda('50'), celda('50')],
    ],
    barcos: [
      [celda('Unidad'), celda('Marmoria', { ciudadId: '6002' }), celda('Sulfuria', { ciudadId: '6054' })],
      [celda('', { etiquetas: ['Barco-espolón de vapor'] }), celda('12'), celda('3')],
    ],
  };
  const vista = crearVistaInventarioMilitar({
    async url() { return cuenta.servidor; },
    playwright: { async evaluate() { return { servidor: new URL(cuenta.servidor).origin, jugador: cuenta.jugador, ciudades }; } },
  }, {
    masConsejeroMilitar: () => localizador({ async click() { pasos.push('+ militar'); } }),
    panelDeInventario: () => localizador(),
    seccion: (_, modo) => ({ orientacion: modo === 'tropas' ? 'ciudades_en_filas' : 'ciudades_en_columnas',
      tabla: localizador({ async evaluate() { return tablas[modo]; } }) }),
  });
  const resultado = await leerInventarioMilitar(vista, { cuenta, catalogo });
  assert.deepEqual(pasos, ['+ militar']);
  assert.equal(resultado.secciones.tropas.totalesEnCiudades.hoplite, 50);
  assert.deepEqual(resultado.secciones.barcos.ciudades.map(ciudad => ciudad.unidades.steam_ram), [12, 3]);
});
