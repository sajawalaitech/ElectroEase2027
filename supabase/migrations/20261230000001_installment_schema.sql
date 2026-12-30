-- ============================================================================
-- ElectroEase ERP — Installment Financing Engine Schema Migration
-- Currency: PKR | Precision: NUMERIC(14,2) | Primary Keys: UUID
-- Compatible with Supabase PostgreSQL 15+ and standard PostgreSQL 15+
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Sequences for human-readable, race-safe financial document numbers
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS seq_contract_number START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS seq_invoice_number START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS seq_receipt_number START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS seq_reversal_number START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS seq_journal_number START 1 INCREMENT 1;

-- Helper for formatted document numbers
CREATE OR REPLACE FUNCTION generate_doc_number(p_prefix TEXT, p_seq_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq BIGINT;
  v_year TEXT;
BEGIN
  EXECUTE format('SELECT nextval(%L)', p_seq_name) INTO v_seq;
  v_year := to_char(CURRENT_DATE, 'YYYY');
  RETURN p_prefix || '-' || v_year || '-' || lpad(v_seq::TEXT, 6, '0');
END;
$$;

-- Helper to keep updated_at accurate
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- Supporting Master Tables: employees, customers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('sales', 'cashier', 'manager', 'accountant', 'admin')),
  can_override_down_payment BOOLEAN NOT NULL DEFAULT false,
  can_approve_reversal BOOLEAN NOT NULL DEFAULT false,
  can_cancel_contract BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON employees
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  cnic TEXT NOT NULL UNIQUE CHECK (cnic ~ '^[0-9]{5}-[0-9]{7}-[0-9]{1}$'),
  phone TEXT NOT NULL CHECK (char_length(trim(phone)) >= 7),
  email TEXT,
  address TEXT NOT NULL CHECK (char_length(trim(address)) > 0),
  city TEXT NOT NULL DEFAULT 'Lahore',
  credit_limit NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  is_verified BOOLEAN NOT NULL DEFAULT false,
  verified_at TIMESTAMPTZ,
  verified_by_employee_id UUID REFERENCES employees(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_customer_verification_timestamp
    CHECK (is_verified = false OR verified_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_customers_verified ON customers(is_verified);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Required Table 1: products
-- Separate cash_selling_price and installment_selling_price
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE CHECK (char_length(trim(sku)) > 0),
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  category TEXT NOT NULL DEFAULT 'Electronics',
  brand TEXT,
  model_number TEXT,
  description TEXT,
  currency CHAR(3) NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  cash_selling_price NUMERIC(14,2) NOT NULL CHECK (cash_selling_price > 0),
  installment_selling_price NUMERIC(14,2) NOT NULL CHECK (installment_selling_price > 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  price_version INTEGER NOT NULL DEFAULT 1 CHECK (price_version >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_installment_gte_cash
    CHECK (installment_selling_price >= cash_selling_price)
);

CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Accounting Ledger Tables (Double-Entry Reconciliation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code TEXT NOT NULL UNIQUE,
  account_name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed essential structural Chart of Accounts (configuration, not dummy data)
INSERT INTO chart_of_accounts (account_code, account_name, account_type) VALUES
  ('1010', 'Cash in Hand (PKR)', 'asset'),
  ('1020', 'Bank Account (PKR)', 'asset'),
  ('1030', 'Mobile Wallet / Digital Clearing (PKR)', 'asset'),
  ('1200', 'Accounts Receivable — Installments', 'asset'),
  ('2100', 'Customer Refund Payable', 'liability'),
  ('4010', 'Installment Sales Revenue', 'revenue'),
  ('4090', 'Installment Sales Returns & Cancellations', 'revenue'),
  ('5010', 'Early Settlement Discount / Rebate', 'expense')
ON CONFLICT (account_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_number TEXT NOT NULL UNIQUE,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  source_type TEXT NOT NULL CHECK (source_type IN (
    'contract_creation',
    'down_payment',
    'installment_payment',
    'early_settlement',
    'payment_reversal',
    'refund',
    'contract_cancellation'
  )),
  source_id UUID NOT NULL,
  contract_id UUID,
  description TEXT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  reverses_journal_id UUID REFERENCES journal_entries(id),
  created_by_employee_id UUID REFERENCES employees(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journal_entries_contract ON journal_entries(contract_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_source ON journal_entries(source_type, source_id);

CREATE TABLE IF NOT EXISTS journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES journal_entries(id),
  account_id UUID NOT NULL REFERENCES chart_of_accounts(id),
  debit NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (debit >= 0),
  credit NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (credit >= 0),
  memo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_debit_xor_credit CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON journal_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_id);

-- Enforce balanced double-entry journals at commit time
CREATE OR REPLACE FUNCTION verify_journal_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_entry_id UUID;
  v_debit NUMERIC(14,2);
  v_credit NUMERIC(14,2);
  v_count INTEGER;
BEGIN
  v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  SELECT COUNT(*), COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO v_count, v_debit, v_credit
  FROM journal_lines
  WHERE journal_entry_id = v_entry_id;

  IF v_count < 2 OR v_debit <> v_credit THEN
    RAISE EXCEPTION 'Unbalanced journal entry %: debits (%) must equal credits (%) across >= 2 lines',
      v_entry_id, v_debit, v_credit;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_verify_journal_balance
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION verify_journal_balance();

-- ----------------------------------------------------------------------------
-- Required Table 2: installment_contracts
-- Retains immutable financial snapshots from the moment of contract creation
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS installment_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_number TEXT NOT NULL UNIQUE,
  invoice_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers(id),
  product_id UUID NOT NULL REFERENCES products(id),
  sales_employee_id UUID NOT NULL REFERENCES employees(id),
  approved_by_employee_id UUID REFERENCES employees(id),

  -- Immutable product & pricing snapshot
  product_name_snapshot TEXT NOT NULL,
  product_sku_snapshot TEXT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  cash_price_snapshot NUMERIC(14,2) NOT NULL CHECK (cash_price_snapshot > 0),
  installment_price_snapshot NUMERIC(14,2) NOT NULL CHECK (installment_price_snapshot > 0),
  down_payment_pct NUMERIC(5,2) NOT NULL DEFAULT 20.00
    CHECK (down_payment_pct >= 0 AND down_payment_pct < 100),
  down_payment_amount NUMERIC(14,2) NOT NULL CHECK (down_payment_amount >= 0),
  financed_amount NUMERIC(14,2) NOT NULL CHECK (financed_amount > 0),
  duration_months INTEGER NOT NULL CHECK (duration_months IN (3, 6, 9, 12, 18, 24)),
  regular_installment_amount NUMERIC(14,2) NOT NULL CHECK (regular_installment_amount >= 0),
  final_installment_amount NUMERIC(14,2) NOT NULL CHECK (final_installment_amount >= 0),

  -- Live running totals (updated transactionally inside locked RPCs)
  down_payment_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (down_payment_paid >= 0),
  installments_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (installments_paid >= 0),
  total_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (total_paid >= 0),
  remaining_balance NUMERIC(14,2) NOT NULL CHECK (remaining_balance >= 0),
  rebate_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (rebate_amount >= 0),

  -- Schedule dates & lifecycle status
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  first_due_date DATE NOT NULL,
  maturity_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'overdue', 'completed', 'settled', 'cancelled')),
  sale_journal_id UUID REFERENCES journal_entries(id),

  -- Settlement & cancellation metadata
  settled_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_by_employee_id UUID REFERENCES employees(id),
  cancellation_reason TEXT,
  notes TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_contract_math_consistency
    CHECK (down_payment_amount + financed_amount = installment_price_snapshot),
  CONSTRAINT chk_contract_paid_consistency
    CHECK (total_paid = down_payment_paid + installments_paid),
  CONSTRAINT chk_contract_remaining_consistency
    CHECK (remaining_balance = installment_price_snapshot - total_paid - rebate_amount),
  CONSTRAINT chk_contract_dates
    CHECK (first_due_date >= start_date AND maturity_date >= first_due_date),
  CONSTRAINT chk_contract_cancellation_reason
    CHECK (status <> 'cancelled' OR cancellation_reason IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_contracts_customer ON installment_contracts(customer_id);
CREATE INDEX IF NOT EXISTS idx_contracts_product ON installment_contracts(product_id);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON installment_contracts(status);
CREATE INDEX IF NOT EXISTS idx_contracts_sales_emp ON installment_contracts(sales_employee_id);
CREATE INDEX IF NOT EXISTS idx_contracts_created_at ON installment_contracts(created_at DESC);

-- Add FK from journal_entries.contract_id now that installment_contracts exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_journal_entries_contract'
  ) THEN
    ALTER TABLE journal_entries
      ADD CONSTRAINT fk_journal_entries_contract
      FOREIGN KEY (contract_id) REFERENCES installment_contracts(id);
  END IF;
END $$;

CREATE TRIGGER trg_contracts_updated_at
  BEFORE UPDATE ON installment_contracts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Protect immutable snapshot columns on installment_contracts
CREATE OR REPLACE FUNCTION protect_contract_snapshots()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.contract_number IS DISTINCT FROM NEW.contract_number
    OR OLD.invoice_number IS DISTINCT FROM NEW.invoice_number
    OR OLD.customer_id IS DISTINCT FROM NEW.customer_id
    OR OLD.product_id IS DISTINCT FROM NEW.product_id
    OR OLD.product_name_snapshot IS DISTINCT FROM NEW.product_name_snapshot
    OR OLD.product_sku_snapshot IS DISTINCT FROM NEW.product_sku_snapshot
    OR OLD.currency IS DISTINCT FROM NEW.currency
    OR OLD.cash_price_snapshot IS DISTINCT FROM NEW.cash_price_snapshot
    OR OLD.installment_price_snapshot IS DISTINCT FROM NEW.installment_price_snapshot
    OR OLD.down_payment_pct IS DISTINCT FROM NEW.down_payment_pct
    OR OLD.down_payment_amount IS DISTINCT FROM NEW.down_payment_amount
    OR OLD.financed_amount IS DISTINCT FROM NEW.financed_amount
    OR OLD.duration_months IS DISTINCT FROM NEW.duration_months
    OR OLD.regular_installment_amount IS DISTINCT FROM NEW.regular_installment_amount
    OR OLD.final_installment_amount IS DISTINCT FROM NEW.final_installment_amount
    OR OLD.start_date IS DISTINCT FROM NEW.start_date
    OR OLD.first_due_date IS DISTINCT FROM NEW.first_due_date
    OR OLD.maturity_date IS DISTINCT FROM NEW.maturity_date
  THEN
    RAISE EXCEPTION 'Financial snapshot fields on installment_contracts are immutable and cannot be modified (contract %)', OLD.contract_number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_contract_snapshots
  BEFORE UPDATE ON installment_contracts
  FOR EACH ROW EXECUTE FUNCTION protect_contract_snapshots();

-- ----------------------------------------------------------------------------
-- Required Table 3: installment_schedules
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS installment_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES installment_contracts(id),
  installment_number INTEGER NOT NULL CHECK (installment_number >= 1),
  due_date DATE NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  amount_due NUMERIC(14,2) NOT NULL CHECK (amount_due >= 0),
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (amount_paid >= 0),
  remaining_amount NUMERIC(14,2) NOT NULL CHECK (remaining_amount >= 0),
  is_final_installment BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'partial', 'paid', 'overdue', 'cancelled', 'settled')),
  overdue_since DATE,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_schedule_contract_installment UNIQUE (contract_id, installment_number),
  CONSTRAINT chk_schedule_paid_lte_due CHECK (amount_paid <= amount_due),
  CONSTRAINT chk_schedule_remaining_math CHECK (remaining_amount = amount_due - amount_paid)
);

CREATE INDEX IF NOT EXISTS idx_schedules_contract ON installment_schedules(contract_id, installment_number);
CREATE INDEX IF NOT EXISTS idx_schedules_due_status ON installment_schedules(due_date, status);
CREATE INDEX IF NOT EXISTS idx_schedules_status ON installment_schedules(status);

CREATE TRIGGER trg_schedules_updated_at
  BEFORE UPDATE ON installment_schedules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Required Table 4: installment_payments
-- Supports down payments, full/partial/advance payments, settlements, reversals, refunds
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS installment_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  payment_reference TEXT NOT NULL UNIQUE CHECK (char_length(trim(payment_reference)) > 0),
  idempotency_key TEXT UNIQUE,
  contract_id UUID NOT NULL REFERENCES installment_contracts(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  currency CHAR(3) NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  allocated_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (allocated_amount >= 0),
  payment_method TEXT NOT NULL
    CHECK (payment_method IN ('cash', 'bank_transfer', 'cheque', 'jazzcash', 'easypaisa', 'card', 'adjustment')),
  payment_type TEXT NOT NULL
    CHECK (payment_type IN ('down_payment', 'installment', 'advance', 'early_settlement', 'reversal', 'refund')),
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'reversed')),
  reverses_payment_id UUID REFERENCES installment_payments(id),
  reversal_reason TEXT,
  received_by_employee_id UUID NOT NULL REFERENCES employees(id),
  approved_by_employee_id UUID REFERENCES employees(id),
  ledger_journal_id UUID REFERENCES journal_entries(id),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_payment_allocated_lte_amount CHECK (allocated_amount <= amount),
  CONSTRAINT chk_reversal_requires_reference
    CHECK (
      (payment_type IN ('reversal', 'refund') AND reverses_payment_id IS NOT NULL AND reversal_reason IS NOT NULL)
      OR payment_type NOT IN ('reversal', 'refund')
    )
);

CREATE INDEX IF NOT EXISTS idx_payments_contract ON installment_payments(contract_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON installment_payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_type_status ON installment_payments(payment_type, status);
CREATE INDEX IF NOT EXISTS idx_payments_reverses ON installment_payments(reverses_payment_id);

-- Ensure a payment can only be reversed or refunded once
CREATE UNIQUE INDEX IF NOT EXISTS uq_single_reversal_per_payment
  ON installment_payments(reverses_payment_id)
  WHERE reverses_payment_id IS NOT NULL AND payment_type IN ('reversal', 'refund');

-- ----------------------------------------------------------------------------
-- Required Table 5: payment_allocations
-- Maps every confirmed payment (or reversal) to exact installment schedule rows
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES installment_payments(id),
  schedule_id UUID NOT NULL REFERENCES installment_schedules(id),
  contract_id UUID NOT NULL REFERENCES installment_contracts(id),
  allocation_type TEXT NOT NULL DEFAULT 'payment'
    CHECK (allocation_type IN ('payment', 'reversal')),
  allocated_amount NUMERIC(14,2) NOT NULL CHECK (allocated_amount > 0),
  reverses_allocation_id UUID REFERENCES payment_allocations(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_allocation_reversal_link
    CHECK (
      (allocation_type = 'reversal' AND reverses_allocation_id IS NOT NULL)
      OR (allocation_type = 'payment' AND reverses_allocation_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_allocations_payment ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_allocations_schedule ON payment_allocations(schedule_id);
CREATE INDEX IF NOT EXISTS idx_allocations_contract ON payment_allocations(contract_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_single_reversal_per_allocation
  ON payment_allocations(reverses_allocation_id)
  WHERE reverses_allocation_id IS NOT NULL;

-- Guard allocation integrity at database level
CREATE OR REPLACE FUNCTION validate_payment_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_payment installment_payments%ROWTYPE;
  v_schedule installment_schedules%ROWTYPE;
  v_orig_alloc payment_allocations%ROWTYPE;
  v_already_allocated NUMERIC(14,2);
BEGIN
  SELECT * INTO v_payment FROM installment_payments WHERE id = NEW.payment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % does not exist', NEW.payment_id;
  END IF;

  IF v_payment.contract_id <> NEW.contract_id THEN
    RAISE EXCEPTION 'Allocation contract_id does not match payment contract_id';
  END IF;

  SELECT * INTO v_schedule FROM installment_schedules WHERE id = NEW.schedule_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Schedule % does not exist', NEW.schedule_id;
  END IF;

  IF v_schedule.contract_id <> NEW.contract_id THEN
    RAISE EXCEPTION 'Allocation contract_id does not match schedule contract_id';
  END IF;

  SELECT COALESCE(SUM(allocated_amount), 0)
    INTO v_already_allocated
  FROM payment_allocations
  WHERE payment_id = NEW.payment_id
    AND allocation_type = NEW.allocation_type;

  IF v_already_allocated + NEW.allocated_amount > v_payment.amount THEN
    RAISE EXCEPTION 'Allocation total (%) exceeds available payment amount (%) for payment %',
      v_already_allocated + NEW.allocated_amount, v_payment.amount, v_payment.receipt_number;
  END IF;

  IF NEW.allocation_type = 'reversal' THEN
    SELECT * INTO v_orig_alloc FROM payment_allocations WHERE id = NEW.reverses_allocation_id;
    IF NOT FOUND OR v_orig_alloc.allocation_type <> 'payment' THEN
      RAISE EXCEPTION 'Invalid original allocation % for reversal', NEW.reverses_allocation_id;
    END IF;
    IF v_orig_alloc.allocated_amount <> NEW.allocated_amount THEN
      RAISE EXCEPTION 'Reversal allocation amount (%) must match original allocation amount (%)',
        NEW.allocated_amount, v_orig_alloc.allocated_amount;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_payment_allocation
  BEFORE INSERT ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION validate_payment_allocation();

-- ----------------------------------------------------------------------------
-- Supporting Audit & Inventory Movement Tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id),
  contract_id UUID REFERENCES installment_contracts(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('sale_out', 'cancellation_restock', 'adjustment')),
  quantity_change INTEGER NOT NULL CHECK (quantity_change <> 0),
  stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
  stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
  performed_by_employee_id UUID REFERENCES employees(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_inventory_math CHECK (stock_before + quantity_change = stock_after)
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON inventory_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_contract ON inventory_movements(contract_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,
  actor_employee_id UUID REFERENCES employees(id),
  before_state JSONB,
  after_state JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action, created_at DESC);

-- Audit product price updates and increment price_version (NEVER touches contracts!)
CREATE OR REPLACE FUNCTION audit_product_price_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.cash_selling_price IS DISTINCT FROM NEW.cash_selling_price
    OR OLD.installment_selling_price IS DISTINCT FROM NEW.installment_selling_price
  THEN
    NEW.price_version := OLD.price_version + 1;
    INSERT INTO audit_logs (entity_type, entity_id, action, before_state, after_state)
    VALUES (
      'product',
      NEW.id,
      'price_updated',
      jsonb_build_object(
        'cash_selling_price', OLD.cash_selling_price,
        'installment_selling_price', OLD.installment_selling_price,
        'price_version', OLD.price_version
      ),
      jsonb_build_object(
        'cash_selling_price', NEW.cash_selling_price,
        'installment_selling_price', NEW.installment_selling_price,
        'price_version', NEW.price_version
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_audit_product_price_change
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION audit_product_price_change();

-- ----------------------------------------------------------------------------
-- Financial Integrity: Prohibit deletion of financial & audit records
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prohibit_financial_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Deletion of financial/audit records from % is strictly prohibited. Use reversal transactions instead.', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_no_delete_contracts
  BEFORE DELETE ON installment_contracts
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_schedules
  BEFORE DELETE ON installment_schedules
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_payments
  BEFORE DELETE ON installment_payments
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_allocations
  BEFORE DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_journal_entries
  BEFORE DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_journal_lines
  BEFORE DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_audit_logs
  BEFORE DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

CREATE TRIGGER trg_no_delete_inventory_movements
  BEFORE DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

-- Prohibit modification of immutable append-only ledger and audit rows
CREATE OR REPLACE FUNCTION prohibit_ledger_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are immutable and cannot be updated.', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_no_update_journal_entries
  BEFORE UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION prohibit_ledger_update();

CREATE TRIGGER trg_no_update_journal_lines
  BEFORE UPDATE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION prohibit_ledger_update();

CREATE TRIGGER trg_no_update_audit_logs
  BEFORE UPDATE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prohibit_ledger_update();

CREATE TRIGGER trg_no_update_inventory_movements
  BEFORE UPDATE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION prohibit_ledger_update();

CREATE TRIGGER trg_no_update_allocations
  BEFORE UPDATE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION prohibit_ledger_update();

-- Allow only status -> 'reversed' on installment_payments (and allocated_amount update during same tx insert/finalization)
CREATE OR REPLACE FUNCTION protect_payment_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.receipt_number IS DISTINCT FROM NEW.receipt_number
    OR OLD.payment_reference IS DISTINCT FROM NEW.payment_reference
    OR OLD.contract_id IS DISTINCT FROM NEW.contract_id
    OR OLD.customer_id IS DISTINCT FROM NEW.customer_id
    OR OLD.currency IS DISTINCT FROM NEW.currency
    OR OLD.amount IS DISTINCT FROM NEW.amount
    OR OLD.payment_method IS DISTINCT FROM NEW.payment_method
    OR OLD.payment_type IS DISTINCT FROM NEW.payment_type
    OR OLD.reverses_payment_id IS DISTINCT FROM NEW.reverses_payment_id
    OR OLD.received_by_employee_id IS DISTINCT FROM NEW.received_by_employee_id
    OR OLD.paid_at IS DISTINCT FROM NEW.paid_at
  THEN
    RAISE EXCEPTION 'Confirmed payment financial attributes are immutable (receipt %). Use reversal transactions.', OLD.receipt_number;
  END IF;

  IF OLD.status = 'reversed' AND NEW.status <> 'reversed' THEN
    RAISE EXCEPTION 'A reversed payment (%) cannot be un-reversed.', OLD.receipt_number;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_payment_immutability
  BEFORE UPDATE ON installment_payments
  FOR EACH ROW EXECUTE FUNCTION protect_payment_immutability();

-- ----------------------------------------------------------------------------
-- Row Level Security (Supabase best practice: enabled by default;
-- server-side service role bypasses RLS after verifying auth & permissions)
-- ----------------------------------------------------------------------------
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE installment_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE installment_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE installment_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
