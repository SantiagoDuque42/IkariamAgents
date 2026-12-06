/** Pure recovery advice. It cannot change a schedule, publish a diary, or dispatch an order. */
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const epoch = (value) => nonempty(value) && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
export const continuityProtocol = 'atlas-turn-continuity/1';

export function checkTurnContinuity({
  occurrenceAt, openedAt, closedAt, closeEvidence, access, policyRevision, journal,
  orders = [],
} = {}) {
  const occurrence = epoch(occurrenceAt);
  const opened = epoch(openedAt);
  const closed = epoch(closedAt);
  const confirmedClose = Number.isFinite(closed) && (access === 'verified' || nonempty(closeEvidence))
    && (!Number.isFinite(opened) || closed >= opened);
  const unresolved = [...new Set(orders.filter((row) =>
    nonempty(row?.id) && ['dispatch_pending', 'reconcile', 'unknown', 'uncertain'].includes(row.state))
    .map(({ id }) => id))];
  const journalState = journal?.status === 'published'
    && nonempty(journal.ref) && Number.isFinite(epoch(journal.observed_at))
    && (!confirmedClose || epoch(journal.observed_at) >= closed)
    ? 'published' : ['failed','pending'].includes(journal?.status) ? journal.status : 'unknown';
  const next = confirmedClose
    ? journalState === 'published' ? 'closed' : journalState === 'unknown' ? 'check_journal_only' : 'publish_journal_only'
    : unresolved.length ? 'reconcile_before_retry'
    : Number.isFinite(opened) ? 'continue_existing_turn'
    : access === 'blocked' ? 'verify_access' : 'check_opening';
  return {
    protocol: continuityProtocol, occurrenceAt: Number.isFinite(occurrence) ? new Date(occurrence).toISOString() : null,
    policyRevision: nonempty(policyRevision) || Number.isSafeInteger(policyRevision) ? String(policyRevision) : null,
    delaySeconds: Number.isFinite(opened) && Number.isFinite(occurrence) ? Math.round((opened-occurrence)/1000) : null,
    confirmedClose, journalState, unresolved, next,
  };
}
