import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// The "gcash_payment" row in system_settings
export type GcashPayment = { accountName: string; accountNumber: string; qrImage: string };

export function toGcashPayment(value: unknown): GcashPayment {
  const record = (value ?? {}) as Partial<Record<keyof GcashPayment, unknown>>;
  return {
    accountName: String(record.accountName ?? ""),
    accountNumber: String(record.accountNumber ?? ""),
    qrImage: String(record.qrImage ?? ""),
  };
}
