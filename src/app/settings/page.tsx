"use client";

import { useEffect, useState } from "react";
import { Save, Shield, History } from "lucide-react";
import { useToast } from "@/components/Toast";
import type { AuditLogRow, BusinessSettings, NaUserProfile } from "@/lib/na/types";

export default function SettingsPage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [users, setUsers] = useState<NaUserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [saving, setSaving] = useState(false);

  const loadAll = async () => {
    const [sRes, uRes] = await Promise.all([
      fetch("/api/na/settings"),
      fetch("/api/auth/users"),
    ]);
    const sData = await sRes.json();
    const uData = await uRes.json();
    if (sData?.settings) setSettings(sData.settings);
    setAuditLogs(sData?.auditLogs ?? []);
    if (uRes.ok) setUsers(uData?.users ?? []);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await fetch("/api/na/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Update failed");
      toast("Business settings saved.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRole = async (u: NaUserProfile) => {
    const nextRole = u.role === "admin" ? "staff" : "admin";
    const res = await fetch("/api/auth/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: u.id, role: nextRole }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d?.error || "Could not change role", "error");
      return;
    }
    toast(`Updated ${u.full_name} to ${nextRole}.`, "success");
    loadAll();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0b192c] tracking-tight">
          Settings, Users &amp; Audit Logs
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Administrator configuration, role-based access control, and immutable activity trail.
        </p>
      </div>

      {settings && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-xs"
        >
          <h2 className="text-sm font-bold text-[#0b192c]">Business Settings</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name</label>
              <input
                value={settings.business_name}
                onChange={(e) => setSettings({ ...settings, business_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Customer ID Prefix</label>
              <input
                value={settings.id_prefix}
                onChange={(e) => setSettings({ ...settings, id_prefix: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Sender Name</label>
              <input
                value={settings.whatsapp_sender_name}
                onChange={(e) => setSettings({ ...settings, whatsapp_sender_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Default Due Day</label>
              <input
                type="number"
                min={1}
                max={31}
                value={settings.default_due_day}
                onChange={(e) => setSettings({ ...settings, default_due_day: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Phone</label>
              <input
                value={settings.phone || ""}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input
                value={settings.address || ""}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Default WhatsApp Reminder Template
            </label>
            <textarea
              rows={3}
              value={settings.reminder_template}
              onChange={(e) => setSettings({ ...settings, reminder_template: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Placeholders: [Customer Name], [Amount], [Product], [Outstanding]
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Settings"}
          </button>
        </form>
      )}

      {/* Users */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2">
          <Shield className="h-4 w-4 text-blue-300" /> Authorized ERP Users ({users.length})
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-50 border-b text-left text-slate-500">
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Email</th>
              <th className="px-4 py-2.5">Role</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-2.5 font-semibold text-[#0b192c]">{u.full_name}</td>
                <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                <td className="px-4 py-2.5 uppercase font-bold text-blue-700">{u.role}</td>
                <td className="px-4 py-2.5">{u.is_active ? "Active" : "Disabled"}</td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleToggleRole(u)}
                    className="text-blue-600 hover:underline font-medium"
                  >
                    Switch to {u.role === "admin" ? "Staff" : "Admin"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Audit Logs */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3 bg-[#0b192c] text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2">
          <History className="h-4 w-4 text-emerald-300" /> Recent Audit Trail ({auditLogs.length})
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
          {auditLogs.map((a) => (
            <div key={a.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="font-mono font-semibold text-blue-700">{a.action}</span>
                <span className="text-slate-500 ml-2">
                  {a.entity_type} · {a.actor_email || "system"}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                {new Date(a.created_at).toLocaleString("en-PK")}
              </span>
            </div>
          ))}
          {auditLogs.length === 0 && (
            <div className="px-4 py-6 text-center text-slate-400">No audit entries yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}
