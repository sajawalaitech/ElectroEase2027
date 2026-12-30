import { getSupabaseServerClient } from "@/lib/supabase/server";
import { ServiceError } from "@/lib/supabase/config";
import type {
  AuditLog,
  ContractDetail,
  Customer,
  Employee,
  InstallmentContract,
  InstallmentPayment,
  InstallmentSchedule,
  LedgerReconciliationRow,
  PaymentAllocation,
  Product,
} from "@/lib/types/installment";

function mapPgError(error: { message?: string; code?: string; details?: string }): ServiceError {
  const msg = error.message || "Database operation failed.";
  const code = error.code || "DB_ERROR";

  if (code === "PGRST205" || /could not find the table|schema cache/i.test(msg)) {
    return new ServiceError(
      "Database tables have not been created in Supabase yet. Run supabase/migrations/20261230000001_installment_schema.sql and 20261230000002_installment_functions.sql in your Supabase SQL Editor.",
      503,
      "MIGRATIONS_NOT_APPLIED",
      error.details
    );
  }
  if (code === "42501" || /row-level security/i.test(msg)) {
    return new ServiceError(
      "Permission denied by PostgreSQL Row Level Security (RLS). Set SUPABASE_SERVICE_ROLE_KEY in .env.local (server-only) or configure authenticated RLS policies.",
      403,
      "RLS_DENIED",
      error.details
    );
  }
  if (code === "23505" || /duplicate/i.test(msg)) {
    return new ServiceError(msg, 409, "DUPLICATE_RECORD", error.details);
  }
  if (code === "22P02") {
    return new ServiceError(`Invalid input syntax: ${msg}`, 400, "INVALID_INPUT");
  }
  if (/not found/i.test(msg)) {
    return new ServiceError(msg, 404, "NOT_FOUND");
  }
  if (/not authorized|requires an authorized/i.test(msg)) {
    return new ServiceError(msg, 403, "FORBIDDEN");
  }
  if (
    /out of stock|cannot accept payment|already been reversed|already cancelled|exceeds|must be verified|must be greater|unsupported duration|immutable|prohibited/i.test(
      msg
    )
  ) {
    return new ServiceError(msg, 422, "BUSINESS_RULE_VIOLATION");
  }

  return new ServiceError(msg, 500, code, error.details);
}

// ----------------------------------------------------------------------------
// Master Data Queries (Products, Customers, Employees)
// ----------------------------------------------------------------------------
export async function listProducts(includeInactive = false): Promise<Product[]> {
  const supabase = getSupabaseServerClient();
  let query = supabase.from("products").select("*").order("name", { ascending: true });
  if (!includeInactive) {
    query = query.eq("is_active", true);
  }
  const { data, error } = await query;
  if (error) throw mapPgError(error);
  return (data ?? []) as Product[];
}

export async function createProduct(input: {
  sku: string;
  name: string;
  category: string;
  brand?: string | null;
  modelNumber?: string | null;
  description?: string | null;
  cashSellingPrice: string;
  installmentSellingPrice: string;
  stockQuantity: number;
}): Promise<Product> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("products")
    .insert({
      sku: input.sku,
      name: input.name,
      category: input.category,
      brand: input.brand ?? null,
      model_number: input.modelNumber ?? null,
      description: input.description ?? null,
      cash_selling_price: input.cashSellingPrice,
      installment_selling_price: input.installmentSellingPrice,
      stock_quantity: input.stockQuantity,
    })
    .select("*")
    .single();
  if (error) throw mapPgError(error);
  return data as Product;
}

export async function updateProduct(
  productId: string,
  input: {
    cashSellingPrice?: string;
    installmentSellingPrice?: string;
    stockQuantity?: number;
    isActive?: boolean;
  }
): Promise<Product> {
  const supabase = getSupabaseServerClient();
  const patch: Record<string, unknown> = {};
  if (input.cashSellingPrice !== undefined) patch.cash_selling_price = input.cashSellingPrice;
  if (input.installmentSellingPrice !== undefined)
    patch.installment_selling_price = input.installmentSellingPrice;
  if (input.stockQuantity !== undefined) patch.stock_quantity = input.stockQuantity;
  if (input.isActive !== undefined) patch.is_active = input.isActive;

  const { data, error } = await supabase
    .from("products")
    .update(patch)
    .eq("id", productId)
    .select("*")
    .single();
  if (error) throw mapPgError(error);
  return data as Product;
}

export async function listCustomers(verifiedOnly = false): Promise<Customer[]> {
  const supabase = getSupabaseServerClient();
  let query = supabase.from("customers").select("*").order("full_name", { ascending: true });
  if (verifiedOnly) {
    query = query.eq("is_verified", true);
  }
  const { data, error } = await query;
  if (error) throw mapPgError(error);
  return (data ?? []) as Customer[];
}

export async function createCustomer(input: {
  customerCode: string;
  fullName: string;
  cnic: string;
  phone: string;
  email?: string | null;
  address: string;
  city: string;
  creditLimit: string;
  isVerified: boolean;
  verifiedByEmployeeId?: string | null;
}): Promise<Customer> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("customers")
    .insert({
      customer_code: input.customerCode,
      full_name: input.fullName,
      cnic: input.cnic,
      phone: input.phone,
      email: input.email || null,
      address: input.address,
      city: input.city,
      credit_limit: input.creditLimit,
      is_verified: input.isVerified,
      verified_at: input.isVerified ? new Date().toISOString() : null,
      verified_by_employee_id: input.isVerified ? (input.verifiedByEmployeeId ?? null) : null,
    })
    .select("*")
    .single();
  if (error) throw mapPgError(error);
  return data as Customer;
}

export async function listEmployees(): Promise<Employee[]> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("employees")
    .select("*")
    .eq("is_active", true)
    .order("full_name", { ascending: true });
  if (error) throw mapPgError(error);
  return (data ?? []) as Employee[];
}

// ----------------------------------------------------------------------------
// Contracts & Schedules
// ----------------------------------------------------------------------------
export async function listContracts(filters?: {
  status?: string;
  customerId?: string;
  search?: string;
}): Promise<InstallmentContract[]> {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from("installment_contracts")
    .select(
      `
      *,
      customer:customers(id, customer_code, full_name, cnic, phone, address, city),
      sales_employee:employees!installment_contracts_sales_employee_id_fkey(id, employee_code, full_name, role)
    `
    )
    .order("created_at", { ascending: false });

  if (filters?.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }
  if (filters?.customerId) {
    query = query.eq("customer_id", filters.customerId);
  }
  if (filters?.search?.trim()) {
    const term = filters.search.trim();
    query = query.or(
      `contract_number.ilike.%${term}%,invoice_number.ilike.%${term}%,product_name_snapshot.ilike.%${term}%`
    );
  }

  const { data, error } = await query;
  if (error) throw mapPgError(error);
  return (data ?? []) as InstallmentContract[];
}

export async function getContractDetail(contractId: string): Promise<ContractDetail> {
  const supabase = getSupabaseServerClient();

  const { data: contract, error: contractErr } = await supabase
    .from("installment_contracts")
    .select(
      `
      *,
      customer:customers(id, customer_code, full_name, cnic, phone, address, city),
      sales_employee:employees!installment_contracts_sales_employee_id_fkey(id, employee_code, full_name, role)
    `
    )
    .eq("id", contractId)
    .single();

  if (contractErr || !contract) {
    throw mapPgError(contractErr || { message: `Contract ${contractId} not found.` });
  }

  const [schedulesRes, paymentsRes, allocsRes, reconRes] = await Promise.all([
    supabase
      .from("installment_schedules")
      .select("*")
      .eq("contract_id", contractId)
      .order("installment_number", { ascending: true }),
    supabase
      .from("installment_payments")
      .select(
        `
        *,
        received_by:employees!installment_payments_received_by_employee_id_fkey(id, employee_code, full_name)
      `
      )
      .eq("contract_id", contractId)
      .order("paid_at", { ascending: false }),
    supabase
      .from("payment_allocations")
      .select(
        `
        *,
        schedule:installment_schedules(id, installment_number, due_date, status)
      `
      )
      .eq("contract_id", contractId)
      .order("created_at", { ascending: true }),
    supabase.rpc("get_ledger_reconciliation", { p_contract_id: contractId }),
  ]);

  if (schedulesRes.error) throw mapPgError(schedulesRes.error);
  if (paymentsRes.error) throw mapPgError(paymentsRes.error);
  if (allocsRes.error) throw mapPgError(allocsRes.error);

  const allocsByPayment = new Map<string, PaymentAllocation[]>();
  for (const alloc of (allocsRes.data ?? []) as PaymentAllocation[]) {
    const existing = allocsByPayment.get(alloc.payment_id) ?? [];
    existing.push(alloc);
    allocsByPayment.set(alloc.payment_id, existing);
  }

  const payments = ((paymentsRes.data ?? []) as InstallmentPayment[]).map((p) => ({
    ...p,
    allocations: allocsByPayment.get(p.id) ?? [],
  }));

  const reconRows = (reconRes.data ?? []) as LedgerReconciliationRow[];

  return {
    ...(contract as InstallmentContract),
    schedules: (schedulesRes.data ?? []) as InstallmentSchedule[],
    payments,
    reconciliation: reconRows[0] ?? null,
  };
}

export async function createContract(input: {
  customerId: string;
  productId: string;
  salesEmployeeId: string;
  approvedByEmployeeId?: string | null;
  durationMonths: number;
  downPaymentPct: string;
  downPaymentMethod: string;
  downPaymentReference?: string | null;
  startDate?: string;
  notes?: string | null;
  idempotencyKey?: string | null;
}) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_installment_contract", {
    p_customer_id: input.customerId,
    p_product_id: input.productId,
    p_sales_employee_id: input.salesEmployeeId,
    p_duration_months: input.durationMonths,
    p_down_payment_pct: input.downPaymentPct,
    p_down_payment_method: input.downPaymentMethod,
    p_down_payment_reference: input.downPaymentReference ?? null,
    p_approved_by_employee_id: input.approvedByEmployeeId ?? null,
    p_start_date: input.startDate ?? new Date().toISOString().slice(0, 10),
    p_notes: input.notes ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
  });
  if (error) throw mapPgError(error);
  return data;
}

export async function cancelContract(
  contractId: string,
  input: {
    reason: string;
    actorEmployeeId: string;
    refundConfirmedPayments: boolean;
  }
) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("cancel_installment_contract", {
    p_contract_id: contractId,
    p_reason: input.reason,
    p_actor_employee_id: input.actorEmployeeId,
    p_refund_confirmed_payments: input.refundConfirmedPayments,
  });
  if (error) throw mapPgError(error);
  return data;
}

// ----------------------------------------------------------------------------
// Payments, Reversals & Settlements
// ----------------------------------------------------------------------------
export async function listPayments(filters?: {
  contractId?: string;
  customerId?: string;
  paymentType?: string;
  search?: string;
}): Promise<InstallmentPayment[]> {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from("installment_payments")
    .select(
      `
      *,
      contract:installment_contracts(id, contract_number, invoice_number, product_name_snapshot),
      customer:customers(id, customer_code, full_name, cnic),
      received_by:employees!installment_payments_received_by_employee_id_fkey(id, employee_code, full_name)
    `
    )
    .order("paid_at", { ascending: false });

  if (filters?.contractId) query = query.eq("contract_id", filters.contractId);
  if (filters?.customerId) query = query.eq("customer_id", filters.customerId);
  if (filters?.paymentType && filters.paymentType !== "all") {
    query = query.eq("payment_type", filters.paymentType);
  }
  if (filters?.search?.trim()) {
    const term = filters.search.trim();
    query = query.or(`receipt_number.ilike.%${term}%,payment_reference.ilike.%${term}%`);
  }

  const { data, error } = await query;
  if (error) throw mapPgError(error);
  return (data ?? []) as InstallmentPayment[];
}

export async function getPaymentById(paymentId: string): Promise<InstallmentPayment> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("installment_payments")
    .select(
      `
      *,
      contract:installment_contracts(id, contract_number, invoice_number, product_name_snapshot),
      customer:customers(id, customer_code, full_name, cnic, phone, address, city),
      received_by:employees!installment_payments_received_by_employee_id_fkey(id, employee_code, full_name)
    `
    )
    .eq("id", paymentId)
    .single();

  if (error || !data) {
    throw mapPgError(error || { message: `Payment ${paymentId} not found.` });
  }

  const { data: allocations, error: allocErr } = await supabase
    .from("payment_allocations")
    .select(
      `
      *,
      schedule:installment_schedules(id, installment_number, due_date, status)
    `
    )
    .eq("payment_id", paymentId)
    .order("created_at", { ascending: true });

  if (allocErr) throw mapPgError(allocErr);

  return {
    ...(data as InstallmentPayment),
    allocations: (allocations ?? []) as PaymentAllocation[],
  };
}

export async function recordPayment(input: {
  contractId: string;
  amount: string;
  paymentMethod: string;
  paymentReference: string;
  receivedByEmployeeId: string;
  idempotencyKey?: string | null;
  paidAt?: string | null;
  notes?: string | null;
  targetScheduleIds?: string[] | null;
}) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("record_installment_payment", {
    p_contract_id: input.contractId,
    p_amount: input.amount,
    p_payment_method: input.paymentMethod,
    p_payment_reference: input.paymentReference,
    p_received_by_employee_id: input.receivedByEmployeeId,
    p_idempotency_key: input.idempotencyKey ?? null,
    p_paid_at: input.paidAt ?? new Date().toISOString(),
    p_notes: input.notes ?? null,
    p_target_schedule_ids: input.targetScheduleIds ?? null,
  });
  if (error) throw mapPgError(error);
  return data;
}

export async function reversePayment(
  paymentId: string,
  input: {
    reason: string;
    actorEmployeeId: string;
    isRefund: boolean;
    reversalReference?: string | null;
  }
) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("reverse_installment_payment", {
    p_payment_id: paymentId,
    p_reason: input.reason,
    p_actor_employee_id: input.actorEmployeeId,
    p_is_refund: input.isRefund,
    p_reversal_reference: input.reversalReference ?? null,
  });
  if (error) throw mapPgError(error);
  return data;
}

export async function settleContractEarly(
  contractId: string,
  input: {
    paymentMethod: string;
    paymentReference: string;
    receivedByEmployeeId: string;
    notes?: string | null;
    idempotencyKey?: string | null;
  }
) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("process_early_settlement", {
    p_contract_id: contractId,
    p_payment_method: input.paymentMethod,
    p_payment_reference: input.paymentReference,
    p_received_by_employee_id: input.receivedByEmployeeId,
    p_notes: input.notes ?? null,
    p_idempotency_key: input.idempotencyKey ?? null,
  });
  if (error) throw mapPgError(error);
  return data;
}

export async function runOverdueDetection(asOfDate?: string) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("mark_overdue_installments", {
    p_as_of_date: asOfDate ?? new Date().toISOString().slice(0, 10),
  });
  if (error) throw mapPgError(error);
  return data;
}

export async function getReconciliationReport(
  contractId?: string
): Promise<LedgerReconciliationRow[]> {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_ledger_reconciliation", {
    p_contract_id: contractId ?? null,
  });
  if (error) throw mapPgError(error);
  return (data ?? []) as LedgerReconciliationRow[];
}

export async function getAuditLogs(entityId?: string): Promise<AuditLog[]> {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from("audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);
  if (entityId) {
    query = query.eq("entity_id", entityId);
  }
  const { data, error } = await query;
  if (error) throw mapPgError(error);
  return (data ?? []) as AuditLog[];
}
