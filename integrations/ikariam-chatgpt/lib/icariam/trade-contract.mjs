import { z } from 'zod';

const recordId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const identity = z.string().trim().min(1).max(220);
const channel = z.enum(['shop', 'barter']);
const quantity = z.number().int().min(1).max(1e12);
const gold = quantity.nullable().optional();
const cargo = z.object({
  wood: quantity.optional(),
  wine: quantity.optional(),
  marble: quantity.optional(),
  crystal: quantity.optional(),
  sulfur: quantity.optional(),
}).strict();
const revision = z.number().int().min(1).max(1e9);
const date = z.string().datetime({ offset: true })
  .refine((value) => Date.parse(value) <= Date.now() + 300_000, 'La fecha del movimiento no puede estar en el futuro.');

export const tradeQuery = z.object({
  account_id: recordId,
  view: z.enum(['ledger', 'directory', 'requests', 'resources']).default('ledger'),
  player_key: identity.optional(),
  search: z.string().trim().max(100).optional(),
  allies_only: z.boolean().optional(),
  channel: channel.optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(50).optional(),
}).strict();

export const tradeWrite = z.object({
  account_id: recordId,
  action: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('plan'),
      intent_id: z.string().uuid(),
      channel,
      player_key: identity,
      partner_city_key: identity,
      own_city_id: recordId,
      outgoing: cargo,
      incoming: cargo,
      gold,
      notes: z.string().trim().max(500).optional(),
    }).strict(),
    z.object({
      type: z.literal('cancel'),
      plan_id: recordId,
      expected_revision: revision,
    }).strict(),
    z.object({
      type: z.literal('receipt'),
      channel,
      player_key: identity,
      partner_city_key: identity.nullable().optional(),
      own_city_id: recordId.nullable().optional(),
      plan_id: recordId.nullable().optional(),
      direction: z.enum(['outgoing', 'incoming']),
      cargo: cargo.refine((value) => Object.keys(value).length > 0, 'Indica al menos un recurso.'),
      gold,
      state: z.enum(['in_transit', 'confirmed']),
      occurred_at: date,
      reference: z.string().trim().min(1).max(100),
      evidence: z.string().trim().min(1).max(500),
      expected_revision: revision.optional(),
    }).strict(),
    z.object({
      type: z.literal('request_player'),
      name: z.string().trim().min(2).max(100),
    }).strict(),
  ]),
}).strict();
