import type { BillStatus, RentConfig } from "@/types/database";

export function rentFromConfig(
  rentConfig: RentConfig,
  occupancyCount: number,
): number {
  const key = String(occupancyCount);
  const raw = rentConfig[key] ?? rentConfig[occupancyCount as unknown as string];
  if (typeof raw === "number" && !Number.isNaN(raw)) return Math.round(raw);
  return 0;
}

export function depositFromRent(rent: number): number {
  return Math.round(0.5 * rent);
}

export function electricityAmount(units: number, rate: number): number {
  return Math.round(units * rate);
}

export function billStatusFromPaid(
  paidAmount: number,
  totalAmount: number,
): BillStatus {
  if (totalAmount <= 0) return paidAmount > 0 ? "paid" : "pending";
  if (paidAmount >= totalAmount) return "paid";
  if (paidAmount > 0) return "partial";
  return "pending";
}

export function moveOutRefund(params: {
  depositAmount: number;
  pendingBillsTotal: number;
  damages: number;
}): number {
  return params.depositAmount - params.pendingBillsTotal - params.damages;
}
