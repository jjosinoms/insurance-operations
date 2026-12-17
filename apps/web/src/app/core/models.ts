export type Role = 'ADMIN' | 'BROKER' | 'VIEWER';
export type ProductType = 'AUTO' | 'HOME' | 'LIFE' | 'HEALTH' | 'BUSINESS';
export type QuoteStatus = 'DRAFT' | 'SENT' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CONVERTED';
export type PolicyStatus = 'ACTIVE' | 'EXPIRING' | 'EXPIRED' | 'RENEWED' | 'CANCELLED';
export type AlertStatus = 'PENDING' | 'SENT' | 'DONE' | 'FAILED';
export type ReportStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface Client {
  id: string;
  name: string;
  document: string;
  email: string;
  phone?: string | null;
  city?: string | null;
  state?: string | null;
  createdAt: string;
}

export interface Quote {
  id: string;
  clientId: string;
  client?: { id: string; name: string };
  productType: ProductType;
  coverageAmount: string;
  riskScore: number;
  installments: number;
  premium: string;
  status: QuoteStatus;
  validUntil: string;
  notes?: string | null;
  version: number;
  createdAt: string;
}

export interface Policy {
  id: string;
  clientId: string;
  client?: { id: string; name: string };
  policyNumber: string;
  insurer: string;
  productType: ProductType;
  coverageAmount: string;
  premium: string;
  startDate: string;
  endDate: string;
  status: PolicyStatus;
  version: number;
}

export interface RenewalAlert {
  id: string;
  policyId: string;
  dueDate: string;
  channel: string;
  status: AlertStatus;
  attempts: number;
  lastError?: string | null;
  sentAt?: string | null;
  policy?: {
    id: string;
    policyNumber: string;
    endDate: string;
    client: { name: string };
  };
}

export interface ReportRun {
  id: string;
  type: string;
  status: ReportStatus;
  totalItems: number;
  processedItems: number;
  failedItems: number;
  lastError?: string | null;
  result?: { rows?: Array<Record<string, unknown>> } | null;
  createdAt: string;
  finishedAt?: string | null;
}

export interface Dashboard {
  clients: number;
  openQuotes: number;
  activePolicies: number;
  expiringNext30Days: number;
  pendingAlerts: number;
  activePremiumTotal: number;
}

export interface PremiumPreview {
  baseRate: number;
  riskFactor: number;
  installmentFactor: number;
  premium: number;
  installmentValue: number;
}

export const PRODUCT_LABELS: Record<ProductType, string> = {
  AUTO: 'Automóvel',
  HOME: 'Residencial',
  LIFE: 'Vida',
  HEALTH: 'Saúde',
  BUSINESS: 'Empresarial',
};
