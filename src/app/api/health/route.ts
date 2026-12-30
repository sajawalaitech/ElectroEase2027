import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    databaseConfigured: isSupabaseConfigured(),
    currency: "PKR",
    timestamp: new Date().toISOString(),
  });
}
