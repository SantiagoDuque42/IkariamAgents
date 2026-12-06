import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiplomacyOverview } from '../outputs/service-test.mjs';

test('Diplomacia ordena a los aliados y distingue el seguimiento de los acuerdos en vigor', () => {
  const now = '2026-12-04T13:00:00Z';
  const earlier = '2026-11-25T18:00:00Z';
  const account = { record_id: 'atlas-test', data: { alias: 'Mi cuenta', world: 'Atlas', server_settings: { server_code: 's74-es' } } };
  const note = (record_id, body) => ({
    record_id, kind: 'note', account_id: account.record_id, data: { content: JSON.stringify(body) },
  });
  const agreement = (id, type, name, changes = {}) => ({
    id, type, status: 'confirmed', counterparty: name, scope: { kind: 'player_alias', value: name },
    starts_at: earlier, ends_at: null, evidence: { kind: 'game', reference: 'Comprobante', observed_at: earlier },
    ...changes,
  });
  const entries = [
    note('ops-module-diplomat-v1', {
      world: 'Atlas', config: { alliance: 'EJEMPLO' },
      agreements: [
        agreement('valid', 'garrison', 'Contacto militar', { scope: { kind: 'city_id', value: '723' } }),
        agreement('expired', 'trade', 'Vencido', { ends_at: now }),
        agreement('invalid-proof', 'peace', 'Por comprobar', { evidence: { kind: 'draft' } }),
        agreement('museum', 'cultural', 'Socio cultural'),
      ],
      threads: [{ id: 'open', counterparty: 'Contacto abierto', state: 'sent', last_contact_at: earlier }],
    }),
    note('ops-diplomat-roster-v1', { world: 's74-es', name: 'Spoon', tag: 'S0N', observed_at: now, members: [
      { alias: 'Mi cuenta', alliance_tag: 'S0N', points: 90000 },
      { alias: 'Ally B', alliance_tag: 'S0N', points: 300 },
      { alias: 'Ally A', alliance_tag: 'S0N', points: 400 },
      { alias: 'Ally C', alliance_tag: 'S0N' },
      { alias: 'Ajeno', alliance_tag: 'EJEMPLO', points: 500 },
    ] }),
    note('ops-diplomat-cultural-v1', { world: 's74-es', contacts: [
      { alias: 'Candidato', order: 2, status: 'Pendiente de contactar' },
      { alias: 'Socio cultural', order: 1, status: 'Aceptado' },
      { alias: 'Aceptado en hoja', order: 3, status: 'Aceptado' },
    ] }),
  ];
  const city = { record_id: 'city', data: { name: 'Marmoria', buildings: { museo: 5 } } };
  const result = buildDiplomacyOverview({ account, cities: [city], entries }, Date.parse(now));
  assert.equal(result.tag, 'S0N');
  assert.deepEqual(result.allies.map(x => x.name), ['Ally A', 'Ally B', 'Ally C']);
  assert.equal(result.allies[2].points, null);
  assert.deepEqual(result.relationships.map(x => x.name), ['Contacto abierto', 'Contacto militar', 'Socio cultural']);
  assert.equal(result.contracts.find(x => x.id === 'valid').scope, 'Ciudad 723');
  assert.equal(result.contracts.find(x => x.id === 'expired').state, 'expired');
  assert.equal(result.contracts.find(x => x.id === 'invalid-proof').state, 'review');
  assert.equal(result.activeCultural.length, 1);
  assert.deepEqual(result.candidates.map(x => x.status), ['Pendiente de contactar', 'Aceptación por comprobar']);
  assert.equal(result.museums[0].level, 5);
  assert.equal(buildDiplomacyOverview({ account: { ...account, record_id: 'other' }, cities: [], entries }).allies.length, 0);
});
