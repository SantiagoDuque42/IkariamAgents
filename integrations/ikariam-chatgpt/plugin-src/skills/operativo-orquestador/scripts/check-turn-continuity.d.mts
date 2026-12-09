export const continuityProtocol: string;
type Input = { occurrenceAt?: unknown; openedAt?: unknown; closedAt?: unknown; closeEvidence?: unknown;
  access?: unknown; policyRevision?: unknown; journal?: { status?: unknown; ref?: unknown; observed_at?: unknown };
  orders?: { id?: unknown; state?: unknown }[] };
export function checkTurnContinuity(input?: Input): {
  protocol: string; occurrenceAt: string | null; policyRevision: string | null; delaySeconds: number | null;
  confirmedClose: boolean; journalState: 'published' | 'failed' | 'pending' | 'unknown'; unresolved: string[];
  next: 'closed' | 'check_journal_only' | 'publish_journal_only' | 'reconcile_before_retry'
    | 'continue_existing_turn' | 'verify_access' | 'check_opening';
};
