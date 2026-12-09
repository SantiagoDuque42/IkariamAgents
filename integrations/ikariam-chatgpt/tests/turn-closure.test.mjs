import assert from 'node:assert/strict';
import test from 'node:test';
import { calcularCupo, planificarLoteCultural } from '../plugin-src/skills/operativo-diplomat-cultural/scripts/tratados-culturales.mjs';
import { pronosticarCierre } from '../plugin-src/skills/operativo-simulador/scripts/ventanas-cierre.mjs';

const asOf = '2026-12-05T12:00:00+01:00';
const scope = { account_id: 'cuenta-de-prueba', world: 's74-es' };
const candidates = Array.from({ length: 31 }, (_, index) => ({
  alias: 'Jugador ' + (index + 1), ciudad: { nombre: 'Ciudad ' + (index + 1), x: 40, y: 80 },
}));
const note = {
  ...scope, module_id: 'operativo-diplomat-cultural',
  envio_por_turno: {
    enabled: true,
    authorization: {
      reference: 'acuerdo-de-prueba', observed_at: asOf, subject: 'Ofrecer tratado cultural',
      template: 'Hola {{JUGADOR}}', remitente: { alias: 'Remitente' }, candidates,
    },
  },
};

test('DIPLOMAT acumula hasta diez solicitudes por turno y descuenta los acuerdos vigentes', () => {
  const sent = new Set();
  const expectedOffers = [10, 10, 1, 0];
  for (let turn = 1; turn <= 4; turn++) {
    const result = planificarLoteCultural({
      ...scope, cycle_id: 'turno-' + turn, nota: note, registro: null,
      contactos: candidates.map(candidate => ({ ...candidate,
        estado: sent.has(candidate.alias) ? 'Solicitud enviada' : 'Pendiente de contactar',
      })),
      cupo: { nivelesMuseos: [15, 19, 10], acuerdosVigentes: 23, ofertasPendientes: sent.size, source_ref: 'Museo de prueba' },
    });
    assert.equal(result.ofertas.length, expectedOffers[turn - 1]);
    for (const offer of result.ofertas) sent.add(offer.borrador.destinatario.alias);
  }
  assert.equal(sent.size, 21);
});

test('El cupo conserva envíos por conciliar y respeta el tope visible del juego', () => {
  assert.equal(calcularCupo({
    total: 54, acuerdosVigentes: 22, ofertasPendientes: 25, enviosPorConciliarNoContados: 1,
    nuevasOfertasDisponibles: 4, source_ref: 'Museo de prueba',
  }), 3);
  assert.equal(calcularCupo({ libres: 9, ofertasPendientes: 5, source_ref: 'Registro antiguo' }), 4);
  assert.equal(calcularCupo({ total: 54, ofertasPendientes: 5, source_ref: 'Lectura parcial' }), null);
});

test('Aceptar una solicitud mantiene su plaza ocupada y su rechazo la libera', () => {
  const cupo = { sumaNivelesMuseos: 46, source_ref: 'Museo de prueba' };
  assert.equal(calcularCupo({ ...cupo, acuerdosVigentes: 40, ofertasPendientes: 5 }), 1);
  assert.equal(calcularCupo({ ...cupo, acuerdosVigentes: 41, ofertasPendientes: 4 }), 1);
  assert.equal(calcularCupo({ ...cupo, acuerdosVigentes: 40, ofertasPendientes: 4 }), 2);
});

const check = { observed_at: asOf, source_ref: 'Panel de prueba' };
const windowAt = (available_at, precision = 'minute') => ({
  available_at, precision, source_ref: 'Reloj de prueba',
});

test('SIMULADOR entrega el retorno pirata y la primera ventana identificada del Teatro', () => {
  const result = pronosticarCierre({ ...scope, cycle_id: 'turno-1', as_of: asOf, checks: {
    piracy: { ...check, status: 'running', windows: [windowAt('2026-12-05T12:53:00+01:00', 'second')] },
    projection_theater: { ...check, status: 'waiting', windows: [
      windowAt('2026-12-05T14:00:00+01:00'),
      { remaining_seconds: 90 * 60, precision: 'minute', source_ref: 'Reloj del Teatro' },
    ] },
  } });
  assert.deepEqual(result.milestones.map(item => [item.tipo, item.en]), [
    ['retorno_pirata', '2026-12-05T12:53:00+01:00'],
    ['teatro_proyeccion', '2026-12-05T12:30:00.000Z'],
  ]);
});

test('SIMULADOR registra un bloqueo y una reproducción incierta sin adelantar un nuevo intento', () => {
  const result = pronosticarCierre({ ...scope, cycle_id: 'turno-2', as_of: asOf, checks: {
    piracy: { ...check, status: 'blocked_security_check', windows: [windowAt('2026-12-05T12:53:00+01:00')] },
    projection_theater: { ...check, status: 'unconfirmed' },
  } });
  assert.deepEqual(result.milestones, []);
  assert.equal(result.checks.piracy.status, 'blocked_security_check');
  assert.equal(result.checks.projection_theater.status, 'unconfirmed');
});
