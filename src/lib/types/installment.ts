export const SUPPORTED_DURATIONS = [3, 6, 9, 12, 18, 24] as const;
export type SupportedDuration = (typeof SUPPORTED_DURATIONS)[number];

export const DEFAULT_DOWN_PAYMENT_PCT = 20;
export const CURRENCY_CODE = "PKR" as const;

export type EmployeeRole = "sales" | "cashier" | "manager" | "accountant" | "admin";

export type ContractStatus = "active" | "overdue" | "completed" | "settled" | "cancelled";

export type ScheduleStatus = "pending" | "partial" | "paid" | "overdue" | "cancelled" | "settled";

export type PaymentMethod =
  | "cash"
  | "bank_transfer"
  | "cheque"
  | "jazzcash"
  | "easypaisa"
  | "card"
  | "adjustment";

export type PaymentType =
  | "down_payment"
  | "installment"
  | "advance"
  | "early_settlement"
  | "reversal"
  | "refund";

export type PaymentStatus = "confirmed" | "reversed";

export interface Employee {
  id: string;
  auth_user_id: string | null;
  employee_code: string;
  full_name: string;
  email: string;
  role: EmployeeRole;
  can_override_down_payment: boolean;
  can_approve_reversal: boolean;
  can_cancel_contract: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  cnic: string;
  phone: string;
  email: string | null;
  address: string;
  city: string;
  credit_limit: string;
  is_verified: boolean;
  verified_at: string | null;
  verified_by_employee_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string | null;
  model_number: string | null;
  description: string | null;
  currency: "PKR";
  cash_selling_price: string;
  installment_selling_price: string;
  stock_quantity: number;
  price_version: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InstallmentContract {
  id: string;
  contract_number: string;
  invoice_number: string;
  customer_id: string;
  product_id: string;
  sales_employee_id: string;
  approved_by_employee_id: string | null;
  product_name_snapshot: string;
  product_sku_snapshot: string;
  currency: "PKR";
  cash_price_snapshot: string;
  installment_price_snapshot: string;
  down_payment_pct: string;
  down_payment_amount: string;
  financed_amount: string;
  duration_months: SupportedDuration;
  regular_installment_amount: string;
  final_installment_amount: string;
  down_payment_paid: string;
  installments_paid: string;
  total_paid: string;
  remaining_balance: string;
  rebate_amount: string;
  start_date: string;
  first_due_date: string;
  maturity_date: string;
  status: ContractStatus;
  sale_journal_id: string | null;
  settled_at: string | null;
  cancelled_at: string | null;
  cancelled_by_employee_id: string | null;
  cancellation_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  customer?: Pick<Customer, "id" | "customer_code" | "full_name" | "cnic" | "phone" | "address" | "city">;
  sales_employee?: Pick<Employee, "id" | "employee_code" | "full_name" | "role">;
}

export interface InstallmentSchedule {
  id: string;
  contract_id: string;
  installment_number: number;
  due_date: string;
  currency: "PKR";
  amount_due: string;
  amount_paid: string;
  remaining_amount: string;
  is_final_installment: boolean;
  status: ScheduleStatus;
  overdue_since: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface InstallmentPayment {
  id: string;
  receipt_number: string;
  payment_reference: string;
  idempotency_key: string | null;
  contract_id: string;
  customer_id: string;
  currency: "PKR";
  amount: string;
  allocated_amount: string;
  payment_method: PaymentMethod;
  payment_type: PaymentType;
  status: PaymentStatus;
  reverses_payment_id: string | null;
  reversal_reason: string | null;
  received_by_employee_id: string;
  approved_by_employee_id: string | null;
  ledger_journal_id: string | null;
  paid_at: string;
  notes: string | null;
  created_at: string;
  contract?: Pick<InstallmentContract, "id" | "contract_number" | "invoice_number" | "product_name_snapshot">;
  customer?: Pick<Customer, "id" | "customer_code" | "full_name" | "cnic">;
  received_by?: Pick<Employee, "id" | "employee_code" | "full_name">;
  allocations?: PaymentAllocation[];
}

export interface PaymentAllocation {
  id: string;
  payment_id: string;
  schedule_id: string;
  contract_id: string;
  allocation_type: "payment" | "reversal";
  allocated_amount: string;
  reverses_allocation_id: string | null;
  created_at: string;
  schedule?: Pick<InstallmentSchedule, "id" | "installment_number" | "due_date" | "status">;
}

export interface LedgerReconciliationRow {
  contract_id: string;
  contract_number: string;
  status: ContractStatus;
  installment_price: string;
  total_paid_contract: string;
  remaining_contract: string;
  schedule_due_sum: string;
  schedule_paid_sum: string;
  net_payments_sum: string;
  net_allocations_sum: string;
  ar_ledger_balance: string;
  total_debits: string;
  total_credits: string;
  is_reconciled: boolean;
}

export interface ContractDetail extends InstallmentContract {
  schedules: InstallmentSchedule[];
  payments: InstallmentPayment[];
  reconciliation: LedgerReconciliationRow | null;
}

export interface AuditLog {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_employee_id: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export type WhatsAppMessageType =
  | "down_payment_receipt"
  | "installment_receipt"
  | "advance_receipt"
  | "settlement_receipt"
  | "reversal_notice"
  | "refund_notice";

export type WhatsAppProvider = "meta_cloud_api" | "wa_me_link";

export type WhatsAppDeliveryStatus = "sent" | "failed" | "manual_link_ready";

export interface WhatsAppNotification {
  id: string;
  payment_id: string;
  contract_id: string;
  customer_id: string;
  recipient_phone: string;
  message_type: WhatsAppMessageType;
  message_body: string;
  provider: WhatsAppProvider;
  provider_message_id: string | null;
  status: WhatsAppDeliveryStatus;
  error_message: string | null;
  sent_by_employee_id: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface WhatsAppReceiptResult {
  notificationId: string | null;
  status: WhatsAppDeliveryStatus;
  provider: WhatsAppProvider;
  recipientPhone: string;
  messageType: WhatsAppMessageType;
  messageBody: string;
  whatsappUrl: string;
  providerMessageId: string | null;
  error: string | null;
}

export interface CalculatedScheduleItem {
  installmentNumber: number;
  dueDate: string;
  amountDuePaisa: bigint;
  amountDue: string;
  isFinalInstallment: boolean;
}

export interface InstallmentPlanResult {
  currency: "PKR";
  installmentPricePaisa: bigint;
  installmentPrice: string;
  downPaymentPct: string;
  downPaymentBps: bigint;
  downPaymentPaisa: bigint;
  downPaymentAmount: string;
  financedPaisa: bigint;
  financedAmount: string;
  durationMonths: SupportedDuration;
  regularInstallmentPaisa: bigint;
  regularInstallmentAmount: string;
  finalInstallmentPaisa: bigint;
  finalInstallmentAmount: string;
  roundingAdjustmentPaisa: bigint;
  roundingAdjustment: string;
  scheduleTotalPaisa: bigint;
  scheduleTotal: string;
  startDate: string;
  firstDueDate: string;
  maturityDate: string;
  schedule: CalculatedScheduleItem[];
}
