"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { TenantCard } from "@/components/tenants/TenantCard";
import { createClient } from "@/lib/supabase/client";
import {
  depositFromRent,
  rentFromConfig,
} from "@/lib/billing";
import type {
  Room,
  TenantListBillSummary,
  TenantWithRoom,
} from "@/types/database";

export default function TenantsPage() {
  const supabase = createClient();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [roomId, setRoomId] = useState("");
  const [occupancy, setOccupancy] = useState("1");
  const [moveIn, setMoveIn] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [moveInReading, setMoveInReading] = useState("");

  const { data: rooms } = useQuery({
    queryKey: ["rooms"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("rooms")
        .select("*")
        .order("name");
      if (error) throw error;
      return data as Room[];
    },
  });

  const { data: tenantListData, isLoading } = useQuery({
    queryKey: ["tenants"],
    queryFn: async () => {
      const { data: tenantRows, error: tErr } = await supabase
        .from("tenants")
        .select("*, rooms(id, name)")
        .order("created_at", { ascending: false });
      if (tErr) throw tErr;
      const tenants = tenantRows as TenantWithRoom[];
      const ids = tenants.map((t) => t.id);

      const summaries: Record<string, TenantListBillSummary> = {};
      for (const id of ids) {
        summaries[id] = {
          openBills: 0,
          totalDue: 0,
          paidBills: 0,
          totalBills: 0,
          paymentsRecorded: 0,
          oldestUnpaidMonth: null,
        };
      }

      if (ids.length > 0) {
        const [{ data: billRows, error: bErr }, { data: payRows, error: pErr }] =
          await Promise.all([
            supabase
              .from("bills")
              .select("tenant_id, total_amount, paid_amount, status, month")
              .in("tenant_id", ids),
            supabase.from("payments").select("tenant_id").in("tenant_id", ids),
          ]);
        if (bErr) throw bErr;
        if (pErr) throw pErr;

        const paymentCounts = new Map<string, number>();
        for (const row of payRows ?? []) {
          const tid = row.tenant_id as string;
          paymentCounts.set(tid, (paymentCounts.get(tid) ?? 0) + 1);
        }

        for (const id of ids) {
          const tBills = (billRows ?? []).filter(
            (b) => b.tenant_id === id,
          ) as {
            tenant_id: string;
            total_amount: number;
            paid_amount: number;
            status: string;
            month: string;
          }[];

          let totalDue = 0;
          let openBills = 0;
          let paidBills = 0;
          let oldestUnpaidMonth: string | null = null;

          for (const b of tBills) {
            const due = Math.max(0, b.total_amount - b.paid_amount);
            if (due > 0) {
              totalDue += due;
              openBills += 1;
              if (
                oldestUnpaidMonth === null ||
                b.month < oldestUnpaidMonth
              ) {
                oldestUnpaidMonth = b.month;
              }
            } else {
              paidBills += 1;
            }
          }

          summaries[id] = {
            openBills,
            totalDue,
            paidBills,
            totalBills: tBills.length,
            paymentsRecorded: paymentCounts.get(id) ?? 0,
            oldestUnpaidMonth,
          };
        }
      }

      return { tenants, summaries };
    },
  });

  const tenants = tenantListData?.tenants;
  const billSummaries = tenantListData?.summaries ?? {};

  const selectedRoom = useMemo(
    () => rooms?.find((r) => r.id === roomId),
    [rooms, roomId],
  );

  const previewRent =
    selectedRoom && occupancy
      ? rentFromConfig(
          selectedRoom.rent_config,
          Math.max(1, parseInt(occupancy, 10) || 1),
        )
      : 0;
  const previewDeposit = depositFromRent(previewRent);

  const addTenant = useMutation({
    mutationFn: async () => {
      const occ = Math.max(1, parseInt(occupancy, 10) || 1);
      const { data: roomRow, error: roomErr } = await supabase
        .from("rooms")
        .select("rent_config")
        .eq("id", roomId)
        .single();
      if (roomErr) throw roomErr;
      const rent = rentFromConfig(roomRow.rent_config as Room["rent_config"], occ);
      const deposit = depositFromRent(rent);
      const parsedReading = moveInReading.trim() !== "" ? parseFloat(moveInReading) : null;
      const { error } = await supabase.from("tenants").insert({
        name: name.trim(),
        phone: phone.trim() || null,
        room_id: roomId,
        occupancy_count: occ,
        rent,
        deposit_amount: deposit,
        move_in_date: moveIn,
        move_in_meter_reading: parsedReading !== null && !isNaN(parsedReading) ? parsedReading : null,
        status: "active",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
      setOpen(false);
      setName("");
      setPhone("");
      setRoomId("");
      setOccupancy("1");
      setMoveInReading("");
    },
  });

  if (isLoading) return <p className="text-stone-500">Loading…</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Tenants</h1>
          <p className="mt-1 text-stone-600">
            Rent and deposit follow room slabs (deposit = 50% of rent).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          Onboard tenant
        </button>
      </div>

      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(tenants ?? []).map((t) => (
          <li key={t.id}>
            <TenantCard tenant={t} summary={billSummaries[t.id]} />
          </li>
        ))}
      </ul>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-lg">
            <h2 className="text-lg font-semibold">New tenant</h2>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                addTenant.mutate();
              }}
            >
              <label className="block text-sm">
                <span className="text-stone-600">Name</span>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                <span className="text-stone-600">Phone</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                <span className="text-stone-600">Room</span>
                <select
                  required
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                >
                  <option value="">Select…</option>
                  {(rooms ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-stone-600">Occupancy count</span>
                <input
                  type="number"
                  min={1}
                  value={occupancy}
                  onChange={(e) => setOccupancy(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                <span className="text-stone-600">Move-in date</span>
                <input
                  type="date"
                  required
                  value={moveIn}
                  onChange={(e) => setMoveIn(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                <span className="text-stone-600">
                  Meter reading at move-in{" "}
                  <span className="text-stone-400">(optional)</span>
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="e.g. 1245"
                  value={moveInReading}
                  onChange={(e) => setMoveInReading(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                />
                <span className="mt-1 block text-xs text-stone-400">
                  Used as the electricity baseline for their first billing month.
                </span>
              </label>
              {selectedRoom ? (
                <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700">
                  Calculated rent ₹{previewRent.toLocaleString("en-IN")} ·
                  Deposit ₹{previewDeposit.toLocaleString("en-IN")}
                </p>
              ) : null}
              {addTenant.isError ? (
                <p className="text-sm text-red-600">Could not save tenant.</p>
              ) : null}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-4 py-2 text-sm text-stone-600 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addTenant.isPending || !roomId}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
