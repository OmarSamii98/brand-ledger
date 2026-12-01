import type { FinanceSummary } from '../../../shared/finance';
export type { FinanceSummary, PartnerBalance } from '../../../shared/finance';

export interface Partner {
  id: number;
  slot: number;
  name: string;
  email: string;
  phone: string | null;
  title: string | null;
  color: string;
}

export interface Me {
  user: Partner;
  partners: Partner[];
  brandName: string;
  online: number[];
}

export interface Category {
  id: number;
  name: string;
  color: string;
  group: CostGroupKey;
  isDefault: boolean;
  archived: boolean;
  expenseCount: number;
  totalCents: number;
}

export type CostGroupKey = 'production' | 'marketing' | 'operations' | 'other';

export interface Attachment {
  id: number;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploadedBy: string;
}

export interface Expense {
  id: number;
  title: string;
  description: string | null;
  amountCents: number;
  paymentDate: string;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  category: { id: number; name: string; color: string; group: CostGroupKey };
  paidBy: { id: number; name: string; slot: number; color: string };
  createdBy: { id: number; name: string };
  updatedBy: { id: number; name: string };
  attachmentCount: number;
  attachments?: Attachment[];
}

export interface ExpensePage {
  items: Expense[];
  page: number;
  pageSize: number;
  total: number;
  totalCents: number;
  pages: number;
}

export interface Settlement {
  id: number;
  amountCents: number;
  date: string;
  method: string | null;
  notes: string | null;
  createdAt: string;
  fromId: number;
  fromName: string;
  fromColor: string;
  toId: number;
  toName: string;
  toColor: string;
  createdByName: string;
}

export interface CategoryTotal {
  categoryId: number;
  name: string;
  color: string;
  group: CostGroupKey;
  totalCents: number;
  count: number;
  pct: number;
}

export interface MonthTotal {
  month: string;
  totalCents: number;
  byPartner: Record<number, number>;
}

export interface GroupTotal {
  group: CostGroupKey;
  totalCents: number;
  pct: number;
}

export interface Summary {
  brandName: string;
  finance: FinanceSummary;
  recentExpenses: Expense[];
  recentSettlements: Settlement[];
  byCategory: CategoryTotal[];
  monthly: MonthTotal[];
  groups: GroupTotal[];
  online: number[];
}

export interface LedgerRow {
  kind: 'expense' | 'settlement';
  id: number;
  date: string;
  title: string;
  category: string | null;
  amountCents: number;
  partyA: string;
  partyB: string | null;
  runningTotalCents: number;
}

export interface Report {
  range: { from: string | null; to: string | null };
  totalCents: number;
  count: number;
  byCategory: CategoryTotal[];
  monthly: MonthTotal[];
  partners: { id: number; slot: number; name: string; color: string; paidCents: number; count: number; pct: number; fairShareCents: number }[];
  groups: GroupTotal[];
  ledger: LedgerRow[];
}

export interface ActivityEntry {
  id: number;
  action: string;
  entity: string;
  entityId: number | null;
  summary: string;
  createdAt: string;
  userId: number | null;
  userName: string | null;
  userColor: string | null;
  canRestore: number;
}
