import { z } from "zod";

export const createCustomerSaleSchema = z.object({
  serial_number: z.coerce.number().int().positive().optional(),
  customer_code: z.string().trim().max(40).optional(),
  full_name: z.string().trim().min(1, "Customer name is required").max(160),
  contact_raw: z.string().trim().max(80).optional().default(""),
  guarantor_1: z.string().trim().max(160).optional().default(""),
  guarantor_2: z.string().trim().max(160).optional().default(""),
  issued_by: z.string().trim().max(80).optional().default(""),
  cheque_taken: z.string().trim().max(30).optional().default("No"),
  box_taken: z.string().trim().max(30).optional().default("No"),
  remarks: z.string().trim().max(500).optional().default(""),
  inventory_id: z.string().uuid().nullable().optional(),
  imei_last_4: z.string().trim().max(10).optional().default(""),
  delivery_status: z.enum(["pending", "delivered", "cancelled"]).default("delivered"),
  product_name: z.string().trim().min(1, "Product name is required").max(200),
  purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
  market_price: z.coerce.number().min(0).default(0),
  selling_price: z.coerce.number().min(0),
  our_price: z.coerce.number().min(0).nullable().optional(),
  discount: z.coerce.number().min(0).default(0),
  fine: z.coerce.number().default(0),
  due_day: z.coerce.number().int().min(1).max(31).default(10),
  starting_month: z.coerce.number().int().min(1).max(12),
  number_of_installments: z.coerce.number().int().min(1).max(24).default(6),
  monthly_installment: z.coerce.number().min(0).optional(),
  monthly_installment_spec: z.string().trim().max(100).nullable().optional(),
  down_payment: z.coerce.number().min(0).default(0),
  down_payment_method: z
    .enum(["cash", "bank_transfer", "jazzcash", "easypaisa", "cheque", "card", "other"])
    .default("cash"),
});

export const updateCustomerSaleSchema = z.object({
  customer_id: z.string().uuid(),
  sale_id: z.string().uuid(),
  full_name: z.string().trim().min(1).max(160).optional(),
  contact_raw: z.string().trim().max(80).optional(),
  guarantor_1: z.string().trim().max(160).optional(),
  guarantor_2: z.string().trim().max(160).optional(),
  issued_by: z.string().trim().max(80).optional(),
  cheque_taken: z.string().trim().max(30).optional(),
  box_taken: z.string().trim().max(30).optional(),
  remarks: z.string().trim().max(500).optional(),
  imei_last_4: z.string().trim().max(10).optional(),
  delivery_status: z.enum(["pending", "delivered", "cancelled"]).optional(),
  product_name: z.string().trim().min(1).max(200).optional(),
  purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  market_price: z.coerce.number().min(0).optional(),
  selling_price: z.coerce.number().min(0).optional(),
  our_price: z.coerce.number().min(0).nullable().optional(),
  discount: z.coerce.number().min(0).optional(),
  fine: z.coerce.number().optional(),
  due_day: z.coerce.number().int().min(1).max(31).optional(),
  starting_month: z.coerce.number().int().min(1).max(12).optional(),
  number_of_installments: z.coerce.number().int().min(1).max(24).optional(),
  monthly_installment: z.coerce.number().min(0).optional(),
  monthly_installment_spec: z.string().trim().max(100).nullable().optional(),
  down_payment: z.coerce.number().min(0).optional(),
});

export const recordPaymentSchema = z.object({
  sale_id: z.string().uuid(),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payment_type: z
    .enum(["down_payment", "installment", "advance", "fine_payment", "adjustment"])
    .default("installment"),
  payment_method: z
    .enum(["cash", "bank_transfer", "jazzcash", "easypaisa", "cheque", "card", "other"])
    .default("cash"),
  payment_reference: z.string().trim().max(80).optional(),
  installment_number: z.coerce.number().int().min(0).max(24).nullable().optional(),
  remarks: z.string().trim().max(400).optional(),
});

export const expenseSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  category_id: z.string().uuid(),
  amount: z.coerce.number().min(0),
  remarks: z.string().trim().max(400).optional().default(""),
});

export const inventorySchema = z.object({
  brand: z.string().trim().min(1, "Brand is required").max(80),
  model: z.string().trim().min(1, "Model is required").max(120),
  ram: z.string().trim().max(30).optional().default(""),
  storage: z.string().trim().max(30).optional().default(""),
  quantity: z.coerce.number().int().min(0, "Quantity cannot be negative"),
  price: z.coerce.number().min(0, "Price cannot be negative"),
  remarks: z.string().trim().max(300).optional().default(""),
});

export const reminderLogSchema = z.object({
  customer_id: z.string().uuid(),
  sale_id: z.string().uuid(),
  recipient_phone: z.string().trim().min(7).max(25),
  message_body: z.string().trim().min(1).max(2000),
  channel: z.enum(["whatsapp", "sms", "call"]).default("whatsapp"),
  status_snapshot: z.string().optional(),
  overdue_amount_snapshot: z.coerce.number().optional().default(0),
  outstanding_snapshot: z.coerce.number().optional().default(0),
});
