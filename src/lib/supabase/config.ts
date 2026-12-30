export class ServiceError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status = 400, code = "BAD_REQUEST", details?: unknown) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
}

export function getCompanyInfo() {
  return {
    name: process.env.COMPANY_NAME || "ElectroEase Electronics (Pvt.) Ltd.",
    address: process.env.COMPANY_ADDRESS || "Main Boulevard, Gulberg III, Lahore, Pakistan",
    phone: process.env.COMPANY_PHONE || "+92-42-35750000",
    ntn: process.env.COMPANY_NTN || "1234567-8",
  };
}
