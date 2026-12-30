import { formatPKR } from "@/lib/installment/money";
import { getCompanyInfo } from "@/lib/supabase/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getContractDetail, getPaymentById } from "@/lib/services/installment-service";
import type {
  InstallmentPayment,
  PaymentType,
  WhatsAppMessageType,
  WhatsAppNotification,
  WhatsAppReceiptResult,
} from "@/lib/types/installment";

/**
 * Normalize Pakistani (or international) phone numbers into digits-only E.164 format
 * expected by both Meta WhatsApp Cloud API and wa.me links.
 * Examples:
 * - "0300-1234567"      -> "923001234567"
 * - "+92 300 1234567"   -> "923001234567"
 * - "00923001234567"    -> "923001234567"
 * - "3001234567"        -> "923001234567"
 * - "923001234567"      -> "923001234567"
 */
export function normalizeWhatsAppPhone(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  if (!cleaned) {
    throw new Error("Customer phone number is missing.");
  }

  let digits = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  digits = digits.replace(/\D/g, "");

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  // Pakistan local mobile/landline starting with 0 (e.g. 03001234567 -> 923001234567)
  if (digits.startsWith("0") && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("3")) {
    // 10-digit PK mobile without leading 0
    digits = `92${digits}`;
  }

  if (!/^[0-9]{10,15}$/.test(digits)) {
    throw new Error(
      `Invalid WhatsApp phone number "${raw}". Expected a valid Pakistani or international number (e.g. 0300-1234567 or +923001234567).`
    );
  }

  return digits;
}

export function mapPaymentTypeToWhatsAppType(paymentType: PaymentType): WhatsAppMessageType {
  switch (paymentType) {
    case "down_payment":
      return "down_payment_receipt";
    case "advance":
      return "advance_receipt";
    case "early_settlement":
      return "settlement_receipt";
    case "reversal":
      return "reversal_notice";
    case "refund":
      return "refund_notice";
    default:
      return "installment_receipt";
  }
}

export function isWhatsAppCloudApiConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function buildWhatsAppClickToChatUrl(normalizedPhone: string, messageBody: string): string {
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(messageBody)}`;
}

/**
 * Format an official PKR receiving/receipt message for WhatsApp.
 */
export function buildPaymentReceiptWhatsAppMessage(
  payment: InstallmentPayment,
  options?: {
    remainingBalance?: string;
    receiptPdfUrl?: string;
    companyName?: string;
  }
): string {
  const company = options?.companyName || getCompanyInfo().name;
  const isReversal = payment.payment_type === "reversal" || payment.payment_type === "refund";
  const customerName = payment.customer?.full_name || "Valued Customer";
  const contractNo = payment.contract?.contract_number || payment.contract_id;
  const productName = payment.contract?.product_name_snapshot || "Electronics Item";

  const heading = isReversal
    ? payment.payment_type === "refund"
      ? "REFUND VOUCHER"
      : "PAYMENT REVERSAL NOTICE"
    : payment.payment_type === "early_settlement"
      ? "EARLY SETTLEMENT RECEIPT"
      : payment.payment_type === "down_payment"
        ? "DOWN PAYMENT RECEIPT"
        : payment.payment_type === "advance"
          ? "ADVANCE PAYMENT RECEIPT"
          : "INSTALLMENT PAYMENT RECEIPT";

  const dateStr = new Date(payment.paid_at).toLocaleString("en-PK", {
    timeZone: process.env.APP_TIMEZONE || "Asia/Karachi",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  const lines: string[] = [
    `*${company}*`,
    `*${heading}*`,
    ``,
    `Assalam-o-Alaikum ${customerName},`,
    isReversal
      ? `A ${payment.payment_type} transaction has been recorded against your installment contract:`
      : `We have received your payment. Thank you! Here are your receipt details:`,
    ``,
    `*Receipt No:* ${payment.receipt_number}`,
    `*Contract No:* ${contractNo}`,
    `*Product:* ${productName}`,
    `*Amount:* ${isReversal ? "-" : ""}${formatPKR(payment.amount)}`,
    `*Method:* ${payment.payment_method.replaceAll("_", " ").toUpperCase()}`,
    `*Reference:* ${payment.payment_reference}`,
    `*Date:* ${dateStr}`,
  ];

  if (payment.allocations && payment.allocations.length > 0) {
    const breakdown = payment.allocations
      .map(
        (a) =>
          `  • Inst #${a.schedule?.installment_number ?? "-"} (${a.schedule?.due_date ?? "-"}): ${formatPKR(a.allocated_amount)}`
      )
      .join("\n");
    lines.push(``, `*Allocated To:*`, breakdown);
  }

  if (options?.remainingBalance !== undefined) {
    lines.push(``, `*Remaining Balance:* ${formatPKR(options.remainingBalance)}`);
  }

  if (isReversal && payment.reversal_reason) {
    lines.push(`*Reason:* ${payment.reversal_reason}`);
  }

  if (options?.receiptPdfUrl) {
    lines.push(``, `Download PDF Receipt: ${options.receiptPdfUrl}`);
  }

  lines.push(
    ``,
    `This is an official computer-generated receiving from ElectroEase ERP.`
  );

  return lines.join("\n");
}

interface MetaGraphResponse {
  messages?: Array<{ id?: string }>;
  error?: { message?: string; code?: number };
}

/**
 * Send a text message via Meta's official WhatsApp Business Cloud API.
 */
async function sendViaMetaCloudApi(
  recipientPhone: string,
  messageBody: string
): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || "v21.0";

  if (!token || !phoneNumberId) {
    return { ok: false, error: "WhatsApp Cloud API credentials are not configured." };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipientPhone,
          type: "text",
          text: {
            preview_url: true,
            body: messageBody,
          },
        }),
      }
    );

    const json = (await res.json().catch(() => ({}))) as MetaGraphResponse;
    if (!res.ok) {
      return {
        ok: false,
        error: json.error?.message || `WhatsApp API responded with HTTP ${res.status}`,
      };
    }

    const messageId = json.messages?.[0]?.id;
    if (!messageId) {
      return { ok: false, error: "WhatsApp API did not return a message ID." };
    }

    return { ok: true, messageId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error calling WhatsApp Cloud API.",
    };
  }
}

/**
 * Build a preview of the WhatsApp receipt & click-to-send link (without logging a send).
 */
export async function getPaymentWhatsAppPreview(
  paymentId: string,
  phoneOverride?: string
): Promise<{
  recipientPhone: string;
  messageType: WhatsAppMessageType;
  messageBody: string;
  whatsappUrl: string;
  cloudApiConfigured: boolean;
  notifications: WhatsAppNotification[];
}> {
  const payment = await getPaymentById(paymentId);
  const contract = await getContractDetail(payment.contract_id).catch(() => null);
  const rawPhone =
    phoneOverride?.trim() ||
    (payment.customer as { phone?: string } | undefined)?.phone ||
    contract?.customer?.phone ||
    "";

  const recipientPhone = normalizeWhatsAppPhone(rawPhone);
  const baseUrl = process.env.APP_BASE_URL?.trim().replace(/\/$/, "");
  const receiptPdfUrl =
    baseUrl && !baseUrl.includes("localhost")
      ? `${baseUrl}/api/payments/${payment.id}/receipt`
      : undefined;

  const messageBody = buildPaymentReceiptWhatsAppMessage(payment, {
    remainingBalance: contract?.remaining_balance,
    receiptPdfUrl,
  });

  const supabase = getSupabaseServerClient();
  const { data: history } = await supabase
    .from("whatsapp_notifications")
    .select("*")
    .eq("payment_id", paymentId)
    .order("created_at", { ascending: false });

  return {
    recipientPhone,
    messageType: mapPaymentTypeToWhatsAppType(payment.payment_type),
    messageBody,
    whatsappUrl: buildWhatsAppClickToChatUrl(recipientPhone, messageBody),
    cloudApiConfigured: isWhatsAppCloudApiConfigured(),
    notifications: (history ?? []) as WhatsAppNotification[],
  };
}

/**
 * Dispatch a WhatsApp payment receipt for a confirmed payment (or reversal/refund).
 * - Uses official Meta WhatsApp Cloud API automatically when credentials exist.
 * - Otherwise logs a ready-to-send wa.me link with status `manual_link_ready`.
 * - Never throws on delivery failures when called with `safe: true` after a payment commit.
 */
export async function sendPaymentWhatsAppReceipt(
  paymentId: string,
  options?: {
    phoneOverride?: string;
    sentByEmployeeId?: string | null;
    forceManualLink?: boolean;
  }
): Promise<WhatsAppReceiptResult> {
  const payment = await getPaymentById(paymentId);
  const contract = await getContractDetail(payment.contract_id).catch(() => null);

  const rawPhone =
    options?.phoneOverride?.trim() ||
    (payment.customer as { phone?: string } | undefined)?.phone ||
    contract?.customer?.phone ||
    "";

  const recipientPhone = normalizeWhatsAppPhone(rawPhone);
  const messageType = mapPaymentTypeToWhatsAppType(payment.payment_type);

  const baseUrl = process.env.APP_BASE_URL?.trim().replace(/\/$/, "");
  const receiptPdfUrl =
    baseUrl && !baseUrl.includes("localhost")
      ? `${baseUrl}/api/payments/${payment.id}/receipt`
      : undefined;

  const messageBody = buildPaymentReceiptWhatsAppMessage(payment, {
    remainingBalance: contract?.remaining_balance,
    receiptPdfUrl,
  });

  const whatsappUrl = buildWhatsAppClickToChatUrl(recipientPhone, messageBody);
  const useCloudApi = !options?.forceManualLink && isWhatsAppCloudApiConfigured();

  let status: WhatsAppReceiptResult["status"] = "manual_link_ready";
  let provider: WhatsAppReceiptResult["provider"] = "wa_me_link";
  let providerMessageId: string | null = null;
  let error: string | null = null;
  let sentAt: string | null = null;

  if (useCloudApi) {
    provider = "meta_cloud_api";
    const apiRes = await sendViaMetaCloudApi(recipientPhone, messageBody);
    if (apiRes.ok) {
      status = "sent";
      providerMessageId = apiRes.messageId;
      sentAt = new Date().toISOString();
    } else {
      status = "failed";
      error = apiRes.error;
    }
  }

  let notificationId: string | null = null;
  try {
    const supabase = getSupabaseServerClient();
    const { data } = await supabase
      .from("whatsapp_notifications")
      .insert({
        payment_id: payment.id,
        contract_id: payment.contract_id,
        customer_id: payment.customer_id,
        recipient_phone: recipientPhone,
        message_type: messageType,
        message_body: messageBody,
        provider,
        provider_message_id: providerMessageId,
        status,
        error_message: error,
        sent_by_employee_id: options?.sentByEmployeeId ?? payment.received_by_employee_id,
        sent_at: sentAt,
      })
      .select("id")
      .single();
    notificationId = (data as { id?: string } | null)?.id ?? null;
  } catch {
    // Notification audit log error must never invalidate a committed payment receipt.
  }

  return {
    notificationId,
    status,
    provider,
    recipientPhone,
    messageType,
    messageBody,
    whatsappUrl,
    providerMessageId,
    error,
  };
}

/**
 * Best-effort wrapper called right after committing a financial payment/contract/settlement.
 * Returns null only if the customer lacks a valid phone number or lookup fails — never throws.
 */
export async function tryAutoSendPaymentWhatsApp(
  paymentId: string | null | undefined,
  sentByEmployeeId?: string | null
): Promise<WhatsAppReceiptResult | null> {
  if (!paymentId) return null;
  try {
    return await sendPaymentWhatsAppReceipt(paymentId, { sentByEmployeeId });
  } catch (err) {
    return {
      notificationId: null,
      status: "failed",
      provider: isWhatsAppCloudApiConfigured() ? "meta_cloud_api" : "wa_me_link",
      recipientPhone: "",
      messageType: "installment_receipt",
      messageBody: "",
      whatsappUrl: "",
      providerMessageId: null,
      error: err instanceof Error ? err.message : "Could not prepare WhatsApp receipt.",
    };
  }
}
