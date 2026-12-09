import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, primaryKey, index } from "drizzle-orm/sqlite-core";
export const records = sqliteTable("icariam_records", {
  ownerId: text("owner_id").notNull(),
  accountId: text("account_id").notNull(),
  kind: text("kind").notNull(),
  recordId: text("record_id").notNull(),
  data: text("data").notNull(),
  status: text("status").generatedAlwaysAs(sql`json_extract(data, '$.status')`, { mode: "virtual" }),
  tradePartner: text("trade_partner").generatedAlwaysAs(sql`CASE WHEN kind='trade' AND json_valid(json_extract(data,'$.content')) THEN json_extract(json_extract(data,'$.content'),'$.partner.key') END`, { mode: "virtual" }),
  revision: integer("revision").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, t => [
  primaryKey({columns:[t.ownerId,t.accountId,t.kind,t.recordId]}),
  index("icariam_record_status").on(t.ownerId, t.accountId, t.status, t.kind, t.recordId),
  index("icariam_record_updated").on(t.ownerId, t.accountId, sql`updated_at DESC`, t.kind, t.recordId),
  index("icariam_trade_partner").on(t.ownerId, t.accountId, t.tradePartner).where(sql`kind='trade'`),
]);
export const history = sqliteTable("icariam_history", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  accountId: text("account_id").notNull(),
  kind: text("kind").notNull(),
  recordId: text("record_id").notNull(),
  revision: integer("revision").notNull(),
  data: text("data").notNull(),
  savedAt: text("saved_at").notNull(),
  retentionEligible: integer("retention_eligible").notNull().default(0),
}, t => [
  index("icariam_history_revisions").on(t.ownerId, t.accountId, t.kind, t.recordId, sql`revision DESC`),
]);

export * from './turn-schema';
