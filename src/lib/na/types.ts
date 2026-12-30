export type NaUserRole = "admin" | "staff";

export type CustomerStatus =
  | "PENDING"
  | "ON TRACK"
  | "OVERDUE"
  | "PAID"
  | "CANCELLED"
  | "CHECK DATA";

export type DeliveryStatus = "pending" | "delivered" | "cancelled";

export type StockAvailability = "Out of Stock" | "Low Stock" | "In Stock";

export type NaPaymentType =
  | "down_payment"
  | "installment"
  | "advance"
  | "fine_payment"
  | "adjustment"
  | "reversal";

export type NaPaymentMethod =
  | "cash"
  | "bank_transfer"
  | "jazzcash"
  | "easypaisa"
  | "cheque"
  | "card"
  | "other";

export interface NaUserProfile {
  id: string;
  auth_user_id: string;
  email: string;
  full_name: string;
  role: NaUserRole;
  is_active: boolean;
  created_at: string;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  id_prefix: string;
  currency: string;
  whatsapp_sender_name: string;
  whatsapp_phone: string | null;
  reminder_template: string;
  address: string | null;
  phone: string | null;
  default_due_day: number;
  low_stock_threshold: number;
}

export interface CustomerLedgerRow {
  customer_id: string;
  serial_number: number;
  customer_code: string;
  legacy_customer_code: string | null;
  full_name: string;
  contact_raw: string | null;
  primary_phone: string | null;
  issued_by: string | null;
  customer_remarks: string | null;
  is_duplicate_code_flagged: boolean;
  sale_id: string;
  product_id: string | null;
  inventory_id: string | null;
  imei_last_4: string | null;
  product_name: string;
  delivery_status: DeliveryStatus;
  purchase_date: string | null;
  salary_date: string | null;
  cheque_taken: string;
  box_taken: string;
  market_price: number;
  selling_price: number;
  our_price: number | null;
  discount: number;
  fine: number;
  rt_adjustment: number;
  final_selling_amount: number;
  gross_profit: number;
  sale_remarks: string | null;
  plan_id: string | null;
  due_day: number | null;
  starting_month: number | null;
  first_due_year: number | null;
  number_of_installments: number | null;
  down_payment: number;
  remaining_after_dp: number;
  average_installment: number;
  monthly_installment: number;
  monthly_installment_spec: string | null;
  amount_recovered: number;
  dp_paid: number;
  installments_paid: number;
  raw_remaining: number;
  remaining_amount: number;
  overpaid_amount: number;
  guarantor_1: string | null;
  guarantor_2: string | null;
  due_dates_passed: number | null;
  overdue_amount: number;
  status: CustomerStatus;
  next_due_date: string | null;
}

export interface NaPaymentRow {
  id: string;
  sale_id: string;
  customer_id: string;
  installment_number: number | null;
  payment_date: string;
  amount: number;
  payment_type: NaPaymentType;
  payment_method: NaPaymentMethod;
  payment_reference: string | null;
  remarks: string | null;
  reverses_payment_id: string | null;
  is_reversed: boolean;
  created_at: string;
}

export interface NaScheduleRow {
  id: string;
  plan_id: string;
  sale_id: string;
  installment_number: number;
  scheduled_due_date: string;
  amount_due: number;
  amount_paid: number;
  status: "pending" | "partial" | "paid" | "overdue" | "cancelled";
  remarks: string | null;
}

export interface YearlyStatementRow {
  year: number;
  outstanding: number;
  gross_profit: number;
  expenses: number;
  net_profit: number;
  customer_count: number;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface ExpenseRow {
  id: string;
  year: number;
  month: number;
  category_id: string;
  amount: number;
  remarks: string;
  created_at: string;
  updated_at: string;
}

export interface InventoryItem {
  id: string;
  serial_number: number;
  product_id: string | null;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  quantity: number;
  price: number;
  amount: number;
  availability: StockAvailability;
  remarks: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReminderLog {
  id: string;
  customer_id: string;
  sale_id: string;
  recipient_phone: string;
  message_body: string;
  channel: "whatsapp" | "sms" | "call";
  status_snapshot: string | null;
  overdue_amount_snapshot: number;
  outstanding_snapshot: number;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_email: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface ImportIssue {
  sheet: string;
  row: number;
  field: string;
  severity: "error" | "warning";
  message: string;
  rawValue?: string;
}

export interface ParsedCustomerPayment {
  installmentNumber: number;
  paymentDate: string; // YYYY-MM-DD
  amount: number;
}

export interface ParsedCustomerRecord {
  rowNumber: number;
  serialNumber: number;
  customerCode: string;
  legacyCustomerCode: string;
  isDuplicateCode: boolean;
  fullName: string;
  contactRaw: string;
  primaryPhone: string | null;
  imeiLast4: string;
  deliveryStatus: DeliveryStatus;
  guarantor1: string;
  guarantor2: string;
  issuedBy: string;
  chequeTaken: string;
  boxTaken: string;
  remarks: string;
  productName: string;
  purchaseDate: string | null;
  salaryDate: string | null;
  dueDay: number;
  startingMonth: number;
  numberOfInstallments: number;
  fine: number;
  sellingPrice: number;
  ourPrice: number | null;
  marketPrice: number;
  discount: number;
  rtAdjustment: number;
  monthlyInstallment: number;
  monthlyInstallmentSpec: string | null;
  downPayment: number;
  installments: ParsedCustomerPayment[];
  excelTotalRecovered: number;
  excelRemaining: number;
  excelStatus: string;
  excelProfit: number;
}

export interface ParsedExpenseRecord {
  rowNumber: number;
  year: number;
  month: number;
  categoryName: string;
  amount: number;
  remarks: string;
}

export interface ParsedStockRecord {
  rowNumber: number;
  serialNumber: number;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  quantity: number;
  price: number;
}

export interface ExcelImportPreview {
  filename: string;
  customers: ParsedCustomerRecord[];
  expenses: ParsedExpenseRecord[];
  stock: ParsedStockRecord[];
  issues: ImportIssue[];
  summary: {
    totalCustomers: number;
    totalPayments: number;
    totalExpenses: number;
    totalStockItems: number;
    totalSalesAmount: number;
    totalMarketCost: number;
    totalGrossProfit: number;
    totalRecovered: number;
    totalOutstanding: number;
    totalExpensesAmount: number;
    statusCounts: Record<string, number>;
    duplicateCodes: string[];
    overpaidSerials: number[];
    errorCount: number;
    warningCount: number;
  };
}
