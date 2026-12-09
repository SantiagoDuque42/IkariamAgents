ALTER TABLE icariam_records ADD COLUMN status TEXT GENERATED ALWAYS AS (json_extract(data, '$.status')) VIRTUAL;
--> statement-breakpoint
CREATE INDEX icariam_record_status ON icariam_records(owner_id, account_id, status, kind, record_id);
--> statement-breakpoint
CREATE INDEX icariam_record_updated ON icariam_records(owner_id, account_id, updated_at DESC, kind, record_id);
--> statement-breakpoint
ALTER TABLE icariam_records ADD COLUMN trade_partner TEXT GENERATED ALWAYS AS (CASE WHEN kind='trade' AND json_valid(json_extract(data,'$.content')) THEN json_extract(json_extract(data,'$.content'),'$.partner.key') END) VIRTUAL;
--> statement-breakpoint
CREATE INDEX icariam_trade_partner ON icariam_records(owner_id, account_id, trade_partner) WHERE kind='trade';
--> statement-breakpoint
ALTER TABLE icariam_history ADD COLUMN retention_eligible INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX icariam_history_revisions ON icariam_history(owner_id, account_id, kind, record_id, revision DESC);
