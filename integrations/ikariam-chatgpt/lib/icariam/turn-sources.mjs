import {ledger, fail} from './turn-storage.mjs';

export async function savedSnapshot(db, ids, ref) {
  const row = await ledger(db, ids, ref.kind, ref.record_id);
  if (!row) fail('not_found', 'No se encontró el corte indicado.');
  if (row.revision !== ref.revision) fail('revision_conflict', 'La revisión del corte ha cambiado.');
  let document;
  try {
    const {content} = JSON.parse(row.data);
    const value = typeof content === 'string' ? JSON.parse(content) : content;
    document = value?.snapshot ?? value;
  } catch {
    fail('invalid_snapshot', 'El registro indicado requiere un snapshot v1 estructurado.');
  }
  if (document?.kind !== 'snapshot' || document.account_id !== ids[1] ||
      !document.data?.revisions || Array.isArray(document.data.revisions)) {
    fail('invalid_snapshot', 'El registro indicado no contiene un snapshot de esta cuenta.');
  }
  const key = ref.kind + ':' + ref.record_id;
  if (Object.hasOwn(document.data.revisions, key) && document.data.revisions[key] !== row.revision) {
    fail('revision_conflict', 'La revisión interna del corte ya no está vigente.');
  }
  document.data.revisions[key] = row.revision;
  return document;
}
