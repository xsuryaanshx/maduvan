import type { Bill } from "@/types/database";

const statusStyles: Record<Bill["status"], string> = {
  draft: "bg-violet-50 text-violet-900",
  pending: "bg-amber-50 text-amber-900",
  partial: "bg-sky-50 text-sky-900",
  paid: "bg-emerald-50 text-emerald-900",
};

export function BillSummary({
  bills,
}: {
  bills: (Bill & { tenant_name?: string; room_name?: string })[];
}) {
  if (bills.length === 0) {
    return (
      <p className="text-sm text-stone-500">No bills for this month yet.</p>
    );
  }

  return (
    <ul className="space-y-2">
      {bills.map((b) => (
        <li
          key={b.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm"
        >
          <div>
            <p className="font-medium text-stone-900">
              {b.tenant_name ?? "Tenant"}
            </p>
            <p className="text-stone-500">
              {b.room_name ?? ""} · {b.month}
            </p>
          </div>
          <div className="text-right">
            <p className="font-semibold tabular-nums">
              ₹{b.total_amount.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-stone-500">
              Paid ₹{b.paid_amount.toLocaleString("en-IN")}
            </p>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusStyles[b.status]}`}
          >
            {b.status}
          </span>
        </li>
      ))}
    </ul>
  );
}
