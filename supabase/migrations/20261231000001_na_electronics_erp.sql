-- ============================================================================
-- NA Electronics — Installment Management ERP Schema Migration
-- Preserves all existing ElectroEase tables & adds complete normalized ERP
-- Currency: PKR | Precision: NUMERIC(14,2) | Primary Keys: UUID
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Sequence for new NA Electronics customer serial numbers (historical max ~1430+)
CREATE SEQUENCE IF NOT EXISTS seq_na_customer_serial START 2200 INCREMENT 1;

-- Helper: updated_at trigger (idempotent)
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. na_users (RBAC profiles linked to Supabase auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_na_users_updated_at
  BEFORE UPDATE ON na_users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Helper to look up active ERP role for current authenticated user
-- NOTE: reads server-managed na_users table, NEVER user_metadata!
CREATE OR REPLACE FUNCTION get_na_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM na_users
  WHERE auth_user_id = (SELECT auth.uid())
    AND is_active = true
  LIMIT 1;
$$;

-- ----------------------------------------------------------------------------
-- 2. business_settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS business_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'NA Electronics',
  id_prefix TEXT NOT NULL DEFAULT 'NA',
  currency CHAR(3) NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  whatsapp_sender_name TEXT NOT NULL DEFAULT 'NA Electronics',
  whatsapp_phone TEXT DEFAULT '',
  reminder_template TEXT NOT NULL DEFAULT 'Dear [Customer Name], this is a friendly reminder regarding your monthly installment payment of PKR [Amount] for [Product]. Your outstanding amount is PKR [Outstanding]. Kindly make your payment. Thank you, NA Electronics.',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  default_due_day SMALLINT NOT NULL DEFAULT 10 CHECK (default_due_day BETWEEN 1 AND 31),
  low_stock_threshold SMALLINT NOT NULL DEFAULT 2 CHECK (low_stock_threshold >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO business_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. na_customers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_number INTEGER NOT NULL UNIQUE,
  customer_code TEXT NOT NULL,
  legacy_customer_code TEXT,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  contact_raw TEXT,
  primary_phone TEXT,
  issued_by TEXT,
  remarks TEXT,
  is_duplicate_code_flagged BOOLEAN NOT NULL DEFAULT false,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_na_customers_active_code
  ON na_customers(customer_code)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_na_customers_name ON na_customers(lower(full_name));
CREATE INDEX IF NOT EXISTS idx_na_customers_phone ON na_customers(primary_phone);
CREATE INDEX IF NOT EXISTS idx_na_customers_active ON na_customers(is_deleted);

CREATE TRIGGER trg_na_customers_updated_at
  BEFORE UPDATE ON na_customers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. customer_guarantors
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_guarantors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES na_customers(id) ON DELETE CASCADE,
  guarantor_order SMALLINT NOT NULL CHECK (guarantor_order IN (1, 2)),
  name TEXT,
  phone TEXT,
  raw_text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id, guarantor_order)
);

CREATE INDEX IF NOT EXISTS idx_guarantors_customer ON customer_guarantors(customer_id);

-- ----------------------------------------------------------------------------
-- 5. na_products
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  brand TEXT,
  model TEXT,
  ram TEXT,
  storage TEXT,
  category TEXT NOT NULL DEFAULT 'Electronics',
  market_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (market_price >= 0),
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_na_products_active ON na_products(is_active);
CREATE INDEX IF NOT EXISTS idx_na_products_brand_model ON na_products(brand, model);

CREATE TRIGGER trg_na_products_updated_at
  BEFORE UPDATE ON na_products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. inventory (Module 9: Stock Inventory)
-- Amount = Quantity * Price; Availability auto-derived
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_number INTEGER NOT NULL UNIQUE,
  product_id UUID REFERENCES na_products(id),
  brand TEXT NOT NULL CHECK (char_length(trim(brand)) > 0),
  model TEXT NOT NULL CHECK (char_length(trim(model)) > 0),
  ram TEXT DEFAULT '',
  storage TEXT DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  amount NUMERIC(14,2) GENERATED ALWAYS AS (quantity * price) STORED,
  availability TEXT GENERATED ALWAYS AS (
    CASE
      WHEN quantity = 0 THEN 'Out of Stock'
      WHEN quantity <= 2 THEN 'Low Stock'
      ELSE 'In Stock'
    END
  ) STORED,
  remarks TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_active ON inventory(is_deleted);
CREATE INDEX IF NOT EXISTS idx_inventory_product ON inventory(product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_brand_model ON inventory(lower(brand), lower(model));

CREATE TRIGGER trg_inventory_updated_at
  BEFORE UPDATE ON inventory
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. sales
-- Preserves exact workbook fields including Market Price, Our Price, Discount, Fine
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES na_customers(id),
  product_id UUID REFERENCES na_products(id),
  inventory_id UUID REFERENCES inventory(id),
  imei_last_4 TEXT,
  product_name TEXT NOT NULL CHECK (char_length(trim(product_name)) > 0),
  delivery_status TEXT NOT NULL DEFAULT 'delivered'
    CHECK (delivery_status IN ('pending', 'delivered', 'cancelled')),
  purchase_date DATE,
  salary_date DATE,
  issued_by TEXT,
  cheque_taken TEXT NOT NULL DEFAULT 'No',
  box_taken TEXT NOT NULL DEFAULT 'No',
  market_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (market_price >= 0),
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  our_price NUMERIC(14,2) CHECK (our_price IS NULL OR our_price >= 0),
  discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  fine NUMERIC(14,2) NOT NULL DEFAULT 0, -- allows historical negative adjustments (e.g. S.No 736: -1000)
  rt_adjustment NUMERIC(14,2) NOT NULL DEFAULT 0,
  final_selling_amount NUMERIC(14,2) GENERATED ALWAYS AS (
    CASE WHEN delivery_status = 'cancelled' THEN 0 ELSE GREATEST(0, selling_price + fine) END
  ) STORED,
  gross_profit NUMERIC(14,2) GENERATED ALWAYS AS (
    CASE WHEN delivery_status = 'cancelled' THEN 0 ELSE (COALESCE(our_price, selling_price) - market_price - discount) END
  ) STORED,
  remarks TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_product ON sales(product_id);
CREATE INDEX IF NOT EXISTS idx_sales_inventory ON sales(inventory_id);
CREATE INDEX IF NOT EXISTS idx_sales_purchase_date ON sales(purchase_date);
CREATE INDEX IF NOT EXISTS idx_sales_delivery_status ON sales(delivery_status);
CREATE INDEX IF NOT EXISTS idx_sales_active ON sales(is_deleted);

CREATE TRIGGER trg_sales_updated_at
  BEFORE UPDATE ON sales
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. na_inventory_transactions (immutable stock movement ledger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id UUID NOT NULL REFERENCES inventory(id),
  sale_id UUID REFERENCES sales(id),
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
    'opening_stock', 'purchase_in', 'sale_out', 'sale_cancel_restock', 'adjustment'
  )),
  quantity_change INTEGER NOT NULL CHECK (quantity_change <> 0),
  quantity_before INTEGER NOT NULL CHECK (quantity_before >= 0),
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  notes TEXT,
  created_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_na_inv_tx_math CHECK (quantity_before + quantity_change = quantity_after)
);

CREATE INDEX IF NOT EXISTS idx_na_inv_tx_inventory ON na_inventory_transactions(inventory_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_na_inv_tx_sale ON na_inventory_transactions(sale_id);

-- ----------------------------------------------------------------------------
-- 9. installment_plans (supports 1..24 months + variable/tiered specs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS installment_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
  due_day SMALLINT NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 31),
  starting_month SMALLINT NOT NULL DEFAULT 1 CHECK (starting_month BETWEEN 1 AND 12),
  starting_year SMALLINT,
  start_date DATE,
  number_of_installments SMALLINT NOT NULL DEFAULT 6 CHECK (number_of_installments BETWEEN 1 AND 24),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  down_payment NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (down_payment >= 0),
  remaining_after_dp NUMERIC(14,2) NOT NULL DEFAULT 0,
  average_installment NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (average_installment >= 0),
  monthly_installment NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monthly_installment >= 0),
  monthly_installment_spec TEXT, -- e.g. '14000*1,10000*5'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_installment_plans_sale ON installment_plans(sale_id);

CREATE TRIGGER trg_installment_plans_updated_at
  BEFORE UPDATE ON installment_plans
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 10. na_installment_schedules (up to 24 rows per plan)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_installment_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES installment_plans(id) ON DELETE CASCADE,
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  installment_number SMALLINT NOT NULL CHECK (installment_number BETWEEN 1 AND 24),
  scheduled_due_date DATE NOT NULL,
  amount_due NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_due >= 0),
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'partial', 'paid', 'overdue', 'cancelled')),
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, installment_number)
);

CREATE INDEX IF NOT EXISTS idx_na_sched_sale ON na_installment_schedules(sale_id, installment_number);
CREATE INDEX IF NOT EXISTS idx_na_sched_due_status ON na_installment_schedules(scheduled_due_date, status);

CREATE TRIGGER trg_na_sched_updated_at
  BEFORE UPDATE ON na_installment_schedules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. payments (append-only payment history; supports partial & multiple payments)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id),
  customer_id UUID NOT NULL REFERENCES na_customers(id),
  installment_number SMALLINT CHECK (installment_number IS NULL OR installment_number BETWEEN 0 AND 24),
  payment_date DATE NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_type TEXT NOT NULL DEFAULT 'installment'
    CHECK (payment_type IN ('down_payment', 'installment', 'advance', 'fine_payment', 'adjustment', 'reversal')),
  payment_method TEXT NOT NULL DEFAULT 'cash'
    CHECK (payment_method IN ('cash', 'bank_transfer', 'jazzcash', 'easypaisa', 'cheque', 'card', 'other')),
  payment_reference TEXT,
  remarks TEXT,
  reverses_payment_id UUID REFERENCES payments(id),
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_type ON payments(payment_type);
CREATE INDEX IF NOT EXISTS idx_payments_reverses ON payments(reverses_payment_id);

-- ----------------------------------------------------------------------------
-- 12. na_payment_allocations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  schedule_id UUID NOT NULL REFERENCES na_installment_schedules(id),
  allocated_amount NUMERIC(14,2) NOT NULL CHECK (allocated_amount > 0),
  allocation_type TEXT NOT NULL DEFAULT 'payment' CHECK (allocation_type IN ('payment', 'reversal')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_na_alloc_payment ON na_payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_na_alloc_schedule ON na_payment_allocations(schedule_id);

-- ----------------------------------------------------------------------------
-- 13. expense_categories (seeded with all 11 workbook defaults)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE CHECK (char_length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO expense_categories (name, sort_order) VALUES
  ('Shop Rent', 1),
  ('Sajawal Salary', 2),
  ('Items Commission', 3),
  ('Shop Maintenance', 4),
  ('KE Bill', 5),
  ('Swiper Charges', 6),
  ('Wifi Fee', 7),
  ('Water, Print & Other', 8),
  ('Profit Distribution', 9),
  ('Equipment & Fixtures', 10),
  ('Sponsorship', 11)
ON CONFLICT (name) DO NOTHING;

CREATE TRIGGER trg_expense_categories_updated_at
  BEFORE UPDATE ON expense_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 14. expenses (Monthly Jan-Dec per year 2025-2032+)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month SMALLINT NOT NULL CHECK (month BETWEEN 1 AND 12),
  category_id UUID NOT NULL REFERENCES expense_categories(id),
  amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  remarks TEXT DEFAULT '',
  created_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_year_month ON expenses(year, month);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category_id);

CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 15. reminders (WhatsApp reminder log — NEVER marks a payment received!)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES na_customers(id),
  sale_id UUID NOT NULL REFERENCES sales(id),
  recipient_phone TEXT NOT NULL,
  message_body TEXT NOT NULL CHECK (char_length(trim(message_body)) > 0),
  channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'sms', 'call')),
  status_snapshot TEXT,
  overdue_amount_snapshot NUMERIC(14,2) NOT NULL DEFAULT 0,
  outstanding_snapshot NUMERIC(14,2) NOT NULL DEFAULT 0,
  sent_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reminders_customer ON reminders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reminders_sale ON reminders(sale_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 16. na_audit_logs (append-only audit trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS na_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id UUID REFERENCES na_users(id),
  actor_email TEXT,
  before_state JSONB,
  after_state JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_na_audit_entity ON na_audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_na_audit_created ON na_audit_logs(created_at DESC);

-- Track Excel imports
CREATE TABLE IF NOT EXISTS import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename TEXT NOT NULL,
  customers_imported INTEGER NOT NULL DEFAULT 0,
  payments_imported INTEGER NOT NULL DEFAULT 0,
  expenses_imported INTEGER NOT NULL DEFAULT 0,
  stock_imported INTEGER NOT NULL DEFAULT 0,
  warnings_count INTEGER NOT NULL DEFAULT 0,
  errors_count INTEGER NOT NULL DEFAULT 0,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  imported_by UUID REFERENCES na_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prohibit deleting or mutating audit logs & inventory transactions
CREATE OR REPLACE FUNCTION prohibit_na_immutable_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are immutable and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_no_delete_na_audit_logs
  BEFORE DELETE ON na_audit_logs
  FOR EACH ROW EXECUTE FUNCTION prohibit_na_immutable_change();
CREATE TRIGGER trg_no_update_na_audit_logs
  BEFORE UPDATE ON na_audit_logs
  FOR EACH ROW EXECUTE FUNCTION prohibit_na_immutable_change();
CREATE TRIGGER trg_no_delete_na_inv_tx
  BEFORE DELETE ON na_inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION prohibit_na_immutable_change();
CREATE TRIGGER trg_no_update_na_inv_tx
  BEFORE UPDATE ON na_inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION prohibit_na_immutable_change();

-- ============================================================================
-- HELPER FUNCTION: Cumulative scheduled amount due for first N installments
-- Handles both fixed monthly installment & tiered specs like '14000*1,10000*5'
-- ============================================================================
CREATE OR REPLACE FUNCTION calc_scheduled_due_for_n(
  p_due_count INTEGER,
  p_monthly_amount NUMERIC,
  p_spec TEXT,
  p_financed_amount NUMERIC,
  p_total_installments INTEGER
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_parts TEXT[];
  v_part TEXT;
  v_amt NUMERIC;
  v_cnt INTEGER;
  v_rem INTEGER := GREATEST(0, p_due_count);
  v_sum NUMERIC := 0;
  v_toks TEXT[];
BEGIN
  IF v_rem <= 0 THEN
    RETURN 0;
  END IF;

  IF p_spec IS NOT NULL AND position('*' IN p_spec) > 0 THEN
    v_parts := string_to_array(replace(p_spec, ' ', ''), ',');
    FOREACH v_part IN ARRAY v_parts LOOP
      EXIT WHEN v_rem <= 0;
      v_toks := string_to_array(v_part, '*');
      IF array_length(v_toks, 1) = 2 THEN
        BEGIN
          v_amt := v_toks[1]::NUMERIC;
          v_cnt := v_toks[2]::INTEGER;
          v_sum := v_sum + LEAST(v_rem, v_cnt) * v_amt;
          v_rem := v_rem - LEAST(v_rem, v_cnt);
        EXCEPTION WHEN OTHERS THEN
          -- ignore malformed segment and fall back below if sum stays 0
          NULL;
        END;
      END IF;
    END LOOP;
    IF v_sum > 0 THEN
      RETURN LEAST(GREATEST(0, p_financed_amount), v_sum);
    END IF;
  END IF;

  IF COALESCE(p_monthly_amount, 0) > 0 THEN
    RETURN LEAST(GREATEST(0, p_financed_amount), p_due_count * p_monthly_amount);
  ELSIF COALESCE(p_total_installments, 0) > 0 THEN
    RETURN LEAST(GREATEST(0, p_financed_amount), (p_financed_amount / p_total_installments) * p_due_count);
  END IF;

  RETURN 0;
END;
$$;

-- ============================================================================
-- VIEW: v_customer_ledger_summary (security_invoker = true)
-- Computes status, remaining, overdue, due dates passed from live transactions
-- ============================================================================
CREATE OR REPLACE VIEW v_customer_ledger_summary
WITH (security_invoker = true)
AS
WITH payment_totals AS (
  SELECT
    p.sale_id,
    COALESCE(SUM(CASE WHEN p.payment_type = 'reversal' THEN -p.amount ELSE p.amount END), 0) AS total_received,
    COALESCE(SUM(CASE WHEN p.payment_type = 'down_payment' AND NOT p.is_reversed THEN p.amount ELSE 0 END), 0) AS dp_received,
    COUNT(*) FILTER (WHERE p.payment_type NOT IN ('down_payment', 'reversal') AND NOT p.is_reversed AND p.amount > 0) AS installments_paid_count
  FROM payments p
  GROUP BY p.sale_id
),
base AS (
  SELECT
    c.id AS customer_id,
    c.serial_number,
    c.customer_code,
    c.legacy_customer_code,
    c.full_name,
    c.contact_raw,
    c.primary_phone,
    c.issued_by,
    c.remarks AS customer_remarks,
    c.is_duplicate_code_flagged,
    s.id AS sale_id,
    s.product_id,
    s.inventory_id,
    s.imei_last_4,
    s.product_name,
    s.delivery_status,
    s.purchase_date,
    s.salary_date,
    s.cheque_taken,
    s.box_taken,
    s.market_price,
    s.selling_price,
    s.our_price,
    s.discount,
    s.fine,
    s.rt_adjustment,
    s.final_selling_amount,
    s.gross_profit,
    s.remarks AS sale_remarks,
    ip.id AS plan_id,
    ip.due_day,
    ip.starting_month,
    ip.starting_year,
    ip.number_of_installments,
    ip.down_payment,
    ip.remaining_after_dp,
    ip.average_installment,
    ip.monthly_installment,
    ip.monthly_installment_spec,
    COALESCE(pt.total_received, 0) AS amount_recovered,
    COALESCE(pt.dp_received, 0) AS dp_paid,
    COALESCE(pt.installments_paid_count, 0) AS installments_paid,
    (s.final_selling_amount - COALESCE(pt.total_received, 0) - s.discount) AS raw_remaining,
    GREATEST(0, s.final_selling_amount - COALESCE(pt.total_received, 0) - s.discount) AS remaining_amount,
    GREATEST(0, -(s.final_selling_amount - COALESCE(pt.total_received, 0) - s.discount)) AS overpaid_amount,
    g1.raw_text AS guarantor_1,
    g2.raw_text AS guarantor_2,
    -- Compute first due year matching Excel formula:
    -- YEAR(purchase_date) + IF(starting_month < MONTH(purchase_date), 1, 0)
    CASE
      WHEN s.purchase_date IS NULL OR ip.starting_month IS NULL THEN NULL
      ELSE COALESCE(
        ip.starting_year,
        EXTRACT(YEAR FROM s.purchase_date)::INTEGER +
          CASE WHEN ip.starting_month < EXTRACT(MONTH FROM s.purchase_date)::INTEGER THEN 1 ELSE 0 END
      )
    END AS first_due_year,
    -- Current Karachi date components
    (now() AT TIME ZONE 'Asia/Karachi')::DATE AS today_pkt
  FROM na_customers c
  JOIN sales s ON s.customer_id = c.id AND s.is_deleted = false
  LEFT JOIN installment_plans ip ON ip.sale_id = s.id
  LEFT JOIN payment_totals pt ON pt.sale_id = s.id
  LEFT JOIN customer_guarantors g1 ON g1.customer_id = c.id AND g1.guarantor_order = 1
  LEFT JOIN customer_guarantors g2 ON g2.customer_id = c.id AND g2.guarantor_order = 2
  WHERE c.is_deleted = false
),
with_due AS (
  SELECT
    b.*,
    CASE
      WHEN b.purchase_date IS NULL OR b.first_due_year IS NULL OR b.number_of_installments IS NULL THEN NULL
      ELSE LEAST(
        b.number_of_installments::INTEGER,
        GREATEST(
          0,
          (EXTRACT(YEAR FROM b.today_pkt)::INTEGER - b.first_due_year) * 12
          + (EXTRACT(MONTH FROM b.today_pkt)::INTEGER - b.starting_month::INTEGER)
          + CASE
              WHEN EXTRACT(DAY FROM b.today_pkt)::INTEGER >
                   LEAST(
                     b.due_day::INTEGER,
                     EXTRACT(DAY FROM (date_trunc('month', b.today_pkt) + interval '1 month - 1 day'))::INTEGER
                   )
              THEN 1 ELSE 0
            END
        )
      )
    END AS due_dates_passed
  FROM base b
),
with_overdue AS (
  SELECT
    wd.*,
    CASE
      WHEN wd.delivery_status IN ('cancelled', 'pending')
        OR wd.remaining_amount < 1
        OR wd.due_dates_passed IS NULL
      THEN 0::NUMERIC(14,2)
      WHEN wd.due_dates_passed >= wd.number_of_installments THEN
        wd.remaining_amount
      ELSE
        ROUND(GREATEST(
          0,
          calc_scheduled_due_for_n(
            wd.due_dates_passed,
            wd.monthly_installment,
            wd.monthly_installment_spec,
            wd.final_selling_amount - wd.down_payment - wd.discount,
            wd.number_of_installments::INTEGER
          ) - GREATEST(0, wd.amount_recovered - wd.down_payment)
        )::NUMERIC, 2)
    END AS overdue_amount
  FROM with_due wd
)
SELECT
  wo.customer_id,
  wo.serial_number,
  wo.customer_code,
  wo.legacy_customer_code,
  wo.full_name,
  wo.contact_raw,
  wo.primary_phone,
  wo.issued_by,
  wo.customer_remarks,
  wo.is_duplicate_code_flagged,
  wo.sale_id,
  wo.product_id,
  wo.inventory_id,
  wo.imei_last_4,
  wo.product_name,
  wo.delivery_status,
  wo.purchase_date,
  wo.salary_date,
  wo.cheque_taken,
  wo.box_taken,
  wo.market_price,
  wo.selling_price,
  wo.our_price,
  wo.discount,
  wo.fine,
  wo.rt_adjustment,
  wo.final_selling_amount,
  wo.gross_profit,
  wo.sale_remarks,
  wo.plan_id,
  wo.due_day,
  wo.starting_month,
  wo.first_due_year,
  wo.number_of_installments,
  wo.down_payment,
  wo.remaining_after_dp,
  wo.average_installment,
  wo.monthly_installment,
  wo.monthly_installment_spec,
  wo.amount_recovered,
  wo.dp_paid,
  wo.installments_paid,
  wo.raw_remaining,
  wo.remaining_amount,
  wo.overpaid_amount,
  wo.guarantor_1,
  wo.guarantor_2,
  wo.due_dates_passed,
  wo.overdue_amount,
  CASE
    WHEN wo.delivery_status = 'cancelled' THEN 'CANCELLED'
    WHEN wo.delivery_status = 'pending' THEN 'PENDING'
    WHEN (wo.selling_price = 0 OR wo.due_dates_passed IS NULL) THEN
      CASE WHEN wo.selling_price > 0 AND wo.remaining_amount < 1 THEN 'PAID' ELSE 'CHECK DATA' END
    WHEN wo.remaining_amount < 1 THEN 'PAID'
    WHEN wo.overdue_amount >= 1 THEN 'OVERDUE'
    ELSE 'ON TRACK'
  END AS status,
  CASE
    WHEN wo.delivery_status IN ('cancelled', 'pending') OR wo.remaining_amount < 1 OR wo.due_dates_passed IS NULL THEN NULL
    WHEN wo.due_dates_passed >= wo.number_of_installments THEN 'Term ended'
    ELSE to_char(
      make_date(
        GREATEST(
          (EXTRACT(YEAR FROM wo.today_pkt)::INTEGER * 12 + EXTRACT(MONTH FROM wo.today_pkt)::INTEGER - 1 +
            CASE WHEN EXTRACT(DAY FROM wo.today_pkt)::INTEGER > wo.due_day::INTEGER THEN 1 ELSE 0 END),
          (wo.first_due_year * 12 + wo.starting_month::INTEGER - 1)
        ) / 12,
        (GREATEST(
          (EXTRACT(YEAR FROM wo.today_pkt)::INTEGER * 12 + EXTRACT(MONTH FROM wo.today_pkt)::INTEGER - 1 +
            CASE WHEN EXTRACT(DAY FROM wo.today_pkt)::INTEGER > wo.due_day::INTEGER THEN 1 ELSE 0 END),
          (wo.first_due_year * 12 + wo.starting_month::INTEGER - 1)
        ) % 12) + 1,
        LEAST(
          wo.due_day::INTEGER,
          EXTRACT(DAY FROM (
            make_date(
              GREATEST(
                (EXTRACT(YEAR FROM wo.today_pkt)::INTEGER * 12 + EXTRACT(MONTH FROM wo.today_pkt)::INTEGER - 1 +
                  CASE WHEN EXTRACT(DAY FROM wo.today_pkt)::INTEGER > wo.due_day::INTEGER THEN 1 ELSE 0 END),
                (wo.first_due_year * 12 + wo.starting_month::INTEGER - 1)
              ) / 12,
              (GREATEST(
                (EXTRACT(YEAR FROM wo.today_pkt)::INTEGER * 12 + EXTRACT(MONTH FROM wo.today_pkt)::INTEGER - 1 +
                  CASE WHEN EXTRACT(DAY FROM wo.today_pkt)::INTEGER > wo.due_day::INTEGER THEN 1 ELSE 0 END),
                (wo.first_due_year * 12 + wo.starting_month::INTEGER - 1)
              ) % 12) + 1,
              1
            ) + interval '1 month - 1 day'
          ))::INTEGER
        )
      ),
      'YYYY-MM-DD'
    )
  END AS next_due_date
FROM with_overdue wo;

-- ============================================================================
-- VIEW: v_yearly_financial_statement (2025..2032, security_invoker = true)
-- Net Profit = Gross Profit - Expenses
-- ============================================================================
CREATE OR REPLACE VIEW v_yearly_financial_statement
WITH (security_invoker = true)
AS
WITH years AS (
  SELECT generate_series(2025, 2032) AS year
),
sales_by_year AS (
  SELECT
    EXTRACT(YEAR FROM v.purchase_date)::INTEGER AS year,
    COUNT(*)::INTEGER AS customer_count,
    COALESCE(SUM(v.remaining_amount), 0) AS outstanding,
    COALESCE(SUM(v.gross_profit), 0) AS gross_profit
  FROM v_customer_ledger_summary v
  WHERE v.purchase_date IS NOT NULL
  GROUP BY EXTRACT(YEAR FROM v.purchase_date)::INTEGER
),
expenses_by_year AS (
  SELECT
    e.year,
    COALESCE(SUM(e.amount), 0) AS total_expenses
  FROM expenses e
  GROUP BY e.year
)
SELECT
  y.year,
  COALESCE(sy.outstanding, 0)::NUMERIC(14,2) AS outstanding,
  COALESCE(sy.gross_profit, 0)::NUMERIC(14,2) AS gross_profit,
  COALESCE(ey.total_expenses, 0)::NUMERIC(14,2) AS expenses,
  (COALESCE(sy.gross_profit, 0) - COALESCE(ey.total_expenses, 0))::NUMERIC(14,2) AS net_profit,
  COALESCE(sy.customer_count, 0)::INTEGER AS customer_count
FROM years y
LEFT JOIN sales_by_year sy ON sy.year = y.year
LEFT JOIN expenses_by_year ey ON ey.year = y.year
ORDER BY y.year;

-- ============================================================================
-- ATOMIC RPC: record_na_payment
-- Records payment (supports partial, multiple, advance) + FIFO schedule alloc
-- ============================================================================
CREATE OR REPLACE FUNCTION record_na_payment(
  p_sale_id UUID,
  p_amount NUMERIC,
  p_payment_date DATE,
  p_payment_type TEXT DEFAULT 'installment',
  p_payment_method TEXT DEFAULT 'cash',
  p_payment_reference TEXT DEFAULT NULL,
  p_installment_number SMALLINT DEFAULT NULL,
  p_remarks TEXT DEFAULT NULL,
  p_actor_user_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_sale sales%ROWTYPE;
  v_plan installment_plans%ROWTYPE;
  v_payment_id UUID;
  v_total_paid NUMERIC(14,2);
  v_remaining NUMERIC(14,2);
  v_to_alloc NUMERIC(14,2);
  v_sched RECORD;
  v_alloc NUMERIC(14,2);
  v_new_paid NUMERIC(14,2);
  v_new_status TEXT;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT * INTO v_sale FROM sales WHERE id = p_sale_id AND is_deleted = false FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale % not found.', p_sale_id;
  END IF;
  IF v_sale.delivery_status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot record payment on a cancelled sale.';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN payment_type = 'reversal' THEN -amount ELSE amount END), 0)
    INTO v_total_paid
  FROM payments
  WHERE sale_id = p_sale_id;

  v_remaining := GREATEST(0, v_sale.final_selling_amount - v_total_paid - v_sale.discount);
  IF p_payment_type NOT IN ('fine_payment', 'adjustment') AND p_amount > v_remaining AND v_remaining >= 0 THEN
    RAISE EXCEPTION 'Payment amount (PKR %) exceeds remaining balance (PKR %).', p_amount, v_remaining;
  END IF;

  INSERT INTO payments (
    sale_id, customer_id, installment_number, payment_date, amount,
    payment_type, payment_method, payment_reference, remarks, created_by
  )
  VALUES (
    p_sale_id, v_sale.customer_id, p_installment_number, COALESCE(p_payment_date, CURRENT_DATE), ROUND(p_amount, 2),
    p_payment_type, p_payment_method, p_payment_reference, p_remarks, p_actor_user_id
  )
  RETURNING id INTO v_payment_id;

  -- Allocate FIFO to open schedules for installment / advance payments
  IF p_payment_type IN ('installment', 'advance') THEN
    SELECT * INTO v_plan FROM installment_plans WHERE sale_id = p_sale_id;
    IF FOUND THEN
      v_to_alloc := ROUND(p_amount, 2);
      FOR v_sched IN
        SELECT * FROM na_installment_schedules
        WHERE plan_id = v_plan.id AND status IN ('pending', 'partial', 'overdue')
        ORDER BY
          CASE WHEN p_installment_number IS NOT NULL AND installment_number = p_installment_number THEN 0 ELSE 1 END,
          installment_number ASC
        FOR UPDATE
      LOOP
        EXIT WHEN v_to_alloc <= 0;
        v_alloc := LEAST(v_to_alloc, GREATEST(0, v_sched.amount_due - v_sched.amount_paid));
        IF v_alloc > 0 THEN
          v_new_paid := v_sched.amount_paid + v_alloc;
          v_new_status := CASE
            WHEN v_new_paid >= v_sched.amount_due THEN 'paid'
            WHEN v_sched.scheduled_due_date < CURRENT_DATE THEN 'overdue'
            ELSE 'partial'
          END;
          UPDATE na_installment_schedules
          SET amount_paid = v_new_paid, status = v_new_status
          WHERE id = v_sched.id;

          INSERT INTO na_payment_allocations (payment_id, schedule_id, allocated_amount, allocation_type)
          VALUES (v_payment_id, v_sched.id, v_alloc, 'payment');

          v_to_alloc := v_to_alloc - v_alloc;
        END IF;
      END LOOP;
    END IF;
  END IF;

  INSERT INTO na_audit_logs (entity_type, entity_id, action, actor_user_id, actor_email, after_state)
  VALUES (
    'payment', v_payment_id::TEXT, 'payment_recorded', p_actor_user_id, p_actor_email,
    jsonb_build_object('sale_id', p_sale_id, 'amount', p_amount, 'payment_type', p_payment_type, 'payment_date', p_payment_date, 'reference', p_payment_reference)
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'sale_id', p_sale_id,
    'amount', ROUND(p_amount, 2),
    'new_remaining', GREATEST(0, v_remaining - ROUND(p_amount, 2))
  );
END;
$$;

-- ============================================================================
-- ATOMIC RPC: deduct_inventory_for_sale (prevents negative stock!)
-- ============================================================================
CREATE OR REPLACE FUNCTION adjust_inventory_stock(
  p_inventory_id UUID,
  p_quantity_change INTEGER,
  p_transaction_type TEXT,
  p_sale_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_actor_user_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_inv inventory%ROWTYPE;
  v_after INTEGER;
BEGIN
  IF p_quantity_change = 0 THEN
    RAISE EXCEPTION 'Quantity change cannot be zero.';
  END IF;

  SELECT * INTO v_inv FROM inventory WHERE id = p_inventory_id AND is_deleted = false FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item % not found.', p_inventory_id;
  END IF;

  v_after := v_inv.quantity + p_quantity_change;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for % %. Available: %, requested change: %.',
      v_inv.brand, v_inv.model, v_inv.quantity, p_quantity_change;
  END IF;

  UPDATE inventory SET quantity = v_after WHERE id = p_inventory_id;

  INSERT INTO na_inventory_transactions (
    inventory_id, sale_id, transaction_type, quantity_change,
    quantity_before, quantity_after, notes, created_by
  )
  VALUES (
    p_inventory_id, p_sale_id, p_transaction_type, p_quantity_change,
    v_inv.quantity, v_after, p_notes, p_actor_user_id
  );

  INSERT INTO na_audit_logs (entity_type, entity_id, action, actor_user_id, actor_email, before_state, after_state)
  VALUES (
    'inventory', p_inventory_id::TEXT, p_transaction_type, p_actor_user_id, p_actor_email,
    jsonb_build_object('quantity', v_inv.quantity),
    jsonb_build_object('quantity', v_after, 'change', p_quantity_change)
  );

  RETURN jsonb_build_object(
    'inventory_id', p_inventory_id,
    'quantity_before', v_inv.quantity,
    'quantity_after', v_after
  );
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) on ALL new tables
-- Admin: full access | Staff: operational read/create/update (no destructive deletes, no settings/user management)
-- ============================================================================
ALTER TABLE na_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE na_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_guarantors ENABLE ROW LEVEL SECURITY;
ALTER TABLE na_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE na_inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE installment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE na_installment_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE na_payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE na_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;

-- na_users policies: user can see own profile; admin can manage all
CREATE POLICY na_users_select ON na_users FOR SELECT TO authenticated
  USING (auth_user_id = (SELECT auth.uid()) OR get_na_user_role() = 'admin');
CREATE POLICY na_users_admin_insert ON na_users FOR INSERT TO authenticated
  WITH CHECK (get_na_user_role() = 'admin');
CREATE POLICY na_users_admin_update ON na_users FOR UPDATE TO authenticated
  USING (get_na_user_role() = 'admin') WITH CHECK (get_na_user_role() = 'admin');

-- business_settings policies: staff/admin read, admin update
CREATE POLICY settings_select ON business_settings FOR SELECT TO authenticated
  USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY settings_admin_update ON business_settings FOR UPDATE TO authenticated
  USING (get_na_user_role() = 'admin') WITH CHECK (get_na_user_role() = 'admin');

-- Operational tables: staff & admin read/insert/update; admin delete where applicable
-- (payments & na_payment_allocations are append-only: use reversal entries, never hard delete)
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'na_customers', 'customer_guarantors', 'na_products', 'inventory',
    'sales', 'installment_plans', 'na_installment_schedules', 'reminders'
  ] LOOP
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_na_user_role() IN (''admin'', ''staff''));', v_tbl || '_select', v_tbl);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_na_user_role() IN (''admin'', ''staff''));', v_tbl || '_insert', v_tbl);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (get_na_user_role() IN (''admin'', ''staff'')) WITH CHECK (get_na_user_role() IN (''admin'', ''staff''));', v_tbl || '_update', v_tbl);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO authenticated USING (get_na_user_role() = ''admin'');', v_tbl || '_delete', v_tbl);
  END LOOP;
END $$;

CREATE POLICY payments_select ON payments FOR SELECT TO authenticated USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY payments_insert ON payments FOR INSERT TO authenticated WITH CHECK (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY payments_update ON payments FOR UPDATE TO authenticated USING (get_na_user_role() = 'admin') WITH CHECK (get_na_user_role() = 'admin');

CREATE POLICY na_payment_allocations_select ON na_payment_allocations FOR SELECT TO authenticated USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY na_payment_allocations_insert ON na_payment_allocations FOR INSERT TO authenticated WITH CHECK (get_na_user_role() IN ('admin', 'staff'));

-- Additional FK indexes for Supabase performance advisor hygiene
CREATE INDEX IF NOT EXISTS idx_na_customers_deleted_by ON na_customers(deleted_by);
CREATE INDEX IF NOT EXISTS idx_sales_created_by ON sales(created_by);
CREATE INDEX IF NOT EXISTS idx_payments_created_by ON payments(created_by);
CREATE INDEX IF NOT EXISTS idx_expenses_created_by ON expenses(created_by);
CREATE INDEX IF NOT EXISTS idx_reminders_sent_by ON reminders(sent_by);
CREATE INDEX IF NOT EXISTS idx_na_inv_tx_created_by ON na_inventory_transactions(created_by);
CREATE INDEX IF NOT EXISTS idx_na_audit_actor ON na_audit_logs(actor_user_id);
CREATE INDEX IF NOT EXISTS idx_import_batches_by ON import_batches(imported_by);

-- Financial/Admin-restricted tables: expenses, expense_categories, import_batches
CREATE POLICY exp_cat_select ON expense_categories FOR SELECT TO authenticated USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY exp_cat_admin_all ON expense_categories FOR ALL TO authenticated
  USING (get_na_user_role() = 'admin') WITH CHECK (get_na_user_role() = 'admin');

CREATE POLICY expenses_select ON expenses FOR SELECT TO authenticated USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY expenses_admin_insert ON expenses FOR INSERT TO authenticated WITH CHECK (get_na_user_role() = 'admin');
CREATE POLICY expenses_admin_update ON expenses FOR UPDATE TO authenticated
  USING (get_na_user_role() = 'admin') WITH CHECK (get_na_user_role() = 'admin');
CREATE POLICY expenses_admin_delete ON expenses FOR DELETE TO authenticated USING (get_na_user_role() = 'admin');

CREATE POLICY import_batches_select ON import_batches FOR SELECT TO authenticated USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY import_batches_admin_insert ON import_batches FOR INSERT TO authenticated WITH CHECK (get_na_user_role() = 'admin');

-- Append-only logs & inventory tx: read for staff/admin, insert for staff/admin
CREATE POLICY na_inv_tx_select ON na_inventory_transactions FOR SELECT TO authenticated USING (get_na_user_role() IN ('admin', 'staff'));
CREATE POLICY na_inv_tx_insert ON na_inventory_transactions FOR INSERT TO authenticated WITH CHECK (get_na_user_role() IN ('admin', 'staff'));

CREATE POLICY na_audit_select ON na_audit_logs FOR SELECT TO authenticated USING (get_na_user_role() = 'admin');
CREATE POLICY na_audit_insert ON na_audit_logs FOR INSERT TO authenticated WITH CHECK (get_na_user_role() IN ('admin', 'staff'));

-- Bootstrap helper: allows ONLY the very first signed-up auth user to claim admin role.
-- Once at least 1 row exists in na_users, this function strictly rejects all calls.
CREATE OR REPLACE FUNCTION bootstrap_first_admin(p_full_name TEXT DEFAULT 'NA Electronics Admin')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_email TEXT;
  v_user na_users%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  -- Serialize concurrent bootstrap attempts
  PERFORM pg_advisory_xact_lock(918273645);

  SELECT * INTO v_user FROM na_users WHERE auth_user_id = v_uid;
  IF FOUND THEN
    RETURN to_jsonb(v_user);
  END IF;

  IF EXISTS (SELECT 1 FROM na_users) THEN
    RAISE EXCEPTION 'An administrator account already exists. Ask your administrator to add your user account.';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  INSERT INTO na_users (auth_user_id, email, full_name, role, is_active)
  VALUES (v_uid, COALESCE(v_email, 'admin@naelectronics.local'), COALESCE(NULLIF(trim(p_full_name), ''), 'Administrator'), 'admin', true)
  RETURNING * INTO v_user;

  INSERT INTO na_audit_logs (entity_type, entity_id, action, actor_user_id, actor_email, after_state)
  VALUES ('na_user', v_user.id::TEXT, 'bootstrap_admin_created', v_user.id, v_user.email, jsonb_build_object('role', 'admin'));

  RETURN to_jsonb(v_user);
END;
$$;

-- ============================================================================
-- ATOMIC RPC: create_na_customer_sale
-- Creates customer, guarantors, sale, installment plan, schedule rows,
-- optional inventory deduction (preventing negative stock), optional down
-- payment, and audit log inside ONE transaction.
-- ============================================================================
CREATE OR REPLACE FUNCTION create_na_customer_sale(
  p_payload JSONB,
  p_actor_user_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_serial INTEGER;
  v_purchase_date DATE;
  v_month_abbr TEXT;
  v_customer_code TEXT;
  v_customer_id UUID;
  v_sale_id UUID;
  v_plan_id UUID;
  v_inventory_id UUID;
  v_delivery_status TEXT;
  v_market_price NUMERIC(14,2);
  v_selling_price NUMERIC(14,2);
  v_our_price NUMERIC(14,2);
  v_discount NUMERIC(14,2);
  v_fine NUMERIC(14,2);
  v_dp NUMERIC(14,2);
  v_num_inst SMALLINT;
  v_due_day SMALLINT;
  v_start_month SMALLINT;
  v_start_year SMALLINT;
  v_monthly NUMERIC(14,2);
  v_spec TEXT;
  v_financed NUMERIC(14,2);
  v_avg NUMERIC(14,2);
  v_sched_i INTEGER;
  v_sched_due_date DATE;
  v_sched_amt NUMERIC(14,2);
  v_cum_prev NUMERIC(14,2) := 0;
  v_cum_curr NUMERIC(14,2);
  v_y INTEGER;
  v_m INTEGER;
  v_d INTEGER;
  v_prefix TEXT;
  v_dp_date DATE;
  v_dp_method TEXT;
  v_g1 TEXT;
  v_g2 TEXT;
BEGIN
  SELECT COALESCE(id_prefix, 'NA') INTO v_prefix FROM business_settings WHERE id = 1;
  v_prefix := COALESCE(v_prefix, 'NA');

  v_serial := NULLIF(p_payload->>'serial_number', '')::INTEGER;
  IF v_serial IS NULL THEN
    SELECT GREATEST(nextval('seq_na_customer_serial'), COALESCE((SELECT MAX(serial_number) + 1 FROM na_customers), 2200))
      INTO v_serial;
  END IF;

  v_purchase_date := COALESCE(NULLIF(p_payload->>'purchase_date', '')::DATE, (now() AT TIME ZONE 'Asia/Karachi')::DATE);
  v_month_abbr := upper(to_char(v_purchase_date, 'Mon'));
  v_customer_code := COALESCE(
    NULLIF(trim(p_payload->>'customer_code'), ''),
    EXTRACT(YEAR FROM v_purchase_date)::TEXT || '-' || v_prefix || '-' || v_month_abbr || '-' || lpad(v_serial::TEXT, 4, '0')
  );

  INSERT INTO na_customers (
    serial_number, customer_code, full_name, contact_raw, primary_phone, issued_by, remarks
  ) VALUES (
    v_serial,
    v_customer_code,
    trim(p_payload->>'full_name'),
    NULLIF(trim(p_payload->>'contact_raw'), ''),
    NULLIF(trim(p_payload->>'primary_phone'), ''),
    NULLIF(trim(p_payload->>'issued_by'), ''),
    NULLIF(trim(p_payload->>'remarks'), '')
  )
  RETURNING id INTO v_customer_id;

  v_g1 := trim(COALESCE(p_payload->>'guarantor_1', ''));
  IF v_g1 <> '' THEN
    INSERT INTO customer_guarantors (customer_id, guarantor_order, name, raw_text)
    VALUES (v_customer_id, 1, v_g1, v_g1);
  END IF;

  v_g2 := trim(COALESCE(p_payload->>'guarantor_2', ''));
  IF v_g2 <> '' THEN
    INSERT INTO customer_guarantors (customer_id, guarantor_order, name, raw_text)
    VALUES (v_customer_id, 2, v_g2, v_g2);
  END IF;

  v_inventory_id := NULLIF(p_payload->>'inventory_id', '')::UUID;
  v_delivery_status := COALESCE(NULLIF(lower(trim(p_payload->>'delivery_status')), ''), 'delivered');
  v_market_price := COALESCE(NULLIF(p_payload->>'market_price', '')::NUMERIC, 0);
  v_selling_price := COALESCE(NULLIF(p_payload->>'selling_price', '')::NUMERIC, 0);
  v_our_price := NULLIF(p_payload->>'our_price', '')::NUMERIC;
  v_discount := COALESCE(NULLIF(p_payload->>'discount', '')::NUMERIC, 0);
  v_fine := COALESCE(NULLIF(p_payload->>'fine', '')::NUMERIC, 0);
  v_dp := COALESCE(NULLIF(p_payload->>'down_payment', '')::NUMERIC, 0);
  v_num_inst := GREATEST(1, LEAST(24, COALESCE(NULLIF(p_payload->>'number_of_installments', '')::SMALLINT, 6)));
  v_due_day := GREATEST(1, LEAST(31, COALESCE(NULLIF(p_payload->>'due_day', '')::SMALLINT, 10)));
  v_start_month := COALESCE(
    NULLIF(p_payload->>'starting_month', '')::SMALLINT,
    CASE WHEN EXTRACT(MONTH FROM v_purchase_date)::SMALLINT = 12 THEN 1 ELSE EXTRACT(MONTH FROM v_purchase_date)::SMALLINT + 1 END
  );
  v_start_year := COALESCE(
    NULLIF(p_payload->>'starting_year', '')::SMALLINT,
    EXTRACT(YEAR FROM v_purchase_date)::SMALLINT + CASE WHEN v_start_month < EXTRACT(MONTH FROM v_purchase_date)::SMALLINT THEN 1 ELSE 0 END
  );
  v_spec := NULLIF(trim(p_payload->>'monthly_installment_spec'), '');
  v_financed := GREATEST(0, (v_selling_price + v_fine) - v_dp - v_discount);
  v_avg := ROUND(v_financed / v_num_inst, 2);
  v_monthly := COALESCE(NULLIF(p_payload->>'monthly_installment', '')::NUMERIC, v_avg);

  INSERT INTO sales (
    customer_id, inventory_id, imei_last_4, product_name, delivery_status,
    purchase_date, salary_date, issued_by, cheque_taken, box_taken,
    market_price, selling_price, our_price, discount, fine, rt_adjustment,
    remarks, created_by
  ) VALUES (
    v_customer_id,
    v_inventory_id,
    NULLIF(trim(p_payload->>'imei_last_4'), ''),
    trim(p_payload->>'product_name'),
    v_delivery_status,
    v_purchase_date,
    NULLIF(p_payload->>'salary_date', '')::DATE,
    NULLIF(trim(p_payload->>'issued_by'), ''),
    COALESCE(NULLIF(trim(p_payload->>'cheque_taken'), ''), 'No'),
    COALESCE(NULLIF(trim(p_payload->>'box_taken'), ''), 'No'),
    v_market_price,
    v_selling_price,
    v_our_price,
    v_discount,
    v_fine,
    COALESCE(NULLIF(p_payload->>'rt_adjustment', '')::NUMERIC, 0),
    NULLIF(trim(p_payload->>'remarks'), ''),
    p_actor_user_id
  )
  RETURNING id INTO v_sale_id;

  -- Deduct stock automatically if linked to inventory & delivered
  IF v_inventory_id IS NOT NULL AND v_delivery_status = 'delivered' THEN
    PERFORM adjust_inventory_stock(
      v_inventory_id, -1, 'sale_out', v_sale_id,
      'Delivered sale to ' || v_customer_code, p_actor_user_id, p_actor_email
    );
  END IF;

  INSERT INTO installment_plans (
    sale_id, due_day, starting_month, starting_year, start_date,
    number_of_installments, total_amount, down_payment, remaining_after_dp,
    average_installment, monthly_installment, monthly_installment_spec
  ) VALUES (
    v_sale_id, v_due_day, v_start_month, v_start_year, make_date(v_start_year, v_start_month, 1),
    v_num_inst, v_selling_price + v_fine, v_dp, v_selling_price - v_dp,
    v_avg, v_monthly, v_spec
  )
  RETURNING id INTO v_plan_id;

  -- Generate up to 24 installment schedules
  FOR v_sched_i IN 1..v_num_inst LOOP
    v_y := ((v_start_year * 12 + v_start_month - 1) + (v_sched_i - 1)) / 12;
    v_m := (((v_start_year * 12 + v_start_month - 1) + (v_sched_i - 1)) % 12) + 1;
    v_d := LEAST(v_due_day, EXTRACT(DAY FROM (make_date(v_y, v_m, 1) + interval '1 month - 1 day'))::INTEGER);
    v_sched_due_date := make_date(v_y, v_m, v_d);

    IF v_sched_i = v_num_inst THEN
      v_sched_amt := GREATEST(0, v_financed - v_cum_prev);
    ELSE
      v_cum_curr := calc_scheduled_due_for_n(v_sched_i, v_monthly, v_spec, v_financed, v_num_inst);
      v_sched_amt := GREATEST(0, v_cum_curr - v_cum_prev);
      v_cum_prev := v_cum_prev + v_sched_amt;
    END IF;

    INSERT INTO na_installment_schedules (
      plan_id, sale_id, installment_number, scheduled_due_date, amount_due, status
    ) VALUES (
      v_plan_id, v_sale_id, v_sched_i, v_sched_due_date, v_sched_amt,
      CASE WHEN v_delivery_status = 'cancelled' THEN 'cancelled' ELSE 'pending' END
    );
  END LOOP;

  -- Record down payment if > 0
  IF v_dp > 0 AND v_delivery_status <> 'cancelled' THEN
    v_dp_date := COALESCE(NULLIF(p_payload->>'down_payment_date', '')::DATE, v_purchase_date);
    v_dp_method := COALESCE(NULLIF(lower(trim(p_payload->>'down_payment_method')), ''), 'cash');
    INSERT INTO payments (
      sale_id, customer_id, installment_number, payment_date, amount,
      payment_type, payment_method, payment_reference, remarks, created_by
    ) VALUES (
      v_sale_id, v_customer_id, 0, v_dp_date, v_dp,
      'down_payment', v_dp_method, 'DP-' || v_customer_code, 'Down payment recorded at sale creation', p_actor_user_id
    );
  END IF;

  INSERT INTO na_audit_logs (entity_type, entity_id, action, actor_user_id, actor_email, after_state)
  VALUES (
    'customer_sale', v_sale_id::TEXT, 'customer_sale_created', p_actor_user_id, p_actor_email,
    jsonb_build_object('customer_code', v_customer_code, 'serial_number', v_serial, 'selling_price', v_selling_price, 'down_payment', v_dp)
  );

  RETURN jsonb_build_object(
    'customer_id', v_customer_id,
    'customer_code', v_customer_code,
    'serial_number', v_serial,
    'sale_id', v_sale_id,
    'plan_id', v_plan_id
  );
END;
$$;

-- ============================================================================
-- ATOMIC RPC: reverse_na_payment (linked reversal; never deletes history)
-- ============================================================================
CREATE OR REPLACE FUNCTION reverse_na_payment(
  p_payment_id UUID,
  p_reason TEXT,
  p_actor_user_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_orig payments%ROWTYPE;
  v_rev_id UUID;
  v_alloc RECORD;
BEGIN
  SELECT * INTO v_orig FROM payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % not found.', p_payment_id;
  END IF;
  IF v_orig.payment_type = 'reversal' THEN
    RAISE EXCEPTION 'Cannot reverse a reversal entry.';
  END IF;
  IF v_orig.is_reversed THEN
    RAISE EXCEPTION 'Payment % is already reversed.', p_payment_id;
  END IF;

  UPDATE payments SET is_reversed = true WHERE id = p_payment_id;

  INSERT INTO payments (
    sale_id, customer_id, installment_number, payment_date, amount,
    payment_type, payment_method, payment_reference, remarks, reverses_payment_id, created_by
  ) VALUES (
    v_orig.sale_id, v_orig.customer_id, v_orig.installment_number,
    (now() AT TIME ZONE 'Asia/Karachi')::DATE, v_orig.amount,
    'reversal', v_orig.payment_method, 'REV-' || COALESCE(v_orig.payment_reference, substr(v_orig.id::TEXT, 1, 8)),
    COALESCE(NULLIF(trim(p_reason), ''), 'Payment reversal'), p_payment_id, p_actor_user_id
  )
  RETURNING id INTO v_rev_id;

  FOR v_alloc IN
    SELECT * FROM na_payment_allocations WHERE payment_id = p_payment_id AND allocation_type = 'payment'
  LOOP
    UPDATE na_installment_schedules
    SET amount_paid = GREATEST(0, amount_paid - v_alloc.allocated_amount),
        status = CASE
          WHEN GREATEST(0, amount_paid - v_alloc.allocated_amount) >= amount_due THEN 'paid'
          WHEN GREATEST(0, amount_paid - v_alloc.allocated_amount) > 0 THEN 'partial'
          WHEN scheduled_due_date < (now() AT TIME ZONE 'Asia/Karachi')::DATE THEN 'overdue'
          ELSE 'pending'
        END
    WHERE id = v_alloc.schedule_id;

    INSERT INTO na_payment_allocations (payment_id, schedule_id, allocated_amount, allocation_type)
    VALUES (v_rev_id, v_alloc.schedule_id, v_alloc.allocated_amount, 'reversal');
  END LOOP;

  INSERT INTO na_audit_logs (entity_type, entity_id, action, actor_user_id, actor_email, after_state)
  VALUES (
    'payment', v_rev_id::TEXT, 'payment_reversed', p_actor_user_id, p_actor_email,
    jsonb_build_object('reverses_payment_id', p_payment_id, 'amount', v_orig.amount, 'reason', p_reason)
  );

  RETURN jsonb_build_object('reversal_payment_id', v_rev_id, 'reversed_payment_id', p_payment_id, 'amount', v_orig.amount);
END;
$$;

-- Restrict RPC execution & grant authenticated sequence access
REVOKE ALL ON FUNCTION get_na_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_na_user_role() TO authenticated, service_role;
REVOKE ALL ON FUNCTION bootstrap_first_admin(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bootstrap_first_admin(TEXT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION record_na_payment(UUID, NUMERIC, DATE, TEXT, TEXT, TEXT, SMALLINT, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_na_payment(UUID, NUMERIC, DATE, TEXT, TEXT, TEXT, SMALLINT, TEXT, UUID, TEXT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION adjust_inventory_stock(UUID, INTEGER, TEXT, UUID, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION adjust_inventory_stock(UUID, INTEGER, TEXT, UUID, TEXT, UUID, TEXT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION create_na_customer_sale(JSONB, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_na_customer_sale(JSONB, UUID, TEXT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION reverse_na_payment(UUID, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reverse_na_payment(UUID, TEXT, UUID, TEXT) TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE seq_na_customer_serial TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  na_users, business_settings, na_customers, customer_guarantors, na_products,
  inventory, na_inventory_transactions, sales, installment_plans,
  na_installment_schedules, payments, na_payment_allocations,
  expense_categories, expenses, reminders, na_audit_logs, import_batches
TO authenticated, service_role;
GRANT SELECT ON v_customer_ledger_summary, v_yearly_financial_statement TO authenticated, service_role;
