import type { z } from 'zod';
import type { Coordinate, Stock } from './dashboard-types';
import type { tradeQuery, tradeWrite } from './trade-contract.mjs';

export type TradeQuery = z.output<typeof tradeQuery>;
export type TradeAction = z.output<typeof tradeWrite>['action'];
export type TradeChannel = 'shop' | 'barter';
export type TradeDirection = 'outgoing' | 'incoming';

export type TradePartner = { key: string; name: string; alliance: string | null };
export type TradeCity = Coordinate & {
  key: string;
  name: string;
  gameCityId: string | null;
  observedAt: string | null;
  needsReview: boolean;
};
export type TradePlayer = TradePartner & { cities: TradeCity[]; observedAt: string | null };
export type TradeDirectory = {
  players: TradePlayer[];
  total: number;
  catalogSize: number;
  allyCount: number;
  observedAt: string | null;
  complete: boolean;
  accountAlliance: string | null;
};

type OwnCity = { id: string; name: string };
export type TradePlanFacts = {
  type: 'trade_plan';
  channel: TradeChannel;
  partner: TradePartner;
  partnerCity: TradeCity;
  ownCity: OwnCity;
  outgoing: Stock;
  incoming: Stock;
  gold: number | null;
  notes: string;
};
export type TradeReceiptFacts = {
  type: 'trade_receipt';
  channel: TradeChannel;
  partner: TradePartner;
  partnerCity: TradeCity | null;
  ownCity: OwnCity | null;
  planId: string | null;
  direction: TradeDirection;
  cargo: Stock;
  gold: number | null;
  occurredAt: string;
  reference: string;
  evidence: string;
};
type TradeRecord = { id: string; revision: number; date: string };
export type TradePlan = TradePlanFacts & TradeRecord & {
  state: 'pending' | 'in_transit' | 'partial' | 'completed' | 'cancelled';
  remainingOutgoing: Stock;
  remainingIncoming: Stock;
};
export type TradeReceipt = TradeReceiptFacts & TradeRecord & { state: 'in_transit' | 'confirmed' };
export type UnclassifiedTrade = TradeRecord & {
  type: 'unclassified';
  partner: TradePartner;
  partnerCity: TradeCity | null;
  ownCity: OwnCity | null;
  direction: TradeDirection;
  cargo: Stock;
  reference: string;
  evidence: string;
};
export type TradeLedgerItem = TradePlan | TradeReceipt | UnclassifiedTrade;
export type TradeLedger = {
  records: TradeLedgerItem[];
  count: number;
  nextOffset: number | null;
  given: Stock;
  received: Stock;
  confirmed: number;
  openPlans: number;
};
export type TradeProfileRequest = TradeRecord & { name: string; state: 'pending' | 'done' };
