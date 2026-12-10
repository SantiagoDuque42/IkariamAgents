import type { Stock } from '../../../../lib/icariam/dashboard-types';

export const reportPrefix: string;
export const controlId: string;
export const resources: readonly ['wood', 'wine', 'marble', 'crystal', 'sulfur'];

export type ResourceLogEvent = {
  key: string;
  at: string;
  direction: 'outgoing' | 'incoming';
  ownId: string;
  ownName: string;
  otherId: string | null;
  otherName: string;
  cargo: Stock;
};

export function readGameResourceMovements(
  filas: unknown[], cities: { id: string; name: string }[], timeZone: string,
): ResourceLogEvent[];
