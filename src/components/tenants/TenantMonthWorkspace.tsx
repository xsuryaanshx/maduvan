"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { billStatusFromPaid } from "@/lib/billing";
import { createClient } from "@/lib/supabase/client";
import {
  billTotal,
  consumedFromReadings,
  electricityChargeFromUnits,
  monthNowYm,
  previousMonth,
} from "@/lib/meter";
import { syncDraftBillsForRoom } from "@/lib/sync-room-drafts";
import type { Bill, RoomMeterReading, Tenant } from "@/types/database";

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

type WorkspaceData = {
  current: RoomMeterReading | null;
  previous: RoomMeterReading | null;
  bill: Bill | null;
};

function MonthWorkspaceInner({
  tenantId,
  tenant,
  roomId,
  roomName,
  month,
  setMonth,
  prev,
  data,
}: {
  tenantId: string;
  tenant: Tenant;
  roomId: string;
  roomName: string;
  month: string;
  setMonth: (m: string) => void;
  prev: string;
  data: WorkspaceData;
}) {
  const supabase = createClient();
  const qc = useQueryClient();

  const [reading, setReading] = useState(
    () =>
      data.current?.reading_value != null
        ? String(data.current.reading_value)
        : "",
  );
  const [rate, setRate] = useState(() =>
    String(data.current?.rate ?? data.previous?.rate ?? 10),
  );
  const [miscAmt, setMiscAmt] = useState(() =>
    String(data.bill?.misc_amount ?? 0),
  );
  const [miscNote, setMiscNote] = useState(
    () => data.bill?.misc_description ?? "",
  );

  const readingTrimmed = reading.trim();
  const curNum =
    readingTrimmed === ""
      ? (data.current?.reading_value ?? null)
      : (() => {
          const n = parseFloat(readingTrimmed);
          return Number.isFinite(n)
            ? n
            : (data.current?.reading_value ?? null);
        })();

  const rateTrimmed = rate.trim();
  const rateNum =
    rateTrimmed === ""
      ? (data.current?.rate ?? data.previous?.rate ?? 10)
      : (() => {
          const n = parseInt(rateTrimmed, 10);
          return Number.isFinite(n) && n > 0
            ? n
            : (data.current?.rate ?? data.previous?.rate ?? 10);
        })();

  const prevVal = data.previous?.reading_value ?? null;
  const consumedLive = consumedFromReadings(curNum, prevVal);
  const elecLive = electricityChargeFromUnits(consumedLive, rateNum);

  const bill = data.bill;
  const rent = bill?.rent_amount ?? tenant.rent;
  const status = bill?.status ?? "draft";
  const miscNumDraft = Math.max(0, parseInt(miscAmt, 10) || 0);
  const miscOnBill = bill?.misc_amount ?? 0;

  const elecOnInvoice =
    status === "draft"
      ? elecLive
      : (bill?.electricity_amount ?? elecLive);
  const miscOnInvoice = status === "draft" ? miscNumDraft : miscOnBill;
  const totalOnInvoice = billTotal(rent, elecOnInvoice, miscOnInvoice);

  const saveReading = useMutation({
    mutationFn: async () => {
      const v = parseFloat(reading);
      if (!Number.isFinite(v) || v < 0) throw new Error("reading");
      const r = parseInt(rate, 10) || 10;
      const { error } = await supabase.from("room_meter_readings").upsert(
        {
          room_id: roomId,
          month,
          reading_value: v,
          rate: r,
        },
        { onConflict: "room_id,month" },
      );
      if (error) throw error;
      await syncDraftBillsForRoom(supabase, roomId, month);
    },
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ["tenant-month-workspace", tenantId, roomId, month],
      });
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["room-edit-meter"] });
    },
  });

  const saveMisc = useMutation({
    mutationFn: async () => {
      const misc = Math.max(0, parseInt(miscAmt, 10) || 0);
      if (!bill || (bill.status as string) !== "draft") throw new Error("not draft");
      const elec = elecLive;
      const total = billTotal(rent, elec, misc);
      const { error } = await supabase
        .from("bills")
        .update({
          misc_amount: misc,
          misc_description: miscNote.trim() || null,
          total_amount: total,
          electricity_amount: elec,
        })
        .eq("id", bill.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ["tenant-month-workspace", tenantId, roomId, month],
      });
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
    },
  });

  const finalizeBill = useMutation({
    mutationFn: async () => {
      const { data: row } = await supabase
        .from("bills")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("month", month)
        .maybeSingle();
      if (!row || (row.status as string) !== "draft") return;
      const paid = (row.paid_amount as number) ?? 0;
      const elec = electricityChargeFromUnits(
        consumedFromReadings(curNum, data.previous?.reading_value),
        rateNum,
      );
      const misc = Math.max(0, parseInt(miscAmt, 10) || 0);
      const total = billTotal(rent, elec, misc);
      const statusNext = billStatusFromPaid(paid, total);
      const { error } = await supabase
        .from("bills")
        .update({
          electricity_amount: elec,
          total_amount: total,
          misc_amount: misc,
          misc_description: miscNote.trim() || null,
          status: statusNext,
        })
        .eq("id", row.id as string);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ["tenant-month-workspace", tenantId, roomId, month],
      });
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
    },
  });

  return (
    <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">
            Month workspace
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Numbers below update <strong>as you type</strong>. Usage = reading (
            {month}) − ({prev}), × rate. Save reading to store and
            sync the draft bill.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="text-stone-600">Month</span>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="mt-1 block rounded-lg border border-stone-200 px-3 py-2"
            />
          </label>
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, -1))}
            className="rounded-lg border border-stone-200 px-3 py-2 text-sm"
          >
            −1
          </button>
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="rounded-lg border border-stone-200 px-3 py-2 text-sm"
          >
            +1
          </button>
          <button
            type="button"
            onClick={() => setMonth(monthNowYm())}
            className="rounded-lg border border-stone-200 px-3 py-2 text-sm"
          >
            Current
          </button>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-emerald-200/60 bg-emerald-50/40 p-4">
          <h3 className="text-sm font-semibold text-stone-900">
            Room meter ({roomName})
          </h3>
          <p className="mt-1 text-xs text-stone-600">
            Live preview uses your inputs; saved values apply after{" "}
            <strong>Save reading</strong>.
          </p>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-stone-500">Reading 1st {prev} (saved)</dt>
              <dd className="font-mono tabular-nums text-stone-800">
                {prevVal != null ? prevVal : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-stone-500">Reading 1st {month} (live)</dt>
              <dd className="font-mono tabular-nums font-semibold text-emerald-900">
                {curNum != null ? curNum : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-t border-emerald-200/80 pt-2">
              <dt className="text-stone-600">Units (live)</dt>
              <dd className="font-semibold tabular-nums text-emerald-900">
                {consumedLive}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-stone-600">Electricity (live)</dt>
              <dd className="font-semibold tabular-nums text-emerald-900">
                ₹{elecLive.toLocaleString("en-IN")}
              </dd>
            </div>
          </dl>
          {prevVal == null ? (
            <p className="mt-2 text-xs text-amber-800">
              Save a reading for {prev} (or add the room&apos;s opening reading)
              so usage can be calculated.
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="text-sm">
              <span className="text-stone-600">Dial reading</span>
              <input
                type="number"
                min={0}
                step={0.01}
                value={reading}
                onChange={(e) => setReading(e.target.value)}
                className="mt-1 block w-36 rounded-lg border border-stone-200 bg-white px-3 py-2"
                placeholder="e.g. 10420"
              />
            </label>
            <label className="text-sm">
              <span className="text-stone-600">Rs / unit</span>
              <input
                type="number"
                min={1}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="mt-1 w-20 rounded-lg border border-stone-200 bg-white px-3 py-2"
              />
            </label>
            <button
              type="button"
              onClick={() => saveReading.mutate()}
              disabled={saveReading.isPending}
              className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Save reading
            </button>
          </div>
          {saveReading.isError ? (
            <p className="mt-2 text-xs text-red-600">Check reading value.</p>
          ) : null}
        </div>

        <div className="rounded-lg border border-violet-200/60 bg-violet-50/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-stone-900">
              Invoice ({month})
            </h3>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                status === "draft"
                  ? "bg-violet-200 text-violet-900"
                  : status === "paid"
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-amber-100 text-amber-900"
              }`}
            >
              {status}
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-600">
            {status === "draft"
              ? "Draft totals follow the live meter and misc fields."
              : "Finalized — amounts from saved bill."}
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            <li className="flex justify-between gap-2">
              <span className="text-stone-600">Rent</span>
              <span className="tabular-nums">
                ₹{rent.toLocaleString("en-IN")}
              </span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-stone-600">Electricity</span>
              <span
                className={`tabular-nums ${status === "draft" ? "font-semibold text-violet-900" : ""}`}
              >
                ₹{elecOnInvoice.toLocaleString("en-IN")}
              </span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-stone-600">Miscellaneous</span>
              <span
                className={`tabular-nums ${status === "draft" ? "font-semibold text-violet-900" : ""}`}
              >
                ₹{miscOnInvoice.toLocaleString("en-IN")}
              </span>
            </li>
          </ul>
          {miscOnInvoice > 0 &&
          (status !== "draft" ? bill?.misc_description : miscNote) ? (
            <p className="mt-1 text-xs text-stone-500">
              {status === "draft" ? miscNote : bill?.misc_description}
            </p>
          ) : null}
          <div className="mt-3 flex justify-between border-t border-violet-200/80 pt-2 text-base font-semibold">
            <span>Total {status === "draft" ? "(live)" : ""}</span>
            <span className="tabular-nums text-violet-950">
              ₹{totalOnInvoice.toLocaleString("en-IN")}
            </span>
          </div>

          {status === "draft" && bill ? (
            <>
              <div className="mt-4 space-y-3 border-t border-violet-200/80 pt-4">
                <label className="block text-sm">
                  <span className="text-stone-600">Misc amount ₹</span>
                  <input
                    type="number"
                    min={0}
                    value={miscAmt}
                    onChange={(e) => setMiscAmt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-stone-600">Misc note</span>
                  <input
                    value={miscNote}
                    onChange={(e) => setMiscNote(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2"
                    placeholder="e.g. Maintenance, linen"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => saveMisc.mutate()}
                  disabled={saveMisc.isPending}
                  className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50"
                >
                  Save misc to draft
                </button>
                {saveMisc.isError ? (
                  <p className="text-xs text-red-600">Could not save misc.</p>
                ) : null}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => finalizeBill.mutate()}
                  disabled={finalizeBill.isPending}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Finalize for collection
                </button>
              </div>
              <p className="mt-2 text-xs text-stone-500">
                Finalize snapshots live electricity + misc into the bill and
                sets status to pending (or paid if already covered).
              </p>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function TenantMonthWorkspace({
  tenantId,
  tenant,
  roomId,
  roomName,
}: {
  tenantId: string;
  tenant: Tenant;
  roomId: string;
  roomName: string;
}) {
  const supabase = createClient();
  const [month, setMonth] = useState(monthNowYm);
  const prev = useMemo(() => previousMonth(month), [month]);

  const { data, isLoading } = useQuery({
    queryKey: ["tenant-month-workspace", tenantId, roomId, month],
    queryFn: async () => {
      const [{ data: cur }, { data: pr }, { data: billRow }] = await Promise.all(
        [
          supabase
            .from("room_meter_readings")
            .select("*")
            .eq("room_id", roomId)
            .eq("month", month)
            .maybeSingle(),
          supabase
            .from("room_meter_readings")
            .select("*")
            .eq("room_id", roomId)
            .eq("month", prev)
            .maybeSingle(),
          supabase
            .from("bills")
            .select("*")
            .eq("tenant_id", tenantId)
            .eq("month", month)
            .maybeSingle(),
        ],
      );

      await syncDraftBillsForRoom(supabase, roomId, month);

      const { data: billAfter } = await supabase
        .from("bills")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("month", month)
        .maybeSingle();

      return {
        current: cur as RoomMeterReading | null,
        previous: pr as RoomMeterReading | null,
        bill: (billAfter ?? billRow) as Bill | null,
      };
    },
  });

  if (isLoading || !data) {
    return (
      <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-stone-500">Loading month workspace…</p>
      </section>
    );
  }

  const innerKey = `${tenantId}|${roomId}|${month}|${data.current?.id ?? "m"}|${String(data.current?.reading_value ?? "")}|${data.bill?.id ?? "b"}|${data.bill?.misc_amount ?? 0}|${data.bill?.misc_description ?? ""}`;

  return (
    <MonthWorkspaceInner
      key={innerKey}
      tenantId={tenantId}
      tenant={tenant}
      roomId={roomId}
      roomName={roomName}
      month={month}
      setMonth={setMonth}
      prev={prev}
      data={data}
    />
  );
}
