import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "ElectroEase ERP — Installment Engine",
  description:
    "Fixed-price PKR installment financing engine, payment allocation, accounting reconciliation, and PDF contract generation for ElectroEase ERP.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
