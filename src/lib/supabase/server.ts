import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ServiceError } from "@/lib/supabase/config";

let cachedAdminClient: SupabaseClient | null = null;

/**
 * Returns a server-side Supabase client using the service role key (preferred for
 * backend API routes invoking transactional PostgreSQL RPCs after validation).
 * Throws ServiceError(503) if environment variables are not configured — never
 * falls back to dummy financial data.
 */
export function getSupabaseServerClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || (!serviceKey && !anonKey)) {
    throw new ServiceError(
      "Supabase PostgreSQL is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local and run migrations in supabase/migrations/.",
      503,
      "DATABASE_NOT_CONFIGURED"
    );
  }

  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  cachedAdminClient = createClient(url, serviceKey || anonKey!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedAdminClient;
}
