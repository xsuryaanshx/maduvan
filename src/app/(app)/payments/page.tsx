"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { PaymentTable } from "@/components/payments/PaymentTable";
import { createClient } from "@/lib/supabase/client";
import type { Payment } from "@/types/database";

function monthNow() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function PaymentsPage() {
  const supabase = createClient();
  const [month, setMonth] = useState(monthNow);

  const { data: payments, isLoading } = useQuery({
    queryKey: ["payments-list", month],
    queryFn: async () => {
      const { data: pays, error: pErr } = await supabase
        .from("payments")
        .select("*")
        .eq("month", month)
        .order("created_at", { ascending: false });
      if (pErr) throw pErr;
      const list = (pays ?? []) as Payment[];
      const tenantIds = [...new Set(list.map((p) => p.tenant_id))];
      if (tenantIds.length === 0) return list;

      const { data: tenants, error: tErr } = await supabase
        .from("tenants")
        .select("id, name")
        .in("id", tenantIds);
      if (tErr) throw tErr;
      const names = new Map(
        (tenants ?? []).map((t) => [t.id as string, t.name as string]),
      );
      return list.map((p) =>
        Object.assign(p, { tenant_name: names.get(p.tenant_id) ?? "—" }),
      );
    },
  });

  const totals = useMemo(() => {
    const p = payments ?? [];
    return p.reduce((s, x) => s + x.amount, 0);
  }, [payments]);

  if (isLoading) return <p className="text-stone-500">Loading…</p>;

  return (
    <div>
      <h1 className="text-2xl font-semibold text-stone-900">Payments</h1>
      <p className="mt-1 text-stone-600">
        Payments recorded for the selected calendar month.
      </p>

      <div className="mt-6 flex flex-wrap items-end gap-6">
        <label className="text-sm">
          <span className="text-stone-600">Month</span>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="mt-1 block rounded-lg border border-stone-200 px-3 py-2"
          />
        </label>
        <p className="text-sm text-stone-600">
          Total:{" "}
          <span className="font-semibold tabular-nums text-stone-900">
            ₹{totals.toLocaleString("en-IN")}
          </span>
        </p>
      </div>

      <div className="mt-8">
        <PaymentTable payments={payments ?? []} />
      </div>
    </div>
  );
}
