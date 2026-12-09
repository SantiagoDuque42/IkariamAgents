import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiplomacyOverview, rankOtherAlliances, readEmbassy } from '../outputs/service-test.mjs';
import { leerEmbajada } from '../plugin-src/skills/operativo-diplomat/scripts/leer-embajada.mjs';

const timestamp = '2026-12-04T13:00:00Z';
const account = { record_id: 'atlas-test', data: { alias: 'Mi cuenta', world: 'Atlas', server_settings: { server_code: 's74-es' } } };
const capital = { account_id: account.record_id, record_id: '123', data: {
  capital: true, name: 'Capital', coordinates: { x: 44, y: 89 }, buildings: { embajada: 15 },
} };
const note = (record_id, body) => ({
  record_id, kind: 'note', account_id: account.record_id, data: { content: JSON.stringify(body) },
});
const census = (tag, islands) => ({ tag, islands, rankedMembers: 1, mapMembers: 1, points: 400 });

test('Alianzas ordena por la distancia a cualquier ciudad aliada y mantiene los pactos en su ámbito', () => {
  const agreement = (id, tag, status) => ({
    id, status, type: 'peace', counterparty: { alliance_tag: tag, alliance_name: 'Alianza ' + tag },
    scope: { kind: 'alliance_tag', value: tag }, starts_at: timestamp, ends_at: null,
    evidence: { kind: 'game', reference: 'Recibo', observed_at: timestamp },
  });
  const entries = [
    note('ops-diplomat-roster-v1', { world: 's74-es', tag: 'S0N', name: 'Spoon' }),
    note('ops-module-diplomat-v1', {
      world: 's74-es', agreements: [
        agreement('valid', 'Shared', 'confirmed'),
        agreement('unverified', 'Remote', 'proposed'),
        agreement('without-geo', 'Unknown', 'confirmed'),
      ],
      threads: [{ counterparty: { player_alias: 'Un aliado externo', alliance_tag: 'Far' },
        state: 'sent', last_contact_at: timestamp }],
    }),
  ];
  const diplomacy = buildDiplomacyOverview({ account, cities: [capital], entries }, Date.parse(timestamp));
  const { ranked, homeIslands } = rankOtherAlliances({ ownTag: diplomacy.tag, cities: [capital],
    connections: diplomacy.allianceConnections, alliances: [
      census('Far', [[46, 89, 2]]),
      census('s0n', [[32, 83, 1], [34, 86, 2]]),
      census('Shared', [[34, 86, 2], [33, 84, 1]]),
      census('Remote', [[32, 84, 2]]),
    ],
  });
  assert.equal(homeIslands, 3);
  assert.deepEqual(ranked.map((row) => row.tag), ['Shared', 'Remote', 'Far', 'Unknown']);
  const [shared, near, far, unlocated] = ranked;
  assert.deepEqual(shared.shared, [{ x: 34, y: 86 }]);
  assert.equal(shared.observedCities, 3);
  assert.equal(shared.name, 'Alianza Shared');
  assert.deepEqual(shared.ties.map(({ label, player }) => [label, player]), [['Tratado de paz', null]]);
  assert.deepEqual(near.nearest.origin, { x: 32, y: 83 });
  assert.deepEqual(near.ties, []);
  assert.equal(far.ties[0].player, 'Un aliado externo');
  assert.equal(unlocated.nearest, null);
});

test('Embajada recorre consultas, conserva un panel previo si falla y guarda bajo la revisión leída', async () => {
  const cuenta = { account_id: account.record_id, world: 's74-es',
    servidor: 'https://s74-es.ikariam.gameforge.com', jugador: 'Mi cuenta', capital: { id: '123', nombre: 'Capital' } };
  let current = '99';
  let saved;
  const visited = [];
  const vista = {
    leerContexto: () => ({ servidor: cuenta.servidor, jugador: cuenta.jugador, propias: ['123', '99'], ciudadId: current }),
    seleccionarCiudad(id) { visited.push(id); current = id; },
    abrirEmbajada() { visited.push('embajada'); },
    leerMenu: () => [
      { label: 'Transferir puntos de diplomacia' }, { label: 'Lista de miembros' }, { label: 'Tratados vigentes' },
      { label: 'Buscar alianzas', enabled: false }, { label: 'Nuevo control' },
    ],
    leerResumen: () => ({ fields: [{ label: 'Puntos de diplomacia disponibles', value: '17' }] }),
    leerSeccion(option) {
      visited.push(option.section);
      if (option.section === 'tratados') throw new Error('No se muestra el panel');
      return { tables: [{ rows: [['Jugador', 'Cargo'], ['Mi cuenta', 'Miembro']] }] };
    },
  };
  const old = { account_id: account.record_id, world: 's74-es', city_id: '123', observed_at: timestamp, sections: [
    { section: 'tratados', label: 'Tratados vigentes', observed_at: timestamp, lines: ['Pacto verificado anteriormente'] },
  ] };
  const result = await leerEmbajada(vista, { cuenta, previa: old, revision: 3, registrar: (args) => { saved = args; } });
  assert.deepEqual(visited, ['123', 'embajada', 'miembros', 'tratados']);
  assert.deepEqual(result.options.map((option) => option.kind), ['gestion', 'consulta', 'consulta', 'consulta', 'pendiente']);
  assert.deepEqual(result.issues.map((issue) => issue.label), ['Tratados vigentes']);
  assert.equal(saved.expected_revision, 3);
  assert.equal(saved.entry_id, 'ops-diplomat-embassy-v1');
  const entries = [note(saved.entry_id, JSON.parse(saved.data.content))];
  const view = readEmbassy({ account, cities: [capital], entries });
  assert.equal(view.level, 15);
  assert.equal(view.reading.sections.find((panel) => panel.label === 'Tratados vigentes').at, timestamp);
  assert.equal(readEmbassy({ account, cities: [{ ...capital, record_id: '999' }], entries }).reading, null);
  const differentServer = { ...account, data: { server_settings: { server_code: 's99-es' } } };
  assert.equal(readEmbassy({ account: differentServer, cities: [capital], entries }).reading, null);
  const wrongWorld = { ...vista, leerContexto: () => ({ servidor: 'https://s99-es.ikariam.gameforge.com' }) };
  await assert.rejects( () => leerEmbajada(wrongWorld, { cuenta }), /no corresponde/);
  assert.equal(visited.length, 4);
});
