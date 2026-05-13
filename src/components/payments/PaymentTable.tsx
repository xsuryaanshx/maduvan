"use client";

import type { Payment } from "@/types/database";

const typeLabels: Record<Payment["type"], string> = {
  rent: "Rent",
  deposit: "Deposit",
  electricity: "Electricity",
  adjustment: "Adjustment",
};

export function PaymentTable({
  payments,
}: {
  payments: Payment[];
}) {
  if (payments.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-stone-200 bg-white py-8 text-center text-sm text-stone-500">
        No payments in this range.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-200 bg-stone-50 text-xs font-medium uppercase tracking-wide text-stone-500">
          <tr>
            <th className="px-4 py-3">Date</th>
            <th className="px-4 py-3">Tenant</th>
            <th className="px-4 py-3">Type</th>
            <th className="px-4 py-3">Month</th>
            <th className="px-4 py-3 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {payments.map((p) => (
            <tr key={p.id} className="hover:bg-stone-50/80">
              <td className="px-4 py-3 tabular-nums text-stone-600">
                {new Date(p.created_at).toLocaleDateString("en-IN")}
              </td>
              <td className="px-4 py-3 text-stone-600">
                {(p as Payment & { tenant_name?: string }).tenant_name ?? "—"}
              </td>
              <td className="px-4 py-3">{typeLabels[p.type]}</td>
              <td className="px-4 py-3 tabular-nums text-stone-600">
                {p.month ?? "—"}
              </td>
              <td className="px-4 py-3 text-right font-medium tabular-nums">
                ₹{p.amount.toLocaleString("en-IN")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
