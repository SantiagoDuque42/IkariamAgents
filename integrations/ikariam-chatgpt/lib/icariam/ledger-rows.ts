export type Row = {
  account_id: string;
  kind: string;
  record_id: string;
  data: string;
  revision: number;
  updated_at: string;
};

export function legacyRecordData(kind: string, key: string, data: any) {
  return kind === 'note' && key === 'ops-config-v1' && data.content && typeof data.content === 'object'
    ? { ...data, content: JSON.stringify(data.content) } : data;
}

export function pack(row: Row) {
  return {
    account_id: row.account_id, kind: row.kind, record_id: row.record_id,
    data: legacyRecordData(row.kind, row.record_id, JSON.parse(row.data)), revision: row.revision, updated_at: row.updated_at,
  };
}

export const rowColumns = 'account_id,kind,record_id,revision,updated_at,data';
export const selection = 'SELECT ' + rowColumns + ' FROM icariam_records WHERE owner_id = ? AND account_id = ?';
