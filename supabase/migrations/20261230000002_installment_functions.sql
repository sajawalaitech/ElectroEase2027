-- ============================================================================
-- ElectroEase ERP — Installment Engine Calculation & Transactional RPCs
-- All calculations use exact integer paisa arithmetic (1 PKR = 100 paisa)
-- All financial mutations acquire row-level locks (FOR UPDATE) inside
-- atomic transactions with full double-entry accounting ledger entries.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal helper: resolve Cash/Bank/Digital asset account code by method
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION resolve_payment_account_code(p_method TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  CASE p_method
    WHEN 'cash' THEN RETURN '1010';
    WHEN 'bank_transfer', 'cheque', 'card' THEN RETURN '1020';
    WHEN 'jazzcash', 'easypaisa' THEN RETURN '1030';
    ELSE RETURN '1010';
  END CASE;
END;
$$;

-- Internal helper: add N calendar months preserving end-of-month clamping
-- e.g. Jan 31 + 1 month = Feb 28 (or Feb 29 on leap year)
CREATE OR REPLACE FUNCTION add_months_clamped(p_base_date DATE, p_months INTEGER)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (p_base_date + make_interval(months => p_months))::DATE;
$$;

-- ----------------------------------------------------------------------------
-- Pure Calculation Function (exact integer paisa arithmetic, matches TS engine)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION calculate_installment_plan(
  p_installment_price NUMERIC(14,2),
  p_down_payment_pct NUMERIC(5,2) DEFAULT 20.00,
  p_duration_months INTEGER DEFAULT 12
)
RETURNS TABLE (
  installment_price NUMERIC(14,2),
  down_payment_pct NUMERIC(5,2),
  down_payment_amount NUMERIC(14,2),
  financed_amount NUMERIC(14,2),
  duration_months INTEGER,
  regular_installment_amount NUMERIC(14,2),
  final_installment_amount NUMERIC(14,2),
  schedule_total NUMERIC(14,2)
)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_price_paisa BIGINT;
  v_pct_bps BIGINT; -- basis points: 20.00% -> 2000 (denominator 10000)
  v_dp_paisa BIGINT;
  v_financed_paisa BIGINT;
  v_regular_paisa BIGINT;
  v_final_paisa BIGINT;
  v_num BIGINT;
  v_rem BIGINT;
BEGIN
  IF p_installment_price IS NULL OR p_installment_price <= 0 THEN
    RAISE EXCEPTION 'Installment price must be greater than 0';
  END IF;

  IF p_down_payment_pct IS NULL OR p_down_payment_pct < 0 OR p_down_payment_pct >= 100 THEN
    RAISE EXCEPTION 'Down payment percentage must be between 0 and less than 100';
  END IF;

  IF p_duration_months NOT IN (3, 6, 9, 12, 18, 24) THEN
    RAISE EXCEPTION 'Unsupported duration %. Supported durations: 3, 6, 9, 12, 18, 24 months', p_duration_months;
  END IF;

  -- Convert PKR to exact integer paisa
  v_price_paisa := round(p_installment_price * 100)::BIGINT;
  v_pct_bps := round(p_down_payment_pct * 100)::BIGINT;

  -- Down payment = roundHalfUp(price_paisa * pct_bps / 10000) using NUMERIC to avoid BIGINT overflow
  v_dp_paisa := round((v_price_paisa::NUMERIC * v_pct_bps::NUMERIC) / 10000)::BIGINT;
  v_financed_paisa := v_price_paisa - v_dp_paisa;

  IF v_financed_paisa <= 0 THEN
    RAISE EXCEPTION 'Financed amount must be greater than 0';
  END IF;

  -- Regular monthly installment = roundHalfUp(financed_paisa / duration)
  v_num := v_financed_paisa;
  v_rem := v_num % p_duration_months;
  IF v_rem * 2 >= p_duration_months THEN
    v_regular_paisa := (v_num / p_duration_months) + 1;
  ELSE
    v_regular_paisa := v_num / p_duration_months;
  END IF;

  -- Guard against rare edge cases where rounding up causes final <= 0
  IF v_regular_paisa * (p_duration_months - 1) >= v_financed_paisa AND v_financed_paisa >= p_duration_months THEN
    v_regular_paisa := v_financed_paisa / p_duration_months;
  END IF;

  -- Final installment absorbs the exact rounding remainder
  v_final_paisa := v_financed_paisa - (v_regular_paisa * (p_duration_months - 1));

  RETURN QUERY SELECT
    (v_price_paisa::NUMERIC / 100)::NUMERIC(14,2),
    p_down_payment_pct::NUMERIC(5,2),
    (v_dp_paisa::NUMERIC / 100)::NUMERIC(14,2),
    (v_financed_paisa::NUMERIC / 100)::NUMERIC(14,2),
    p_duration_months,
    (v_regular_paisa::NUMERIC / 100)::NUMERIC(14,2),
    (v_final_paisa::NUMERIC / 100)::NUMERIC(14,2),
    ((v_regular_paisa * (p_duration_months - 1) + v_final_paisa)::NUMERIC / 100)::NUMERIC(14,2);
END;
$$;

-- ----------------------------------------------------------------------------
-- Internal helper: create a double-entry journal entry
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_journal_entry_with_lines(
  p_source_type TEXT,
  p_source_id UUID,
  p_contract_id UUID,
  p_description TEXT,
  p_actor_id UUID,
  p_lines JSONB,
  p_reverses_journal_id UUID DEFAULT NULL,
  p_entry_date DATE DEFAULT CURRENT_DATE
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
  v_journal_id UUID;
  v_journal_number TEXT;
  v_line JSONB;
  v_account_id UUID;
  v_debit NUMERIC(14,2);
  v_credit NUMERIC(14,2);
BEGIN
  v_journal_number := generate_doc_number('JRN', 'seq_journal_number');

  INSERT INTO journal_entries (
    journal_number, entry_date, source_type, source_id, contract_id,
    description, reverses_journal_id, created_by_employee_id
  )
  VALUES (
    v_journal_number, COALESCE(p_entry_date, CURRENT_DATE), p_source_type, p_source_id, p_contract_id,
    p_description, p_reverses_journal_id, p_actor_id
  )
  RETURNING id INTO v_journal_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    SELECT id INTO v_account_id
    FROM chart_of_accounts
    WHERE account_code = v_line->>'account_code' AND is_active = true;

    IF v_account_id IS NULL THEN
      RAISE EXCEPTION 'Chart of accounts code % not found or inactive', v_line->>'account_code';
    END IF;

    v_debit := COALESCE((v_line->>'debit')::NUMERIC(14,2), 0.00);
    v_credit := COALESCE((v_line->>'credit')::NUMERIC(14,2), 0.00);

    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, memo)
    VALUES (v_journal_id, v_account_id, v_debit, v_credit, v_line->>'memo');
  END LOOP;

  RETURN v_journal_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 1: create_installment_contract
-- Atomic workflow: verify customer, lock product & stock, snapshot current
-- installment price, verify down payment override authority, generate schedule,
-- deduct inventory, record sale journal + down payment + DP journal, audit log.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_installment_contract(
  p_customer_id UUID,
  p_product_id UUID,
  p_sales_employee_id UUID,
  p_duration_months INTEGER,
  p_down_payment_pct NUMERIC(5,2) DEFAULT 20.00,
  p_down_payment_method TEXT DEFAULT 'cash',
  p_down_payment_reference TEXT DEFAULT NULL,
  p_approved_by_employee_id UUID DEFAULT NULL,
  p_start_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_customer customers%ROWTYPE;
  v_product products%ROWTYPE;
  v_sales_emp employees%ROWTYPE;
  v_approver employees%ROWTYPE;
  v_plan RECORD;
  v_contract_id UUID;
  v_contract_number TEXT;
  v_invoice_number TEXT;
  v_first_due DATE;
  v_maturity_date DATE;
  v_sale_journal_id UUID;
  v_dp_payment_id UUID;
  v_dp_receipt TEXT;
  v_dp_journal_id UUID;
  v_dp_ref TEXT;
  v_dp_account TEXT;
  v_stock_before INTEGER;
  v_i INTEGER;
  v_inst_amount NUMERIC(14,2);
  v_due_date DATE;
  v_existing_payment installment_payments%ROWTYPE;
BEGIN
  -- 0. Idempotency check if key provided
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing_payment
    FROM installment_payments
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'contract_id', v_existing_payment.contract_id,
        'idempotent_replay', true
      );
    END IF;
  END IF;

  -- 1. Verify employee
  SELECT * INTO v_sales_emp FROM employees WHERE id = p_sales_employee_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales employee % not found or inactive', p_sales_employee_id;
  END IF;

  -- 2. Verify down payment override authorization if != 20.00%
  IF p_down_payment_pct <> 20.00 THEN
    IF p_approved_by_employee_id IS NOT NULL THEN
      SELECT * INTO v_approver FROM employees WHERE id = p_approved_by_employee_id AND is_active = true;
      IF NOT FOUND OR NOT v_approver.can_override_down_payment THEN
        RAISE EXCEPTION 'Approving employee is not authorized to override the default 20%% down payment';
      END IF;
    ELSIF NOT v_sales_emp.can_override_down_payment THEN
      RAISE EXCEPTION 'Changing the default 20%% down payment requires an authorized employee';
    END IF;
  END IF;

  -- 3. Verify customer
  SELECT * INTO v_customer FROM customers WHERE id = p_customer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer % not found', p_customer_id;
  END IF;
  IF NOT v_customer.is_verified THEN
    RAISE EXCEPTION 'Customer % (%) must be verified before creating an installment contract',
      v_customer.full_name, v_customer.customer_code;
  END IF;

  -- 4. Lock product row to prevent overselling and price race conditions
  SELECT * INTO v_product FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product % not found', p_product_id;
  END IF;
  IF NOT v_product.is_active THEN
    RAISE EXCEPTION 'Product % (%) is inactive and cannot be sold', v_product.name, v_product.sku;
  END IF;
  IF v_product.stock_quantity < 1 THEN
    RAISE EXCEPTION 'Product % (%) is out of stock', v_product.name, v_product.sku;
  END IF;

  -- 5. Compute exact installment plan from current DB fixed installment selling price
  SELECT * INTO v_plan
  FROM calculate_installment_plan(v_product.installment_selling_price, p_down_payment_pct, p_duration_months);

  -- 6. Dates
  v_first_due := add_months_clamped(p_start_date, 1);
  v_maturity_date := add_months_clamped(p_start_date, p_duration_months);

  -- 7. Document numbers
  v_contract_number := generate_doc_number('CTR', 'seq_contract_number');
  v_invoice_number := generate_doc_number('INV', 'seq_invoice_number');

  -- 8. Insert immutable contract with live snapshot
  INSERT INTO installment_contracts (
    contract_number, invoice_number, customer_id, product_id,
    sales_employee_id, approved_by_employee_id,
    product_name_snapshot, product_sku_snapshot, currency,
    cash_price_snapshot, installment_price_snapshot,
    down_payment_pct, down_payment_amount, financed_amount,
    duration_months, regular_installment_amount, final_installment_amount,
    down_payment_paid, installments_paid, total_paid, remaining_balance, rebate_amount,
    start_date, first_due_date, maturity_date, status, notes
  )
  VALUES (
    v_contract_number, v_invoice_number, v_customer.id, v_product.id,
    v_sales_emp.id, COALESCE(p_approved_by_employee_id, CASE WHEN p_down_payment_pct <> 20.00 THEN v_sales_emp.id ELSE NULL END),
    v_product.name, v_product.sku, 'PKR',
    v_product.cash_selling_price, v_plan.installment_price,
    v_plan.down_payment_pct, v_plan.down_payment_amount, v_plan.financed_amount,
    v_plan.duration_months, v_plan.regular_installment_amount, v_plan.final_installment_amount,
    0.00, 0.00, 0.00, v_plan.installment_price, 0.00,
    p_start_date, v_first_due, v_maturity_date, 'active', p_notes
  )
  RETURNING id INTO v_contract_id;

  -- 9. Generate complete installment schedule (1..N)
  FOR v_i IN 1..p_duration_months
  LOOP
    v_due_date := add_months_clamped(p_start_date, v_i);
    IF v_i = p_duration_months THEN
      v_inst_amount := v_plan.final_installment_amount;
    ELSE
      v_inst_amount := v_plan.regular_installment_amount;
    END IF;

    INSERT INTO installment_schedules (
      contract_id, installment_number, due_date, currency,
      amount_due, amount_paid, remaining_amount, is_final_installment, status
    )
    VALUES (
      v_contract_id, v_i, v_due_date, 'PKR',
      v_inst_amount, 0.00, v_inst_amount, (v_i = p_duration_months), 'pending'
    );
  END LOOP;

  -- 10. Deduct inventory atomically & log inventory movement
  v_stock_before := v_product.stock_quantity;
  UPDATE products
  SET stock_quantity = stock_quantity - 1
  WHERE id = v_product.id;

  INSERT INTO inventory_movements (
    product_id, contract_id, movement_type, quantity_change,
    stock_before, stock_after, performed_by_employee_id, notes
  )
  VALUES (
    v_product.id, v_contract_id, 'sale_out', -1,
    v_stock_before, v_stock_before - 1, v_sales_emp.id,
    'Stock deducted for contract ' || v_contract_number
  );

  -- 11. Double-entry accounting journal for installment sale:
  --     DR 1200 Accounts Receivable — Installments (installment_price)
  --     CR 4010 Installment Sales Revenue          (installment_price)
  v_sale_journal_id := create_journal_entry_with_lines(
    'contract_creation',
    v_contract_id,
    v_contract_id,
    'Installment sale contract ' || v_contract_number || ' — ' || v_product.name,
    v_sales_emp.id,
    jsonb_build_array(
      jsonb_build_object('account_code', '1200', 'debit', v_plan.installment_price, 'credit', 0, 'memo', 'AR for ' || v_contract_number),
      jsonb_build_object('account_code', '4010', 'debit', 0, 'credit', v_plan.installment_price, 'memo', 'Sales revenue ' || v_invoice_number)
    ),
    NULL,
    p_start_date
  );

  UPDATE installment_contracts
  SET sale_journal_id = v_sale_journal_id
  WHERE id = v_contract_id;

  -- 12. Record down payment transaction & journal if down_payment_amount > 0
  IF v_plan.down_payment_amount > 0 THEN
    v_dp_receipt := generate_doc_number('RCP', 'seq_receipt_number');
    v_dp_ref := COALESCE(NULLIF(trim(p_down_payment_reference), ''), 'DP-' || v_contract_number);
    v_dp_account := resolve_payment_account_code(p_down_payment_method);

    INSERT INTO installment_payments (
      receipt_number, payment_reference, idempotency_key,
      contract_id, customer_id, currency, amount, allocated_amount,
      payment_method, payment_type, status, received_by_employee_id,
      paid_at, notes
    )
    VALUES (
      v_dp_receipt, v_dp_ref, p_idempotency_key,
      v_contract_id, v_customer.id, 'PKR', v_plan.down_payment_amount, v_plan.down_payment_amount,
      p_down_payment_method, 'down_payment', 'confirmed', v_sales_emp.id,
      now(), 'Down payment (' || v_plan.down_payment_pct || '%) for ' || v_contract_number
    )
    RETURNING id INTO v_dp_payment_id;

    -- DR Cash/Bank/Digital, CR Accounts Receivable
    v_dp_journal_id := create_journal_entry_with_lines(
      'down_payment',
      v_dp_payment_id,
      v_contract_id,
      'Down payment receipt ' || v_dp_receipt || ' for ' || v_contract_number,
      v_sales_emp.id,
      jsonb_build_array(
        jsonb_build_object('account_code', v_dp_account, 'debit', v_plan.down_payment_amount, 'credit', 0, 'memo', 'Down payment received'),
        jsonb_build_object('account_code', '1200', 'debit', 0, 'credit', v_plan.down_payment_amount, 'memo', 'AR reduced by down payment')
      ),
      NULL,
      p_start_date
    );

    UPDATE installment_payments
    SET ledger_journal_id = v_dp_journal_id
    WHERE id = v_dp_payment_id;

    UPDATE installment_contracts
    SET down_payment_paid = v_plan.down_payment_amount,
        total_paid = v_plan.down_payment_amount,
        remaining_balance = v_plan.financed_amount
    WHERE id = v_contract_id;
  END IF;

  -- 13. Audit log
  INSERT INTO audit_logs (entity_type, entity_id, action, actor_employee_id, after_state)
  VALUES (
    'installment_contract',
    v_contract_id,
    'contract_created',
    v_sales_emp.id,
    jsonb_build_object(
      'contract_number', v_contract_number,
      'invoice_number', v_invoice_number,
      'customer_id', v_customer.id,
      'product_id', v_product.id,
      'cash_price_snapshot', v_product.cash_selling_price,
      'installment_price_snapshot', v_plan.installment_price,
      'down_payment_pct', v_plan.down_payment_pct,
      'down_payment_amount', v_plan.down_payment_amount,
      'financed_amount', v_plan.financed_amount,
      'duration_months', v_plan.duration_months,
      'regular_installment_amount', v_plan.regular_installment_amount,
      'final_installment_amount', v_plan.final_installment_amount,
      'down_payment_receipt', v_dp_receipt
    )
  );

  RETURN jsonb_build_object(
    'contract_id', v_contract_id,
    'contract_number', v_contract_number,
    'invoice_number', v_invoice_number,
    'down_payment_payment_id', v_dp_payment_id,
    'down_payment_receipt_number', v_dp_receipt,
    'installment_price', v_plan.installment_price,
    'down_payment_amount', v_plan.down_payment_amount,
    'financed_amount', v_plan.financed_amount,
    'regular_installment_amount', v_plan.regular_installment_amount,
    'final_installment_amount', v_plan.final_installment_amount,
    'remaining_balance', v_plan.financed_amount,
    'sale_journal_id', v_sale_journal_id,
    'down_payment_journal_id', v_dp_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: record_installment_payment
-- Supports full, partial, advance, and multi-installment FIFO allocations.
-- Row-level locking on contract & schedules prevents concurrent race errors.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION record_installment_payment(
  p_contract_id UUID,
  p_amount NUMERIC(14,2),
  p_payment_method TEXT,
  p_payment_reference TEXT,
  p_received_by_employee_id UUID,
  p_idempotency_key TEXT DEFAULT NULL,
  p_paid_at TIMESTAMPTZ DEFAULT now(),
  p_notes TEXT DEFAULT NULL,
  p_target_schedule_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_contract installment_contracts%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_existing installment_payments%ROWTYPE;
  v_payment_id UUID;
  v_receipt TEXT;
  v_journal_id UUID;
  v_account_code TEXT;
  v_remaining_to_allocate NUMERIC(14,2);
  v_alloc NUMERIC(14,2);
  v_total_allocated NUMERIC(14,2) := 0.00;
  v_sched installment_schedules%ROWTYPE;
  v_new_paid NUMERIC(14,2);
  v_new_rem NUMERIC(14,2);
  v_new_status TEXT;
  v_payment_type TEXT := 'installment';
  v_allocations JSONB := '[]'::JSONB;
  v_alloc_id UUID;
  v_installment_rem NUMERIC(14,2);
  v_covered_count INTEGER := 0;
  v_future_covered BOOLEAN := false;
  v_has_overdue BOOLEAN := false;
  v_all_paid BOOLEAN := false;
  v_contract_status TEXT;
  v_pay_date DATE;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0';
  END IF;

  IF p_payment_reference IS NULL OR char_length(trim(p_payment_reference)) = 0 THEN
    RAISE EXCEPTION 'Payment reference is required to prevent duplicate payments';
  END IF;

  -- Verify employee
  SELECT * INTO v_employee FROM employees WHERE id = p_received_by_employee_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee % not found or inactive', p_received_by_employee_id;
  END IF;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM installment_payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'payment_id', v_existing.id,
        'receipt_number', v_existing.receipt_number,
        'amount', v_existing.amount,
        'idempotent_replay', true
      );
    END IF;
  END IF;

  -- Lock contract row first (consistent lock ordering prevents deadlocks)
  SELECT * INTO v_contract FROM installment_contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contract % not found', p_contract_id;
  END IF;

  IF v_contract.status IN ('completed', 'settled', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot accept payment on contract % with status %',
      v_contract.contract_number, v_contract.status;
  END IF;

  -- Explicit duplicate reference check before mutating
  IF EXISTS (SELECT 1 FROM installment_payments WHERE payment_reference = trim(p_payment_reference)) THEN
    RAISE EXCEPTION 'Duplicate payment reference: % has already been recorded', trim(p_payment_reference);
  END IF;

  -- Lock all unpaid schedules for this contract in installment order
  PERFORM id FROM installment_schedules
  WHERE contract_id = p_contract_id
    AND status IN ('pending', 'partial', 'overdue')
  ORDER BY installment_number ASC
  FOR UPDATE;

  -- Verify overpayment cannot exceed total remaining balance
  SELECT COALESCE(SUM(remaining_amount), 0)
    INTO v_installment_rem
  FROM installment_schedules
  WHERE contract_id = p_contract_id
    AND status IN ('pending', 'partial', 'overdue');

  IF p_amount > v_installment_rem THEN
    RAISE EXCEPTION 'Payment amount (PKR %) exceeds remaining contract installment balance (PKR %)',
      p_amount, v_installment_rem;
  END IF;

  v_pay_date := (COALESCE(p_paid_at, now()))::DATE;
  v_receipt := generate_doc_number('RCP', 'seq_receipt_number');

  -- Pre-classify whether this payment covers future installments (advance payment)
  SELECT EXISTS (
    SELECT 1 FROM installment_schedules
    WHERE contract_id = p_contract_id
      AND status IN ('overdue', 'partial', 'pending')
      AND due_date <= v_pay_date
  ) INTO v_has_overdue;

  IF NOT v_has_overdue THEN
    v_payment_type := 'advance';
  ELSE
    v_payment_type := 'installment';
  END IF;

  -- Insert payment row (allocated_amount finalized after allocation loop)
  INSERT INTO installment_payments (
    receipt_number, payment_reference, idempotency_key,
    contract_id, customer_id, currency, amount, allocated_amount,
    payment_method, payment_type, status, received_by_employee_id,
    paid_at, notes
  )
  VALUES (
    v_receipt, trim(p_payment_reference), p_idempotency_key,
    v_contract.id, v_contract.customer_id, 'PKR', p_amount, 0.00,
    p_payment_method, v_payment_type, 'confirmed', v_employee.id,
    COALESCE(p_paid_at, now()), p_notes
  )
  RETURNING id INTO v_payment_id;

  -- Allocate FIFO across unpaid schedules (respecting optional target schedule subset)
  v_remaining_to_allocate := p_amount;

  FOR v_sched IN
    SELECT * FROM installment_schedules
    WHERE contract_id = p_contract_id
      AND status IN ('pending', 'partial', 'overdue')
      AND (p_target_schedule_ids IS NULL OR id = ANY(p_target_schedule_ids))
    ORDER BY installment_number ASC
  LOOP
    EXIT WHEN v_remaining_to_allocate <= 0;

    v_alloc := LEAST(v_remaining_to_allocate, v_sched.remaining_amount);
    IF v_alloc <= 0 THEN
      CONTINUE;
    END IF;

    INSERT INTO payment_allocations (
      payment_id, schedule_id, contract_id, allocation_type, allocated_amount
    )
    VALUES (
      v_payment_id, v_sched.id, v_contract.id, 'payment', v_alloc
    )
    RETURNING id INTO v_alloc_id;

    v_new_paid := v_sched.amount_paid + v_alloc;
    v_new_rem := v_sched.amount_due - v_new_paid;

    IF v_new_rem = 0 THEN
      v_new_status := 'paid';
    ELSIF v_sched.due_date < v_pay_date THEN
      v_new_status := 'overdue';
    ELSE
      v_new_status := 'partial';
    END IF;

    UPDATE installment_schedules
    SET amount_paid = v_new_paid,
        remaining_amount = v_new_rem,
        status = v_new_status,
        paid_at = CASE WHEN v_new_rem = 0 THEN COALESCE(p_paid_at, now()) ELSE paid_at END
    WHERE id = v_sched.id;

    IF v_sched.due_date > v_pay_date THEN
      v_future_covered := true;
    END IF;

    v_covered_count := v_covered_count + 1;
    v_total_allocated := v_total_allocated + v_alloc;
    v_remaining_to_allocate := v_remaining_to_allocate - v_alloc;

    v_allocations := v_allocations || jsonb_build_object(
      'allocation_id', v_alloc_id,
      'schedule_id', v_sched.id,
      'installment_number', v_sched.installment_number,
      'due_date', v_sched.due_date,
      'allocated_amount', v_alloc,
      'schedule_status', v_new_status,
      'remaining_amount', v_new_rem
    );
  END LOOP;

  IF v_remaining_to_allocate > 0 THEN
    RAISE EXCEPTION 'Could not allocate full payment amount. PKR % remains unallocated against selected schedules.',
      v_remaining_to_allocate;
  END IF;

  -- Double-entry accounting journal:
  -- DR Cash/Bank/Digital, CR Accounts Receivable — Installments
  v_account_code := resolve_payment_account_code(p_payment_method);
  v_journal_id := create_journal_entry_with_lines(
    'installment_payment',
    v_payment_id,
    v_contract.id,
    'Payment receipt ' || v_receipt || ' (' || v_payment_type || ') for ' || v_contract.contract_number,
    v_employee.id,
    jsonb_build_array(
      jsonb_build_object('account_code', v_account_code, 'debit', p_amount, 'credit', 0, 'memo', 'Receipt ' || v_receipt),
      jsonb_build_object('account_code', '1200', 'debit', 0, 'credit', p_amount, 'memo', 'AR reduction ' || v_contract.contract_number)
    ),
    NULL,
    v_pay_date
  );

  UPDATE installment_payments
  SET allocated_amount = v_total_allocated,
      ledger_journal_id = v_journal_id
  WHERE id = v_payment_id;

  -- Recompute contract status
  SELECT NOT EXISTS (
    SELECT 1 FROM installment_schedules
    WHERE contract_id = p_contract_id AND status NOT IN ('paid', 'settled', 'cancelled')
  ) INTO v_all_paid;

  SELECT EXISTS (
    SELECT 1 FROM installment_schedules
    WHERE contract_id = p_contract_id AND status = 'overdue'
  ) INTO v_has_overdue;

  IF v_all_paid THEN
    v_contract_status := 'completed';
  ELSIF v_has_overdue THEN
    v_contract_status := 'overdue';
  ELSE
    v_contract_status := 'active';
  END IF;

  UPDATE installment_contracts
  SET installments_paid = installments_paid + p_amount,
      total_paid = total_paid + p_amount,
      remaining_balance = remaining_balance - p_amount,
      status = v_contract_status,
      settled_at = CASE WHEN v_all_paid THEN COALESCE(p_paid_at, now()) ELSE settled_at END
  WHERE id = p_contract_id;

  -- Audit log
  INSERT INTO audit_logs (entity_type, entity_id, action, actor_employee_id, after_state)
  VALUES (
    'installment_payment',
    v_payment_id,
    'payment_recorded',
    v_employee.id,
    jsonb_build_object(
      'receipt_number', v_receipt,
      'payment_reference', trim(p_payment_reference),
      'contract_id', v_contract.id,
      'amount', p_amount,
      'allocated_amount', v_total_allocated,
      'payment_method', p_payment_method,
      'payment_type_hint', v_payment_type,
      'allocations', v_allocations,
      'contract_status_after', v_contract_status,
      'journal_id', v_journal_id
    )
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'receipt_number', v_receipt,
    'payment_reference', trim(p_payment_reference),
    'payment_type', v_payment_type,
    'amount', p_amount,
    'allocated_amount', v_total_allocated,
    'allocations', v_allocations,
    'contract_status', v_contract_status,
    'remaining_balance', v_contract.remaining_balance - p_amount,
    'ledger_journal_id', v_journal_id,
    'idempotent_replay', false
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: reverse_installment_payment
-- Never deletes! Creates linked reversal payment, reversal allocations,
-- restores schedule and contract balances, posts reversing ledger journal.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION reverse_installment_payment(
  p_payment_id UUID,
  p_reason TEXT,
  p_actor_employee_id UUID,
  p_is_refund BOOLEAN DEFAULT false,
  p_reversal_reference TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_orig installment_payments%ROWTYPE;
  v_contract installment_contracts%ROWTYPE;
  v_actor employees%ROWTYPE;
  v_rev_id UUID;
  v_rev_receipt TEXT;
  v_rev_ref TEXT;
  v_rev_type TEXT;
  v_rev_journal_id UUID;
  v_account_code TEXT;
  v_alloc payment_allocations%ROWTYPE;
  v_sched installment_schedules%ROWTYPE;
  v_new_paid NUMERIC(14,2);
  v_new_rem NUMERIC(14,2);
  v_new_sched_status TEXT;
  v_has_overdue BOOLEAN;
  v_new_contract_status TEXT;
BEGIN
  IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'A detailed reason is required to reverse or refund a payment';
  END IF;

  SELECT * INTO v_actor FROM employees WHERE id = p_actor_employee_id AND is_active = true;
  IF NOT FOUND OR NOT v_actor.can_approve_reversal THEN
    RAISE EXCEPTION 'Employee is not authorized to approve payment reversals or refunds';
  END IF;

  SELECT * INTO v_orig FROM installment_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % not found', p_payment_id;
  END IF;

  IF v_orig.payment_type IN ('reversal', 'refund') THEN
    RAISE EXCEPTION 'Cannot reverse a reversal/refund transaction (%)', v_orig.receipt_number;
  END IF;

  IF v_orig.status = 'reversed' THEN
    RAISE EXCEPTION 'Payment % has already been reversed', v_orig.receipt_number;
  END IF;

  SELECT * INTO v_contract FROM installment_contracts WHERE id = v_orig.contract_id FOR UPDATE;

  IF v_orig.payment_type = 'down_payment' AND v_contract.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Down payment % cannot be reversed independently while contract % is active; cancel the contract instead',
      v_orig.receipt_number, v_contract.contract_number;
  END IF;

  v_rev_receipt := generate_doc_number('REV', 'seq_reversal_number');
  v_rev_ref := COALESCE(NULLIF(trim(p_reversal_reference), ''), 'REV-' || v_orig.receipt_number);
  v_rev_type := CASE WHEN p_is_refund THEN 'refund' ELSE 'reversal' END;

  -- Insert reversal transaction (never delete original!)
  INSERT INTO installment_payments (
    receipt_number, payment_reference, contract_id, customer_id, currency,
    amount, allocated_amount, payment_method, payment_type, status,
    reverses_payment_id, reversal_reason, received_by_employee_id,
    approved_by_employee_id, paid_at, notes
  )
  VALUES (
    v_rev_receipt, v_rev_ref, v_orig.contract_id, v_orig.customer_id, 'PKR',
    v_orig.amount, 0.00, v_orig.payment_method, v_rev_type, 'confirmed',
    v_orig.id, trim(p_reason), v_actor.id, v_actor.id, now(),
    'Reversal of ' || v_orig.receipt_number || ': ' || trim(p_reason)
  )
  RETURNING id INTO v_rev_id;

  -- Mark original as reversed
  UPDATE installment_payments
  SET status = 'reversed',
      reversal_reason = trim(p_reason),
      approved_by_employee_id = v_actor.id
  WHERE id = v_orig.id;

  -- Reverse each original allocation & restore schedule balances
  FOR v_alloc IN
    SELECT * FROM payment_allocations
    WHERE payment_id = v_orig.id AND allocation_type = 'payment'
    ORDER BY created_at DESC
  LOOP
    SELECT * INTO v_sched FROM installment_schedules WHERE id = v_alloc.schedule_id FOR UPDATE;

    INSERT INTO payment_allocations (
      payment_id, schedule_id, contract_id, allocation_type,
      allocated_amount, reverses_allocation_id
    )
    VALUES (
      v_rev_id, v_alloc.schedule_id, v_alloc.contract_id, 'reversal',
      v_alloc.allocated_amount, v_alloc.id
    );

    v_new_paid := v_sched.amount_paid - v_alloc.allocated_amount;
    v_new_rem := v_sched.amount_due - v_new_paid;

    IF v_contract.status = 'cancelled' THEN
      v_new_sched_status := 'cancelled';
    ELSIF v_new_paid = 0 AND v_sched.due_date < CURRENT_DATE THEN
      v_new_sched_status := 'overdue';
    ELSIF v_new_paid = 0 THEN
      v_new_sched_status := 'pending';
    ELSIF v_sched.due_date < CURRENT_DATE THEN
      v_new_sched_status := 'overdue';
    ELSE
      v_new_sched_status := 'partial';
    END IF;

    UPDATE installment_schedules
    SET amount_paid = v_new_paid,
        remaining_amount = v_new_rem,
        status = v_new_sched_status,
        paid_at = NULL
    WHERE id = v_sched.id;
  END LOOP;

  -- Reversing journal entry:
  -- DR Accounts Receivable (1200)
  -- CR Cash/Bank/Digital (or Customer Refund Payable 2100 for refund awaiting payout)
  v_account_code := resolve_payment_account_code(v_orig.payment_method);
  v_rev_journal_id := create_journal_entry_with_lines(
    CASE WHEN p_is_refund THEN 'refund' ELSE 'payment_reversal' END,
    v_rev_id,
    v_contract.id,
    v_rev_type || ' ' || v_rev_receipt || ' reversing ' || v_orig.receipt_number,
    v_actor.id,
    jsonb_build_array(
      jsonb_build_object('account_code', '1200', 'debit', v_orig.amount, 'credit', 0, 'memo', 'Restore AR on reversal'),
      jsonb_build_object('account_code', v_account_code, 'debit', 0, 'credit', v_orig.amount, 'memo', 'Reverse cash/bank receipt')
    ),
    v_orig.ledger_journal_id,
    CURRENT_DATE
  );

  UPDATE installment_payments
  SET allocated_amount = v_orig.allocated_amount,
      ledger_journal_id = v_rev_journal_id
  WHERE id = v_rev_id;

  -- Update contract running totals
  IF v_orig.payment_type = 'down_payment' THEN
    UPDATE installment_contracts
    SET down_payment_paid = down_payment_paid - v_orig.amount,
        total_paid = total_paid - v_orig.amount,
        remaining_balance = remaining_balance + v_orig.amount
    WHERE id = v_contract.id;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM installment_schedules
      WHERE contract_id = v_contract.id AND status = 'overdue'
    ) INTO v_has_overdue;

    IF v_contract.status = 'cancelled' THEN
      v_new_contract_status := 'cancelled';
    ELSIF v_has_overdue THEN
      v_new_contract_status := 'overdue';
    ELSE
      v_new_contract_status := 'active';
    END IF;

    UPDATE installment_contracts
    SET installments_paid = installments_paid - v_orig.amount,
        total_paid = total_paid - v_orig.amount,
        remaining_balance = remaining_balance + v_orig.amount,
        status = v_new_contract_status,
        settled_at = NULL
    WHERE id = v_contract.id;
  END IF;

  -- Audit log
  INSERT INTO audit_logs (entity_type, entity_id, action, actor_employee_id, before_state, after_state)
  VALUES (
    'installment_payment',
    v_orig.id,
    'payment_reversed',
    v_actor.id,
    jsonb_build_object('receipt_number', v_orig.receipt_number, 'status', 'confirmed', 'amount', v_orig.amount),
    jsonb_build_object('receipt_number', v_orig.receipt_number, 'status', 'reversed', 'reversal_id', v_rev_id, 'reversal_receipt', v_rev_receipt, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object(
    'original_payment_id', v_orig.id,
    'reversal_payment_id', v_rev_id,
    'reversal_receipt_number', v_rev_receipt,
    'reversal_type', v_rev_type,
    'amount', v_orig.amount,
    'ledger_journal_id', v_rev_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: process_early_settlement
-- Pays off the exact remaining financed balance in a single atomic transaction
-- and marks all remaining schedules and the contract as 'settled'.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION process_early_settlement(
  p_contract_id UUID,
  p_payment_method TEXT,
  p_payment_reference TEXT,
  p_received_by_employee_id UUID,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_contract installment_contracts%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_remaining NUMERIC(14,2);
  v_payment_id UUID;
  v_receipt TEXT;
  v_journal_id UUID;
  v_account_code TEXT;
  v_sched installment_schedules%ROWTYPE;
  v_existing installment_payments%ROWTYPE;
  v_alloc_id UUID;
  v_allocations JSONB := '[]'::JSONB;
BEGIN
  SELECT * INTO v_employee FROM employees WHERE id = p_received_by_employee_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee % not found or inactive', p_received_by_employee_id;
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM installment_payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'contract_id', v_existing.contract_id,
        'payment_id', v_existing.id,
        'receipt_number', v_existing.receipt_number,
        'settled_amount', v_existing.amount,
        'status', 'settled',
        'idempotent_replay', true
      );
    END IF;
  END IF;

  SELECT * INTO v_contract FROM installment_contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contract % not found', p_contract_id;
  END IF;

  IF v_contract.status IN ('completed', 'settled', 'cancelled') THEN
    RAISE EXCEPTION 'Contract % cannot be settled from status %', v_contract.contract_number, v_contract.status;
  END IF;

  IF EXISTS (SELECT 1 FROM installment_payments WHERE payment_reference = trim(p_payment_reference)) THEN
    RAISE EXCEPTION 'Duplicate payment reference: % has already been recorded', trim(p_payment_reference);
  END IF;

  -- Lock all open schedules
  PERFORM id FROM installment_schedules
  WHERE contract_id = p_contract_id
    AND status IN ('pending', 'partial', 'overdue')
  ORDER BY installment_number ASC
  FOR UPDATE;

  SELECT COALESCE(SUM(remaining_amount), 0)
    INTO v_remaining
  FROM installment_schedules
  WHERE contract_id = p_contract_id
    AND status IN ('pending', 'partial', 'overdue');

  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'Contract % has no remaining balance to settle', v_contract.contract_number;
  END IF;

  v_receipt := generate_doc_number('RCP', 'seq_receipt_number');

  INSERT INTO installment_payments (
    receipt_number, payment_reference, idempotency_key,
    contract_id, customer_id, currency, amount, allocated_amount,
    payment_method, payment_type, status, received_by_employee_id,
    paid_at, notes
  )
  VALUES (
    v_receipt, trim(p_payment_reference), p_idempotency_key,
    v_contract.id, v_contract.customer_id, 'PKR', v_remaining, 0.00,
    p_payment_method, 'early_settlement', 'confirmed', v_employee.id,
    now(), COALESCE(p_notes, 'Early settlement for ' || v_contract.contract_number)
  )
  RETURNING id INTO v_payment_id;

  FOR v_sched IN
    SELECT * FROM installment_schedules
    WHERE contract_id = p_contract_id
      AND status IN ('pending', 'partial', 'overdue')
    ORDER BY installment_number ASC
  LOOP
    INSERT INTO payment_allocations (
      payment_id, schedule_id, contract_id, allocation_type, allocated_amount
    )
    VALUES (
      v_payment_id, v_sched.id, v_contract.id, 'payment', v_sched.remaining_amount
    )
    RETURNING id INTO v_alloc_id;

    UPDATE installment_schedules
    SET amount_paid = v_sched.amount_due,
        remaining_amount = 0.00,
        status = 'settled',
        paid_at = now()
    WHERE id = v_sched.id;

    v_allocations := v_allocations || jsonb_build_object(
      'allocation_id', v_alloc_id,
      'schedule_id', v_sched.id,
      'installment_number', v_sched.installment_number,
      'allocated_amount', v_sched.remaining_amount
    );
  END LOOP;

  v_account_code := resolve_payment_account_code(p_payment_method);
  v_journal_id := create_journal_entry_with_lines(
    'early_settlement',
    v_payment_id,
    v_contract.id,
    'Early settlement ' || v_receipt || ' for ' || v_contract.contract_number,
    v_employee.id,
    jsonb_build_array(
      jsonb_build_object('account_code', v_account_code, 'debit', v_remaining, 'credit', 0, 'memo', 'Early settlement payment'),
      jsonb_build_object('account_code', '1200', 'debit', 0, 'credit', v_remaining, 'memo', 'Clear AR balance')
    ),
    NULL,
    CURRENT_DATE
  );

  UPDATE installment_payments
  SET allocated_amount = v_remaining,
      ledger_journal_id = v_journal_id
  WHERE id = v_payment_id;

  UPDATE installment_contracts
  SET installments_paid = installments_paid + v_remaining,
      total_paid = total_paid + v_remaining,
      remaining_balance = 0.00,
      status = 'settled',
      settled_at = now()
  WHERE id = v_contract.id;

  INSERT INTO audit_logs (entity_type, entity_id, action, actor_employee_id, after_state)
  VALUES (
    'installment_contract',
    v_contract.id,
    'early_settlement_completed',
    v_employee.id,
    jsonb_build_object(
      'contract_number', v_contract.contract_number,
      'settlement_payment_id', v_payment_id,
      'receipt_number', v_receipt,
      'settled_amount', v_remaining,
      'journal_id', v_journal_id
    )
  );

  RETURN jsonb_build_object(
    'contract_id', v_contract.id,
    'contract_number', v_contract.contract_number,
    'payment_id', v_payment_id,
    'receipt_number', v_receipt,
    'settled_amount', v_remaining,
    'status', 'settled',
    'allocations', v_allocations,
    'ledger_journal_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 5: cancel_installment_contract
-- Cancels a contract atomically, restocks inventory, cancels open schedules,
-- reverses the sale journal, and optionally reverses/refunds confirmed payments.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION cancel_installment_contract(
  p_contract_id UUID,
  p_reason TEXT,
  p_actor_employee_id UUID,
  p_refund_confirmed_payments BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_contract installment_contracts%ROWTYPE;
  v_actor employees%ROWTYPE;
  v_product products%ROWTYPE;
  v_confirmed_count INTEGER;
  v_payment installment_payments%ROWTYPE;
  v_refunded_total NUMERIC(14,2) := 0.00;
  v_stock_before INTEGER;
  v_cancel_journal_id UUID;
BEGIN
  IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'A cancellation reason is required';
  END IF;

  SELECT * INTO v_actor FROM employees WHERE id = p_actor_employee_id AND is_active = true;
  IF NOT FOUND OR NOT v_actor.can_cancel_contract THEN
    RAISE EXCEPTION 'Employee is not authorized to cancel installment contracts';
  END IF;

  SELECT * INTO v_contract FROM installment_contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contract % not found', p_contract_id;
  END IF;

  IF v_contract.status = 'cancelled' THEN
    RAISE EXCEPTION 'Contract % is already cancelled', v_contract.contract_number;
  END IF;

  IF v_contract.status IN ('completed', 'settled') THEN
    RAISE EXCEPTION 'Completed or settled contract % cannot be cancelled', v_contract.contract_number;
  END IF;

  SELECT COUNT(*) INTO v_confirmed_count
  FROM installment_payments
  WHERE contract_id = p_contract_id
    AND status = 'confirmed'
    AND payment_type NOT IN ('reversal', 'refund');

  IF v_confirmed_count > 0 AND NOT p_refund_confirmed_payments THEN
    RAISE EXCEPTION 'Contract % has % confirmed payment(s). Reverse/refund them explicitly or set refund_confirmed_payments = true.',
      v_contract.contract_number, v_confirmed_count;
  END IF;

  -- Mark contract cancelled first so down payment reversal guard allows refunding DP
  UPDATE installment_contracts
  SET status = 'cancelled',
      cancelled_at = now(),
      cancelled_by_employee_id = v_actor.id,
      cancellation_reason = trim(p_reason)
  WHERE id = v_contract.id;

  -- Reverse/refund any confirmed payments using the reversal RPC (preserves full history)
  IF v_confirmed_count > 0 AND p_refund_confirmed_payments THEN
    FOR v_payment IN
      SELECT * FROM installment_payments
      WHERE contract_id = p_contract_id
        AND status = 'confirmed'
        AND payment_type NOT IN ('reversal', 'refund')
      ORDER BY paid_at DESC
    LOOP
      PERFORM reverse_installment_payment(
        v_payment.id,
        'Contract cancelled: ' || trim(p_reason),
        v_actor.id,
        true,
        'CNCL-REF-' || v_payment.receipt_number
      );
      v_refunded_total := v_refunded_total + v_payment.amount;
    END LOOP;
  END IF;

  -- Cancel all schedules
  UPDATE installment_schedules
  SET status = 'cancelled'
  WHERE contract_id = p_contract_id
    AND status IN ('pending', 'partial', 'overdue');

  -- Restock product atomically
  SELECT * INTO v_product FROM products WHERE id = v_contract.product_id FOR UPDATE;
  v_stock_before := v_product.stock_quantity;

  UPDATE products
  SET stock_quantity = stock_quantity + 1
  WHERE id = v_product.id;

  INSERT INTO inventory_movements (
    product_id, contract_id, movement_type, quantity_change,
    stock_before, stock_after, performed_by_employee_id, notes
  )
  VALUES (
    v_product.id, v_contract.id, 'cancellation_restock', 1,
    v_stock_before, v_stock_before + 1, v_actor.id,
    'Restocked from cancelled contract ' || v_contract.contract_number
  );

  -- Post reversing sales return journal entry:
  -- DR 4090 Installment Sales Returns & Cancellations (installment_price)
  -- CR 1200 Accounts Receivable — Installments        (installment_price)
  v_cancel_journal_id := create_journal_entry_with_lines(
    'contract_cancellation',
    v_contract.id,
    v_contract.id,
    'Contract cancellation ' || v_contract.contract_number || ': ' || trim(p_reason),
    v_actor.id,
    jsonb_build_array(
      jsonb_build_object('account_code', '4090', 'debit', v_contract.installment_price_snapshot, 'credit', 0, 'memo', 'Reverse installment sale'),
      jsonb_build_object('account_code', '1200', 'debit', 0, 'credit', v_contract.installment_price_snapshot, 'memo', 'Clear AR for cancelled contract')
    ),
    v_contract.sale_journal_id,
    CURRENT_DATE
  );

  INSERT INTO audit_logs (entity_type, entity_id, action, actor_employee_id, after_state)
  VALUES (
    'installment_contract',
    v_contract.id,
    'contract_cancelled',
    v_actor.id,
    jsonb_build_object(
      'contract_number', v_contract.contract_number,
      'reason', trim(p_reason),
      'refunded_total', v_refunded_total,
      'restocked_product_id', v_product.id,
      'cancel_journal_id', v_cancel_journal_id
    )
  );

  RETURN jsonb_build_object(
    'contract_id', v_contract.id,
    'contract_number', v_contract.contract_number,
    'status', 'cancelled',
    'refunded_total', v_refunded_total,
    'stock_after', v_stock_before + 1,
    'cancel_journal_id', v_cancel_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 6: mark_overdue_installments
-- Automatically detects and marks past-due pending/partial schedules as overdue
-- and updates parent contract statuses to 'overdue'.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION mark_overdue_installments(
  p_as_of_date DATE DEFAULT CURRENT_DATE
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_updated_schedules INTEGER := 0;
  v_updated_contracts INTEGER := 0;
BEGIN
  WITH updated AS (
    UPDATE installment_schedules
    SET status = 'overdue',
        overdue_since = COALESCE(overdue_since, due_date)
    WHERE status IN ('pending', 'partial')
      AND due_date < p_as_of_date
      AND remaining_amount > 0
    RETURNING id, contract_id
  )
  SELECT COUNT(*) INTO v_updated_schedules FROM updated;

  WITH updated_contracts AS (
    UPDATE installment_contracts c
    SET status = 'overdue'
    WHERE c.status = 'active'
      AND EXISTS (
        SELECT 1 FROM installment_schedules s
        WHERE s.contract_id = c.id AND s.status = 'overdue'
      )
    RETURNING id
  )
  SELECT COUNT(*) INTO v_updated_contracts FROM updated_contracts;

  IF v_updated_schedules > 0 OR v_updated_contracts > 0 THEN
    INSERT INTO audit_logs (entity_type, entity_id, action, metadata)
    VALUES (
      'system',
      gen_random_uuid(),
      'overdue_detection_run',
      jsonb_build_object(
        'as_of_date', p_as_of_date,
        'schedules_marked_overdue', v_updated_schedules,
        'contracts_marked_overdue', v_updated_contracts
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'as_of_date', p_as_of_date,
    'schedules_marked_overdue', v_updated_schedules,
    'contracts_marked_overdue', v_updated_contracts
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 7: get_ledger_reconciliation
-- Reconciles contracts, payments, allocations, schedules, and accounting ledger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_ledger_reconciliation(p_contract_id UUID DEFAULT NULL)
RETURNS TABLE (
  contract_id UUID,
  contract_number TEXT,
  status TEXT,
  installment_price NUMERIC(14,2),
  total_paid_contract NUMERIC(14,2),
  remaining_contract NUMERIC(14,2),
  schedule_due_sum NUMERIC(14,2),
  schedule_paid_sum NUMERIC(14,2),
  net_payments_sum NUMERIC(14,2),
  net_allocations_sum NUMERIC(14,2),
  ar_ledger_balance NUMERIC(14,2),
  total_debits NUMERIC(14,2),
  total_credits NUMERIC(14,2),
  is_reconciled BOOLEAN
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    c.id AS contract_id,
    c.contract_number,
    c.status,
    c.installment_price_snapshot AS installment_price,
    c.total_paid AS total_paid_contract,
    c.remaining_balance AS remaining_contract,
    COALESCE((SELECT SUM(s.amount_due) FROM installment_schedules s WHERE s.contract_id = c.id), 0.00)::NUMERIC(14,2) AS schedule_due_sum,
    COALESCE((SELECT SUM(s.amount_paid) FROM installment_schedules s WHERE s.contract_id = c.id), 0.00)::NUMERIC(14,2) AS schedule_paid_sum,
    COALESCE((
      SELECT SUM(CASE WHEN p.payment_type IN ('reversal', 'refund') THEN -p.amount ELSE p.amount END)
      FROM installment_payments p
      WHERE p.contract_id = c.id
    ), 0.00)::NUMERIC(14,2) AS net_payments_sum,
    COALESCE((
      SELECT SUM(CASE WHEN a.allocation_type = 'reversal' THEN -a.allocated_amount ELSE a.allocated_amount END)
      FROM payment_allocations a
      WHERE a.contract_id = c.id
    ), 0.00)::NUMERIC(14,2) AS net_allocations_sum,
    COALESCE((
      SELECT SUM(jl.debit - jl.credit)
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      JOIN chart_of_accounts coa ON coa.id = jl.account_id
      WHERE je.contract_id = c.id AND coa.account_code = '1200'
    ), 0.00)::NUMERIC(14,2) AS ar_ledger_balance,
    COALESCE((
      SELECT SUM(jl.debit)
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      WHERE je.contract_id = c.id
    ), 0.00)::NUMERIC(14,2) AS total_debits,
    COALESCE((
      SELECT SUM(jl.credit)
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.journal_entry_id
      WHERE je.contract_id = c.id
    ), 0.00)::NUMERIC(14,2) AS total_credits,
    (
      -- Schedule sum matches financed amount
      COALESCE((SELECT SUM(s.amount_due) FROM installment_schedules s WHERE s.contract_id = c.id), 0.00) = c.financed_amount
      -- Contract paid equals net payments
      AND c.total_paid = COALESCE((
        SELECT SUM(CASE WHEN p.payment_type IN ('reversal', 'refund') THEN -p.amount ELSE p.amount END)
        FROM installment_payments p
        WHERE p.contract_id = c.id
      ), 0.00)
      -- Contract installments_paid equals schedule paid sum equals net allocations
      AND c.installments_paid = COALESCE((SELECT SUM(s.amount_paid) FROM installment_schedules s WHERE s.contract_id = c.id), 0.00)
      AND c.installments_paid = COALESCE((
        SELECT SUM(CASE WHEN a.allocation_type = 'reversal' THEN -a.allocated_amount ELSE a.allocated_amount END)
        FROM payment_allocations a
        WHERE a.contract_id = c.id
      ), 0.00)
      -- Double entry balances
      AND COALESCE((SELECT SUM(jl.debit) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.journal_entry_id WHERE je.contract_id = c.id), 0.00)
        = COALESCE((SELECT SUM(jl.credit) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.journal_entry_id WHERE je.contract_id = c.id), 0.00)
      -- AR ledger matches remaining balance (or 0 if cancelled)
      AND COALESCE((
        SELECT SUM(jl.debit - jl.credit)
        FROM journal_lines jl
        JOIN journal_entries je ON je.id = jl.journal_entry_id
        JOIN chart_of_accounts coa ON coa.id = jl.account_id
        WHERE je.contract_id = c.id AND coa.account_code = '1200'
      ), 0.00) = CASE WHEN c.status = 'cancelled' THEN 0.00 ELSE c.remaining_balance END
    ) AS is_reconciled
  FROM installment_contracts c
  WHERE p_contract_id IS NULL OR c.id = p_contract_id
  ORDER BY c.created_at DESC;
$$;
