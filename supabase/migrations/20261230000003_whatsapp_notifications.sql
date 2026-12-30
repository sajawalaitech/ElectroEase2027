-- ============================================================================
-- ElectroEase ERP — WhatsApp Payment Receipt Notifications
-- Tracks every automatic (Meta Cloud API) or click-to-send (wa.me) receipt
-- dispatched when a customer pays an installment, down payment, settlement,
-- or receives a reversal/refund notice.
-- ============================================================================

CREATE TABLE IF NOT EXISTS whatsapp_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES installment_payments(id),
  contract_id UUID NOT NULL REFERENCES installment_contracts(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  recipient_phone TEXT NOT NULL CHECK (recipient_phone ~ '^[0-9]{10,15}$'),
  message_type TEXT NOT NULL CHECK (message_type IN (
    'down_payment_receipt',
    'installment_receipt',
    'advance_receipt',
    'settlement_receipt',
    'reversal_notice',
    'refund_notice'
  )),
  message_body TEXT NOT NULL CHECK (char_length(trim(message_body)) > 0),
  provider TEXT NOT NULL CHECK (provider IN ('meta_cloud_api', 'wa_me_link')),
  provider_message_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'manual_link_ready')),
  error_message TEXT,
  sent_by_employee_id UUID REFERENCES employees(id),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_notif_payment ON whatsapp_notifications(payment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_notif_contract ON whatsapp_notifications(contract_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_notif_customer ON whatsapp_notifications(customer_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_notif_sent_by ON whatsapp_notifications(sent_by_employee_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_notif_status ON whatsapp_notifications(status);

-- Append-only audit integrity: prevent deleting notification history
CREATE TRIGGER trg_no_delete_whatsapp_notifications
  BEFORE DELETE ON whatsapp_notifications
  FOR EACH ROW EXECUTE FUNCTION prohibit_financial_delete();

-- Enable Row Level Security (consistent with all ERP tables)
ALTER TABLE whatsapp_notifications ENABLE ROW LEVEL SECURITY;
