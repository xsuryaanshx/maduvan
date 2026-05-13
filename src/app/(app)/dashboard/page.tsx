"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function DashboardPage() {
  const supabase = createClient();

  const { data, isLoading } = useQuery({
    queryKey: ["dashboard-stats"],
    queryFn: async () => {
      const [{ count: roomCount }, { count: activeTenants }, billsRes] =
        await Promise.all([
          supabase.from("rooms").select("*", { count: "exact", head: true }),
          supabase
            .from("tenants")
            .select("*", { count: "exact", head: true })
            .eq("status", "active"),
          supabase
            .from("bills")
            .select("total_amount, paid_amount, status")
            .in("status", ["draft", "pending", "partial"]),
        ]);

      const bills = billsRes.data ?? [];
      const outstanding = bills.reduce(
        (sum, b) => sum + (b.total_amount - b.paid_amount),
        0,
      );

      return {
        rooms: roomCount ?? 0,
        tenants: activeTenants ?? 0,
        outstanding,
        openBills: bills.length,
      };
    },
  });

  if (isLoading || !data) {
    return <p className="text-stone-500">Loading…</p>;
  }

  const cards = [
    { label: "Rooms", value: data.rooms, href: "/rooms" },
    { label: "Active tenants", value: data.tenants, href: "/tenants" },
    {
      label: "Open bills",
      value: data.openBills,
      href: "/billing",
    },
    {
      label: "Outstanding dues (Rs)",
      value: data.outstanding.toLocaleString("en-IN"),
      href: "/payments",
    },
  ];

  return (
    <div>
      <h1 className="text-2xl font-semibold text-stone-900">Dashboard</h1>
      <p className="mt-1 text-stone-600">
        Quick snapshot of occupancy and dues.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <li key={c.label}>
            <Link
              href={c.href}
              className="block rounded-xl border border-stone-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
            >
              <p className="text-sm text-stone-500">{c.label}</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-stone-900">
                {c.value}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link
          href="/billing"
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          Monthly billing
        </Link>
        <Link
          href="/tenants"
          className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50"
        >
          Add tenant
        </Link>
      </div>
    </div>
  );
}
