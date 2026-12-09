export type Category = { id: number; name: string; slug: string };
export type ProductSummary = {
  id: number; slug: string; name: string; brand: string; pack: string;
  image: string; category: string; category_id: number;
};
export type Product = ProductSummary & { description: string };
export type Offer = {
  platform: string; platform_slug: string; price: number; mrp: number | null;
  available: boolean | null; eta_minutes: number | null; observed_at: string;
  source: "fixture" | "approved"; stale: boolean; image: string;
};
export type Comparison = ProductSummary & { offers: Offer[]; best_price: number | null };
export type ListingSummary = { id: number; price: number; stock: number; vendor: string; product: ProductSummary; can_edit_product: boolean };
export type Listing = ListingSummary & { product: Product };
export type Status = "placed" | "processing" | "shipped" | "delivered";
export type Group = {
  id: number; order_id: string; vendor: string; subtotal: number; status: Status;
  items: { name: string; pack: string; unit_price: number; quantity: number }[];
};
export type VendorOrder = Group & { recipient: string; address: string; pin: string; created_at: string };
export type Order = {
  id: string; total: number; recipient: string; address: string; pin: string; created_at: string;
  payment_status: string; groups: Group[];
};
export type User = {
  username: string; name: string; admin: boolean;
  vendor: { name: string; status: "approved" | "pending" | "rejected" } | null;
};
export type Session = { csrf: string; demo: boolean; demo_accounts: boolean; user: User | null };

let csrf = "";

function describeError(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(describeError).join(" ");
  if (value && typeof value === "object") {
    return Object.entries(value).map(([field, message]) => {
      const prefix = ["detail", "non_field_errors"].includes(field) ? "" : field.replaceAll("_", " ") + " — ";
      return prefix + describeError(message);
    }).join(" ");
  }
  return "";
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    signal: options.signal,
    headers: options.method ? { "Content-Type": "application/json", "X-CSRFToken": csrf } : {},
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, describeError(payload) || "The service is unavailable. Try again.");
  if (payload?.csrf) csrf = payload.csrf;
  return payload as T;
}

export const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
}).format(paise / 100);

export const dateTime = (value: string) => new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
}).format(new Date(value));

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}
