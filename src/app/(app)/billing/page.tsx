"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { BillSummary } from "@/components/billing/BillSummary";
import { createClient } from "@/lib/supabase/client";
import {
  consumedFromReadings,
  electricityChargeFromUnits,
  previousMonth,
} from "@/lib/meter";
import { syncDraftBillsForRoom } from "@/lib/sync-room-drafts";
import type { Bill, Room, RoomMeterReading, Tenant } from "@/types/database";

function monthNow() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function BillingPage() {
  const supabase = createClient();
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthNow);
  const [local, setLocal] = useState<
    Record<string, { reading: string; rate: string }>
  >({});

  const prevMonth = useMemo(() => previousMonth(month), [month]);

  const { data, isLoading } = useQuery({
    queryKey: ["billing", month, prevMonth],
    queryFn: async () => {
      const [{ data: rooms, error: rErr }, { data: tenants, error: tErr }] =
        await Promise.all([
          supabase.from("rooms").select("*").order("name"),
          supabase.from("tenants").select("*").eq("status", "active"),
        ]);
      if (rErr) throw rErr;
      if (tErr) throw tErr;

      const { data: readings, error: readErr } = await supabase
        .from("room_meter_readings")
        .select("*")
        .in("month", [month, prevMonth]);
      if (readErr) throw readErr;

      const { data: bills, error: bErr } = await supabase
        .from("bills")
        .select("*")
        .eq("month", month);
      if (bErr) throw bErr;

      return {
        rooms: rooms as Room[],
        tenants: tenants as Tenant[],
        readings: (readings ?? []) as RoomMeterReading[],
        bills: (bills ?? []) as Bill[],
      };
    },
  });

  const curByRoom = useMemo(() => {
    const m = new Map<string, RoomMeterReading>();
    data?.readings
      .filter((r) => r.month === month)
      .forEach((r) => m.set(r.room_id, r));
    return m;
  }, [data?.readings, month]);

  const prevByRoom = useMemo(() => {
    const m = new Map<string, RoomMeterReading>();
    data?.readings
      .filter((r) => r.month === prevMonth)
      .forEach((r) => m.set(r.room_id, r));
    return m;
  }, [data?.readings, prevMonth]);

  const billsDisplay = useMemo(() => {
    if (!data) return [];
    const tMap = new Map(data.tenants.map((t) => [t.id, t]));
    const rMap = new Map(data.rooms.map((r) => [r.id, r]));
    return data.bills.map((b) => {
      const t = tMap.get(b.tenant_id);
      const rm = t ? rMap.get(t.room_id) : undefined;
      return {
        ...b,
        tenant_name: t?.name,
        room_name: rm?.name ?? "",
      };
    });
  }, [data]);

  const saveReading = useMutation({
    mutationFn: async ({
      roomId,
      reading,
      rate,
    }: {
      roomId: string;
      reading: number;
      rate: number;
    }) => {
      const { error } = await supabase.from("room_meter_readings").upsert(
        {
          room_id: roomId,
          month,
          reading_value: reading,
          rate,
        },
        { onConflict: "room_id,month" },
      );
      if (error) throw error;
      await syncDraftBillsForRoom(supabase, roomId, month);
    },
    onSuccess: (_, vars) => {
      setLocal((s) => {
        const n = { ...s };
        delete n[vars.roomId];
        return n;
      });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["tenant-month-workspace"] });
      void qc.invalidateQueries({ queryKey: ["room-edit-meter"] });
      void qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
    },
  });

  const syncAllDrafts = useMutation({
    mutationFn: async () => {
      if (!data) throw new Error("no data");
      const roomIds = [...new Set(data.tenants.map((t) => t.room_id))];
      for (const rid of roomIds) {
        await syncDraftBillsForRoom(supabase, rid, month);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["tenant-month-workspace"] });
    },
  });

  if (isLoading || !data) return <p className="text-stone-500">Loading…</p>;

  return (
    <div>
      <h1 className="text-2xl font-semibold text-stone-900">Billing</h1>
      <p className="mt-1 text-stone-600">
        Record cumulative meter readings on the <strong>1st of each month</strong>{" "}
        per room. Usage on the <strong>{month}</strong> invoice = reading (
        {month}) − reading ({prevMonth}), × rate. Draft invoices pick up rent +
        electricity automatically; tenants finalize when ready.
      </p>

      <aside className="mt-6 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
        <p className="font-medium">Monthly routine (1st of month)</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-amber-900/90">
          <li>Select the <strong>invoice month</strong> (usually the month you are billing).</li>
          <li>Enter the new <strong>dial reading</strong> for each room.</li>
          <li>Use <strong>Sync draft invoices</strong> if you edited readings elsewhere.</li>
          <li>Open each tenant to add <strong>misc</strong> (optional) and{" "}
            <strong>finalize</strong> when the amount is ready to collect.</li>
        </ol>
      </aside>

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-sm">
          <span className="text-stone-600">Invoice month</span>
          <input
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setLocal({});
            }}
            className="mt-1 rounded-lg border border-stone-200 px-3 py-2"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setMonth((m) => shiftMonth(m, -1));
              setLocal({});
            }}
            className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50"
          >
            −1 month
          </button>
          <button
            type="button"
            onClick={() => {
              setMonth((m) => shiftMonth(m, 1));
              setLocal({});
            }}
            className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50"
          >
            +1 month
          </button>
          <button
            type="button"
            onClick={() => {
              setMonth(monthNow());
              setLocal({});
            }}
            className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50"
          >
            This month
          </button>
        </div>
        <button
          type="button"
          onClick={() => syncAllDrafts.mutate()}
          disabled={syncAllDrafts.isPending}
          className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 disabled:opacity-50"
        >
          Sync draft invoices
        </button>
      </div>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Room meter readings</h2>
        <p className="mt-1 text-sm text-stone-500">
          Previous month reference: <strong>{prevMonth}</strong>. Units = current
          − previous.
        </p>
        <div className="mt-4 space-y-4">
          {data.rooms.map((room) => {
            const cur = curByRoom.get(room.id);
            const pr = prevByRoom.get(room.id);
            const savedConsumed = consumedFromReadings(
              cur?.reading_value,
              pr?.reading_value,
            );
            const savedRate = cur?.rate ?? pr?.rate ?? 10;
            const savedCharge = electricityChargeFromUnits(
              savedConsumed,
              savedRate,
            );
            const key = room.id;
            const st = local[key] ?? {
              reading: cur ? String(cur.reading_value) : "",
              rate: String(savedRate),
            };
            const trimmedR = st.reading.trim();
            const parsedR =
              trimmedR === "" ? null : parseFloat(trimmedR);
            const curForLive = Number.isFinite(parsedR as number)
              ? (parsedR as number)
              : (cur?.reading_value ?? null);
            const rateLive =
              parseInt(st.rate, 10) || savedRate;
            const liveConsumed = consumedFromReadings(
              curForLive,
              pr?.reading_value,
            );
            const liveCharge = electricityChargeFromUnits(
              liveConsumed,
              rateLive,
            );
            return (
              <div
                key={room.id}
                className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-medium text-stone-900">{room.name}</h3>
                  <p className="text-sm font-medium text-emerald-800">
                    Live: {liveConsumed} units → ₹
                    {liveCharge.toLocaleString("en-IN")}
                    <span className="ml-2 font-normal text-stone-500">
                      (saved: {savedConsumed} → ₹
                      {savedCharge.toLocaleString("en-IN")})
                    </span>
                  </p>
                </div>
                <dl className="mt-2 grid gap-1 text-xs text-stone-500 sm:grid-cols-2">
                  <div>
                    Reading 1st {prevMonth}:{" "}
                    <span className="font-mono text-stone-800">
                      {pr?.reading_value ?? "—"}
                    </span>
                  </div>
                  <div>
                    Reading 1st {month}:{" "}
                    <span className="font-mono text-stone-800">
                      {cur?.reading_value ?? "—"}
                    </span>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="text-sm">
                    <span className="text-stone-600">Reading ({month})</span>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={st.reading}
                      onChange={(e) =>
                        setLocal((s) => ({
                          ...s,
                          [key]: { ...st, reading: e.target.value },
                        }))
                      }
                      className="mt-1 w-32 rounded-lg border border-stone-200 px-2 py-1.5"
                    />
                  </label>
                  <label className="text-sm">
                    <span className="text-stone-600">Rs/unit</span>
                    <input
                      type="number"
                      min={1}
                      value={st.rate}
                      onChange={(e) =>
                        setLocal((s) => ({
                          ...s,
                          [key]: { ...st, rate: e.target.value },
                        }))
                      }
                      className="mt-1 w-20 rounded-lg border border-stone-200 px-2 py-1.5"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const r = parseFloat(st.reading);
                      const rt = parseInt(st.rate, 10) || 10;
                      if (!Number.isFinite(r) || r < 0) return;
                      saveReading.mutate({
                        roomId: room.id,
                        reading: r,
                        rate: rt,
                      });
                    }}
                    disabled={saveReading.isPending}
                    className="rounded-lg bg-stone-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Bills for {month}</h2>
        <div className="mt-4">
          <BillSummary bills={billsDisplay} />
        </div>
      </section>
    </div>
  );
}
