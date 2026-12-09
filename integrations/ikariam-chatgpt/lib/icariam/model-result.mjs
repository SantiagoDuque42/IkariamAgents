// Shape tool results for the model. Internal callers (dashboard, tests) keep using
// runTool's full result; only the MCP response is trimmed.
const LEDGER_WRITES = new Set(['save_account', 'save_city', 'save_entry']);

/** A ledger write echoes ids and the new revision, not the merged record the model just sent. */
export function modelResult(name, result) {
  if (!LEDGER_WRITES.has(name) || !result || typeof result !== 'object') return result;
  const { data, ...receipt } = result;
  return receipt;
}
