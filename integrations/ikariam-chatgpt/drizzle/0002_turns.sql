CREATE TABLE `icariam_turn_actions` (
	`owner_id` text NOT NULL,
	`account_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`action_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`effect_key` text,
	`status` text NOT NULL,
	`payload` text NOT NULL,
	`receipt` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `account_id`, `turn_id`, `action_id`),
	FOREIGN KEY (`owner_id`,`account_id`,`turn_id`) REFERENCES `icariam_turns`(`owner_id`,`account_id`,`turn_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "turn_action_status" CHECK(status IN ('selected','manual_pending','dispatch_pending','issued','unknown','confirmed','failed_no_effect','cancelled_without_effect')),
	CONSTRAINT "turn_action_payload" CHECK(json_valid(payload)),
	CONSTRAINT "turn_action_receipt" CHECK(receipt IS NULL OR json_valid(receipt))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `turn_action_identity` ON `icariam_turn_actions` (`owner_id`,`account_id`,`idempotency_key`) WHERE status<>'cancelled_without_effect' OR json_type(payload,'$.attempt') IS NOT NULL OR json_type(payload,'$.history') IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `icariam_turn_pending` ON `icariam_turn_actions` (`owner_id`,`account_id`,`status`,`turn_id`,`action_id`);
--> statement-breakpoint
CREATE INDEX `icariam_turn_effect` ON `icariam_turn_actions` (`owner_id`,`account_id`,`effect_key`,`status`);
--> statement-breakpoint
CREATE TABLE `icariam_turn_guards` (
	`nonce` text PRIMARY KEY NOT NULL,
	`ok` integer NOT NULL,
	CONSTRAINT "turn_compare_and_swap" CHECK(ok=1)
);

--> statement-breakpoint
CREATE TABLE `icariam_module_states` (
	`owner_id` text NOT NULL,
	`account_id` text NOT NULL,
	`world` text NOT NULL,
	`module_id` text NOT NULL,
	`record_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `account_id`, `world`, `module_id`, `record_id`),
	CONSTRAINT "module_revision" CHECK(revision>0),
	CONSTRAINT "module_data" CHECK(json_valid(data)),
	CONSTRAINT "module_kind" CHECK(kind IN ('debugger_state','learning_case'))
);

--> statement-breakpoint
CREATE INDEX `icariam_module_review` ON `icariam_module_states` (`owner_id`,`account_id`,`world`,`kind`,`status`);
--> statement-breakpoint
CREATE TABLE `icariam_reservations` (
	`owner_id` text NOT NULL,
	`account_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`action_id` text NOT NULL,
	`resource` text NOT NULL,
	`quantity` real NOT NULL,
	`status` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `account_id`, `turn_id`, `action_id`, `resource`),
	FOREIGN KEY (`owner_id`,`account_id`,`turn_id`,`action_id`) REFERENCES `icariam_turn_actions`(`owner_id`,`account_id`,`turn_id`,`action_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "reservation_quantity" CHECK(quantity>0),
	CONSTRAINT "reservation_status" CHECK(status IN ('held','settled','released'))
);

--> statement-breakpoint
CREATE INDEX `icariam_reservations_active` ON `icariam_reservations` (`owner_id`,`account_id`,`status`,`resource`);
--> statement-breakpoint
CREATE TABLE `icariam_turn_control` (
	`owner_id` text NOT NULL,
	`account_id` text NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `account_id`)
);

--> statement-breakpoint
CREATE TABLE `icariam_turn_evidence` (
	`owner_id` text NOT NULL,
	`account_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`action_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`proof_key` text NOT NULL,
	`status` text NOT NULL,
	`evidence_ref` text NOT NULL,
	`observed_at` text NOT NULL,
	`milestone` text,
	PRIMARY KEY(`owner_id`, `account_id`, `turn_id`, `action_id`, `sequence`),
	FOREIGN KEY (`owner_id`,`account_id`,`turn_id`,`action_id`) REFERENCES `icariam_turn_actions`(`owner_id`,`account_id`,`turn_id`,`action_id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `icariam_turn_proof` ON `icariam_turn_evidence` (`owner_id`,`account_id`,`turn_id`,`action_id`,`proof_key`);
--> statement-breakpoint
CREATE TABLE `icariam_turns` (
	`owner_id` text NOT NULL,
	`account_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`world` text NOT NULL,
	`turn_kind` text,
	`status` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`snapshot` text,
	`decision` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `account_id`, `turn_id`),
	CONSTRAINT "turn_kind" CHECK(turn_kind IS NULL OR turn_kind IN ('interactive_turns','scheduled_turns')),
	CONSTRAINT "turn_status" CHECK(status IN ('open','arbitrated','awaiting_execution','partial','reconciled')),
	CONSTRAINT "turn_revision" CHECK(revision>0),
	CONSTRAINT "turn_snapshot" CHECK(snapshot IS NULL OR json_valid(snapshot)),
	CONSTRAINT "turn_decision" CHECK(decision IS NULL OR json_valid(decision))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `icariam_turn_running` ON `icariam_turns` (`owner_id`,`account_id`) WHERE status IN ('open','arbitrated','awaiting_execution');
