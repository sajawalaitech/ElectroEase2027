"use client";

import { useState } from "react";
import { CheckCircle2, ExternalLink, MessageCircle, Send, X } from "lucide-react";
import type { WhatsAppReceiptResult } from "@/lib/types/installment";

/**
 * Displays automatic/manual WhatsApp receipt delivery status right after
 * recording a payment, down payment, or early settlement.
 */
export function WhatsAppStatusCard({
  whatsapp,
}: {
  whatsapp: WhatsAppReceiptResult | null | undefined;
}) {
  if (!whatsapp) return null;

  if (whatsapp.status === "sent") {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            <strong>WhatsApp receipt sent automatically</strong> to +{whatsapp.recipientPhone}
            {whatsapp.providerMessageId ? ` (ID: ${whatsapp.providerMessageId.slice(0, 18)}...)` : ""}
          </span>
        </div>
        {whatsapp.whatsappUrl && (
          <a
            href={whatsapp.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline"
          >
            Open Chat <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    );
  }

  if (whatsapp.status === "manual_link_ready" && whatsapp.whatsappUrl) {
    return (
      <div className="rounded-lg border border-[#25D366]/40 bg-[#ecfdf3] p-3.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-[#16a34a] shrink-0" />
          <span>
            <strong>WhatsApp receipt ready</strong> for +{whatsapp.recipientPhone}. Click to send receiving now.
          </span>
        </div>
        <a
          href={whatsapp.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16a34a] text-white font-semibold hover:bg-[#15803d]"
        >
          <Send className="h-3.5 w-3.5" />
          Send via WhatsApp
        </a>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
      <span>
        <strong>WhatsApp delivery note:</strong>{" "}
        {whatsapp.error || "Could not dispatch WhatsApp message automatically."}
      </span>
      {whatsapp.whatsappUrl && (
        <a
          href={whatsapp.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-amber-900 hover:underline"
        >
          Send Manually <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );
}

/**
 * Compact button used in Payment History and Contract Detail tables to
 * preview, send, or resend any payment receipt via WhatsApp.
 */
export function WhatsAppReceiptButton({ paymentId }: { paymentId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [cloudConfigured, setCloudConfigured] = useState(false);
  const [sendResult, setSendResult] = useState<WhatsAppReceiptResult | null>(null);

  async function openModal() {
    setOpen(true);
    setLoading(true);
    setError(null);
    setSendResult(null);
    try {
      const res = await fetch(`/api/payments/${paymentId}/whatsapp`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load WhatsApp receipt.");
      setPhone(json.data.recipientPhone);
      setMessageBody(json.data.messageBody);
      setWhatsappUrl(json.data.whatsappUrl);
      setCloudConfigured(Boolean(json.data.cloudApiConfigured));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load preview.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/payments/${paymentId}/whatsapp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneOverride: phone.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "WhatsApp send failed.");
      setSendResult(json.data as WhatsAppReceiptResult);
      setWhatsappUrl(json.data.whatsappUrl);
      setMessageBody(json.data.messageBody);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Send failed.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="inline-flex items-center gap-1 text-xs font-medium text-[#15803d] hover:underline"
        title="Send receiving via WhatsApp"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        WhatsApp
      </button>

      {open && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50 text-left">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-5 w-5 text-[#16a34a]" />
                <h3 className="text-base font-bold text-slate-900">
                  Send Receipt via WhatsApp
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loading ? (
              <div className="py-8 text-center text-sm text-slate-500">
                Preparing WhatsApp receiving...
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Recipient WhatsApp Number (Pakistan / E.164)
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="923001234567"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Receipt Message Preview
                  </label>
                  <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-800 max-h-60 overflow-y-auto font-sans">
                    {messageBody}
                  </pre>
                </div>

                {!cloudConfigured && (
                  <p className="text-[11px] text-slate-500">
                    Meta Cloud API credentials are not configured in <code>.env.local</code>, so this logs the attempt and opens WhatsApp directly with the receipt pre-filled.
                  </p>
                )}

                {sendResult && <WhatsAppStatusCard whatsapp={sendResult} />}

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                  >
                    Close
                  </button>
                  {cloudConfigured ? (
                    <button
                      type="button"
                      onClick={handleSend}
                      disabled={sending}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16a34a] text-white text-xs font-semibold hover:bg-[#15803d] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sending ? "Sending..." : "Send Automatically"}
                    </button>
                  ) : (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        void handleSend();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16a34a] text-white text-xs font-semibold hover:bg-[#15803d]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Open WhatsApp &amp; Send
                    </a>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
