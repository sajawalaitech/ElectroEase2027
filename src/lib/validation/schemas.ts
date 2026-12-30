import { z } from "zod";
import { SUPPORTED_DURATIONS } from "@/lib/types/installment";

const pkrAmountSchema = z
  .union([z.number(), z.string()])
  .transform((v) => String(v).trim().replaceAll(",", ""))
  .refine((v) => /^\d+(?:\.\d{1,2})?$/.test(v), {
    message: "Amount must be a non-negative number with at most 2 decimal places.",
  })
  .refine((v) => Number(v) > 0, {
    message: "Amount must be greater than PKR 0.00.",
  });

const percentageSchema = z
  .union([z.number(), z.string()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(?:\.\d{1,2})?$/.test(v), {
    message: "Percentage must be a number with at most 2 decimal places.",
  })
  .refine((v) => Number(v) >= 0 && Number(v) < 100, {
    message: "Down payment percentage must be at least 0% and less than 100%.",
  });

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.");

export const paymentMethodSchema = z.enum([
  "cash",
  "bank_transfer",
  "cheque",
  "jazzcash",
  "easypaisa",
  "card",
  "adjustment",
]);

export const durationSchema = z
  .number()
  .int()
  .refine(
    (v) => (SUPPORTED_DURATIONS as readonly number[]).includes(v),
    `Duration must be one of: ${SUPPORTED_DURATIONS.join(", ")} months.`
  );

export const calculateRequestSchema = z.object({
  installmentPrice: pkrAmountSchema,
  downPaymentPct: percentageSchema.optional().default("20"),
  durationMonths: z.coerce.number().pipe(durationSchema),
  startDate: isoDateSchema.optional(),
});

export const createContractSchema = z.object({
  customerId: z.string().uuid("Valid customer UUID required."),
  productId: z.string().uuid("Valid product UUID required."),
  salesEmployeeId: z.string().uuid("Valid sales employee UUID required."),
  approvedByEmployeeId: z.string().uuid().optional().nullable(),
  durationMonths: z.coerce.number().pipe(durationSchema),
  downPaymentPct: percentageSchema.optional().default("20"),
  downPaymentMethod: paymentMethodSchema.optional().default("cash"),
  downPaymentReference: z.string().max(120).optional().nullable(),
  startDate: isoDateSchema.optional(),
  notes: z.string().max(1000).optional().nullable(),
  idempotencyKey: z.string().max(128).optional().nullable(),
});

export const recordPaymentSchema = z.object({
  contractId: z.string().uuid("Valid contract UUID required."),
  amount: pkrAmountSchema,
  paymentMethod: paymentMethodSchema,
  paymentReference: z
    .string()
    .trim()
    .min(3, "Payment reference must be at least 3 characters.")
    .max(120),
  receivedByEmployeeId: z.string().uuid("Valid employee UUID required."),
  idempotencyKey: z.string().max(128).optional().nullable(),
  paidAt: z.string().datetime().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  targetScheduleIds: z.array(z.string().uuid()).optional().nullable(),
});

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(5, "Reason must be at least 5 characters.").max(500),
  actorEmployeeId: z.string().uuid("Valid approving employee UUID required."),
  isRefund: z.boolean().optional().default(false),
  reversalReference: z.string().trim().max(120).optional().nullable(),
});

export const earlySettlementSchema = z.object({
  paymentMethod: paymentMethodSchema,
  paymentReference: z
    .string()
    .trim()
    .min(3, "Payment reference must be at least 3 characters.")
    .max(120),
  receivedByEmployeeId: z.string().uuid("Valid employee UUID required."),
  notes: z.string().max(1000).optional().nullable(),
  idempotencyKey: z.string().max(128).optional().nullable(),
});

export const cancelContractSchema = z.object({
  reason: z.string().trim().min(5, "Cancellation reason must be at least 5 characters.").max(500),
  actorEmployeeId: z.string().uuid("Valid approving employee UUID required."),
  refundConfirmedPayments: z.boolean().optional().default(false),
});

export const createProductSchema = z
  .object({
    sku: z.string().trim().min(2).max(64),
    name: z.string().trim().min(2).max(200),
    category: z.string().trim().min(2).max(100).optional().default("Electronics"),
    brand: z.string().trim().max(100).optional().nullable(),
    modelNumber: z.string().trim().max(100).optional().nullable(),
    description: z.string().max(1000).optional().nullable(),
    cashSellingPrice: pkrAmountSchema,
    installmentSellingPrice: pkrAmountSchema,
    stockQuantity: z.coerce.number().int().min(0),
  })
  .refine(
    (data) => Number(data.installmentSellingPrice) >= Number(data.cashSellingPrice),
    {
      message: "Installment selling price must be greater than or equal to cash selling price.",
      path: ["installmentSellingPrice"],
    }
  );

export const updateProductPriceSchema = z
  .object({
    cashSellingPrice: pkrAmountSchema.optional(),
    installmentSellingPrice: pkrAmountSchema.optional(),
    stockQuantity: z.coerce.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.cashSellingPrice === undefined ||
      d.installmentSellingPrice === undefined ||
      Number(d.installmentSellingPrice) >= Number(d.cashSellingPrice),
    {
      message: "Installment selling price must be >= cash selling price.",
      path: ["installmentSellingPrice"],
    }
  );

export const createCustomerSchema = z.object({
  customerCode: z.string().trim().min(2).max(40),
  fullName: z.string().trim().min(2).max(150),
  cnic: z
    .string()
    .trim()
    .regex(/^\d{5}-\d{7}-\d{1}$/, "CNIC must follow format 00000-0000000-0."),
  phone: z.string().trim().min(7).max(30),
  email: z.string().email().optional().nullable().or(z.literal("")),
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(80).optional().default("Lahore"),
  creditLimit: z
    .union([z.number(), z.string()])
    .transform((v) => String(v).trim())
    .refine((v) => /^\d+(?:\.\d{1,2})?$/.test(v), "Invalid credit limit.")
    .optional()
    .default("0.00"),
  isVerified: z.boolean().optional().default(false),
  verifiedByEmployeeId: z.string().uuid().optional().nullable(),
});
