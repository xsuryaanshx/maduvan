"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

function monthNow() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function ReportsPage() {
  const supabase = createClient();
  const [month, setMonth] = useState(monthNow);

  const { data, isLoading } = useQuery({
    queryKey: ["reports", month],
    queryFn: async () => {
      const [{ data: bills }, { data: payments }] = await Promise.all([
        supabase.from("bills").select("*").eq("month", month),
        supabase.from("payments").select("*").eq("month", month),
      ]);

      const b = bills ?? [];
      const collected = b.reduce((s, x) => s + (x.paid_amount as number), 0);
      const billed = b.reduce((s, x) => s + (x.total_amount as number), 0);
      const outstanding = b.reduce(
        (s, x) =>
          s +
          ((x.total_amount as number) - (x.paid_amount as number)),
        0,
      );

      const p = payments ?? [];
      const byType = p.reduce(
        (acc: Record<string, number>, row: { type: string; amount: number }) => {
          acc[row.type] = (acc[row.type] ?? 0) + row.amount;
          return acc;
        },
        {},
      );

      return {
        billCount: b.length,
        billed,
        collected,
        outstanding,
        paymentCount: p.length,
        byType,
      };
    },
  });

  const typeRows = useMemo(() => {
    const o = data?.byType ?? {};
    return Object.entries(o).sort(([a], [b]) => a.localeCompare(b)) as [
      string,
      number,
    ][];
  }, [data?.byType]);

  if (isLoading || !data) return <p className="text-stone-500">Loading…</p>;

  return (
    <div>
      <h1 className="text-2xl font-semibold text-stone-900">Reports</h1>
      <p className="mt-1 text-stone-600">
        Month-level billing and collection snapshot.
      </p>

      <label className="mt-6 inline-flex flex-col text-sm">
        <span className="text-stone-600">Month</span>
        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="mt-1 rounded-lg border border-stone-200 px-3 py-2"
        />
      </label>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-sm text-stone-500">Bills issued</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.billCount}</p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-sm text-stone-500">Total billed</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            ₹{data.billed.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-sm text-stone-500">Collected on bills</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            ₹{data.collected.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-sm text-stone-500">Outstanding on bills</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            ₹{data.outstanding.toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Payments by type</h2>
        <p className="mt-1 text-sm text-stone-500">
          {data.paymentCount} payment line(s) this month.
        </p>
        <ul className="mt-4 divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
          {typeRows.length === 0 ? (
            <li className="px-4 py-6 text-sm text-stone-500">No payments.</li>
          ) : (
            typeRows.map(([type, amt]) => (
              <li
                key={type}
                className="flex justify-between px-4 py-3 text-sm capitalize"
              >
                <span>{type}</span>
                <span className="font-medium tabular-nums">
                  ₹{amt.toLocaleString("en-IN")}
                </span>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}
