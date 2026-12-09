import { readFileSync } from 'node:fs';

/** Apply every Drizzle migration in journal order, as a fresh D1 database would receive them. */
export function applyMigrations(sql) {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
  for (const { tag } of [...journal.entries].sort((a, b) => a.idx - b.idx)) {
    const text = readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), 'utf8');
    for (const statement of text.split('--> statement-breakpoint')) if (statement.trim()) sql.exec(statement);
  }
}
