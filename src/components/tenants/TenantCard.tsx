import Link from "next/link";
import type { TenantListBillSummary, TenantWithRoom } from "@/types/database";

const emptySummary: TenantListBillSummary = {
  openBills: 0,
  totalDue: 0,
  paidBills: 0,
  totalBills: 0,
  paymentsRecorded: 0,
  oldestUnpaidMonth: null,
};

export function TenantCard({
  tenant,
  summary = emptySummary,
}: {
  tenant: TenantWithRoom;
  summary?: TenantListBillSummary;
}) {
  const roomName = tenant.rooms?.name ?? "—";
  const phone = tenant.phone?.trim();
  const moveIn = tenant.move_in_date
    ? new Date(tenant.move_in_date + "T12:00:00").toLocaleDateString("en-IN", {
        month: "short",
        year: "numeric",
        day: "numeric",
      })
    : null;

  return (
    <Link
      href={`/tenants/${tenant.id}`}
      className="block rounded-xl border border-stone-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-stone-900">{tenant.name}</h3>
          <p className="mt-1 text-sm text-stone-500">{roomName}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
            tenant.status === "active"
              ? "bg-emerald-50 text-emerald-800"
              : "bg-stone-100 text-stone-600"
          }`}
        >
          {tenant.status}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-stone-500">Monthly rent</dt>
          <dd className="font-medium tabular-nums">
            ₹{tenant.rent.toLocaleString("en-IN")}
          </dd>
        </div>
        <div>
          <dt className="text-stone-500">Deposit held</dt>
          <dd className="font-medium tabular-nums">
            ₹{tenant.deposit_amount.toLocaleString("en-IN")}
          </dd>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <dt className="text-stone-500">Occupancy</dt>
          <dd className="font-medium tabular-nums">{tenant.occupancy_count}</dd>
        </div>

        <div className="col-span-2 border-t border-stone-100 pt-2 sm:col-span-3" />

        <div>
          <dt className="text-stone-500">Amount due</dt>
          <dd
            className={`font-semibold tabular-nums ${
              summary.totalDue > 0 ? "text-amber-800" : "text-stone-800"
            }`}
          >
            ₹{summary.totalDue.toLocaleString("en-IN")}
          </dd>
        </div>
        <div>
          <dt className="text-stone-500">Open bills</dt>
          <dd className="font-medium tabular-nums">{summary.openBills}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Bills paid</dt>
          <dd className="font-medium tabular-nums">{summary.paidBills}</dd>
        </div>

        <div>
          <dt className="text-stone-500">All bills</dt>
          <dd className="text-stone-700 tabular-nums">{summary.totalBills}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Payments logged</dt>
          <dd className="text-stone-700 tabular-nums">
            {summary.paymentsRecorded}
          </dd>
        </div>
        <div>
          <dt className="text-stone-500">Earliest unpaid</dt>
          <dd className="text-stone-700 tabular-nums text-xs sm:text-sm">
            {summary.oldestUnpaidMonth ?? "—"}
          </dd>
        </div>
      </dl>

      {(phone || moveIn) && (
        <p className="mt-3 border-t border-stone-100 pt-3 text-xs text-stone-500">
          {phone ? <span>Phone: {phone}</span> : null}
          {phone && moveIn ? <span className="mx-2 text-stone-300">·</span> : null}
          {moveIn ? <span>Joined {moveIn}</span> : null}
        </p>
      )}
    </Link>
  );
}
