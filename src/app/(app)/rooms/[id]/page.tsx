"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  consumedFromReadings,
  electricityChargeFromUnits,
  monthNowYm,
  previousMonth,
} from "@/lib/meter";
import { syncDraftBillsForRoom } from "@/lib/sync-room-drafts";
import { createClient } from "@/lib/supabase/client";
import type { RentConfig, Room, RoomMeterReading } from "@/types/database";

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function initialSlabs(room: Room) {
  const next: Record<string, string> = {};
  const cfg = room.rent_config as RentConfig;
  for (let i = 1; i <= room.max_occupancy; i += 1) {
    const k = String(i);
    next[k] = String(cfg[k] ?? "");
  }
  return next;
}

function RoomEditForm({
  room,
  roomId,
}: {
  room: Room;
  roomId: string;
}) {
  const supabase = createClient();
  const qc = useQueryClient();
  const [name, setName] = useState(room.name);
  const [maxOcc, setMaxOcc] = useState(String(room.max_occupancy));
  const [slabs, setSlabs] = useState(() => initialSlabs(room));

  const save = useMutation({
    mutationFn: async () => {
      const max = Math.max(1, parseInt(maxOcc, 10) || 1);
      const rent_config: RentConfig = {};
      for (let i = 1; i <= max; i += 1) {
        const k = String(i);
        rent_config[k] = parseInt(slabs[k] ?? "0", 10) || 0;
      }
      const { error } = await supabase
        .from("rooms")
        .update({
          name: name.trim(),
          max_occupancy: max,
          rent_config,
        })
        .eq("id", roomId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["rooms"] });
      void qc.invalidateQueries({ queryKey: ["room", roomId] });
    },
  });

  const max = Math.max(1, parseInt(maxOcc, 10) || 1);

  return (
    <form
      className="mt-6 max-w-md space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <label className="block text-sm">
        <span className="text-stone-600">Name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        <span className="text-stone-600">Max occupancy</span>
        <input
          type="number"
          min={1}
          value={maxOcc}
          onChange={(e) => setMaxOcc(e.target.value)}
          className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
        />
      </label>
      <div className="space-y-2">
        <p className="text-sm font-medium text-stone-700">Rent by occupancy</p>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => {
          const k = String(n);
          return (
            <label key={k} className="flex items-center gap-3 text-sm">
              <span className="w-24 text-stone-600">{n} occupant(s)</span>
              <input
                type="number"
                min={0}
                value={slabs[k] ?? ""}
                onChange={(e) =>
                  setSlabs((s) => ({ ...s, [k]: e.target.value }))
                }
                className="flex-1 rounded-lg border border-stone-200 px-3 py-2"
              />
            </label>
          );
        })}
      </div>
      {save.isSuccess ? (
        <p className="text-sm text-emerald-700">Saved.</p>
      ) : null}
      {save.isError ? (
        <p className="text-sm text-red-600">Save failed.</p>
      ) : null}
      <button
        type="submit"
        disabled={save.isPending}
        className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        Save changes
      </button>
    </form>
  );
}

function RoomEditMeterForm({
  roomId,
  month,
  setMonth,
  prev,
  cur,
  pr,
}: {
  roomId: string;
  month: string;
  setMonth: (m: string) => void;
  prev: string;
  cur: RoomMeterReading | null;
  pr: RoomMeterReading | null;
}) {
  const supabase = createClient();
  const qc = useQueryClient();
  const [reading, setReading] = useState(
    () =>
      cur?.reading_value != null ? String(cur.reading_value) : "",
  );
  const [rate, setRate] = useState(() =>
    String(cur?.rate ?? pr?.rate ?? 10),
  );

  const curNum = useMemo(() => {
    const t = reading.trim();
    if (t === "") return cur?.reading_value ?? null;
    const n = parseFloat(t);
    return Number.isFinite(n) ? n : (cur?.reading_value ?? null);
  }, [reading, cur?.reading_value]);

  const rateNum = useMemo(() => {
    const t = rate.trim();
    if (t === "") return cur?.rate ?? pr?.rate ?? 10;
    const n = parseInt(t, 10);
    return Number.isFinite(n) && n > 0 ? n : (cur?.rate ?? pr?.rate ?? 10);
  }, [rate, cur?.rate, pr?.rate]);

  const consumedLive = consumedFromReadings(curNum, pr?.reading_value);
  const elecLive = electricityChargeFromUnits(consumedLive, rateNum);

  const save = useMutation({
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
      void qc.invalidateQueries({ queryKey: ["room-edit-meter", roomId] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["tenant-month-workspace"] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
    },
  });

  return (
    <section className="mt-10 max-w-xl rounded-xl border border-emerald-200/60 bg-emerald-50/40 p-6">
      <h2 className="text-lg font-semibold text-stone-900">Electricity meter</h2>
      <p className="mt-1 text-sm text-stone-600">
        Readings are shared by everyone in this room. Values below update as you
        type; save to store and refresh draft bills.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="text-stone-600">Month</span>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="mt-1 block rounded-lg border border-stone-200 bg-white px-3 py-2"
          />
        </label>
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, -1))}
          className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
        >
          −1
        </button>
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, 1))}
          className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
        >
          +1
        </button>
        <button
          type="button"
          onClick={() => setMonth(monthNowYm())}
          className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
        >
          Current
        </button>
      </div>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Reading 1st {prev} (saved)</dt>
          <dd className="font-mono tabular-nums">
            {pr?.reading_value ?? "—"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-stone-500">Reading 1st {month} (live)</dt>
          <dd className="font-mono font-semibold text-emerald-900 tabular-nums">
            {curNum ?? "—"}
          </dd>
        </div>
        <div className="flex justify-between border-t border-emerald-200/80 pt-2">
          <dt className="text-stone-600">Units (live)</dt>
          <dd className="font-semibold text-emerald-900 tabular-nums">
            {consumedLive}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-stone-600">Electricity (live)</dt>
          <dd className="font-semibold text-emerald-900 tabular-nums">
            ₹{elecLive.toLocaleString("en-IN")}
          </dd>
        </div>
      </dl>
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
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Save reading
        </button>
      </div>
      {save.isError ? (
        <p className="mt-2 text-sm text-red-600">Could not save.</p>
      ) : null}
    </section>
  );
}

function RoomEditMeterSection({ roomId }: { roomId: string }) {
  const supabase = createClient();
  const [month, setMonth] = useState(monthNowYm);
  const prev = useMemo(() => previousMonth(month), [month]);

  const { data, isLoading } = useQuery({
    queryKey: ["room-edit-meter", roomId, month],
    queryFn: async () => {
      const [{ data: cur }, { data: pr }] = await Promise.all([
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
      ]);
      return {
        cur: cur as RoomMeterReading | null,
        pr: pr as RoomMeterReading | null,
      };
    },
  });

  if (isLoading || !data) {
    return (
      <p className="mt-10 text-sm text-stone-500">Loading meter data…</p>
    );
  }

  return (
    <RoomEditMeterForm
      key={`${roomId}|${month}|${data.cur?.id ?? "n"}|${String(data.cur?.reading_value ?? "")}`}
      roomId={roomId}
      month={month}
      setMonth={setMonth}
      prev={prev}
      cur={data.cur}
      pr={data.pr}
    />
  );
}

export default function EditRoomPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const supabase = createClient();
  const qc = useQueryClient();
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);

  const { data: room, isLoading } = useQuery({
    queryKey: ["room", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("rooms")
        .select("*")
        .eq("id", id)
        .single();
      if (error) throw error;
      return data as Room;
    },
    enabled: !!id,
  });

  const { data: tenantCount = 0 } = useQuery({
    queryKey: ["room-tenant-count", id],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("tenants")
        .select("*", { count: "exact", head: true })
        .eq("room_id", id);
      if (error) throw error;
      return count ?? 0;
    },
    enabled: !!id,
  });

  const deleteRoom = useMutation({
    mutationFn: async () => {
      const { count, error: cErr } = await supabase
        .from("tenants")
        .select("*", { count: "exact", head: true })
        .eq("room_id", id);
      if (cErr) throw cErr;
      if ((count ?? 0) > 0) throw new Error("tenants");
      const { error } = await supabase.from("rooms").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["rooms"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
      router.push("/rooms");
    },
  });

  if (isLoading || !room) return <p className="text-stone-500">Loading…</p>;

  const formKey = `${room.id}|${room.name}|${room.max_occupancy}|${JSON.stringify(room.rent_config)}`;

  return (
    <div>
      <Link href="/rooms" className="text-sm text-emerald-700 hover:underline">
        ← Rooms
      </Link>
      <h1 className="mt-4 text-2xl font-semibold text-stone-900">Edit room</h1>
      <RoomEditForm key={formKey} room={room} roomId={id} />
      <RoomEditMeterSection roomId={id} />

      <section className="mt-14 max-w-xl rounded-xl border border-red-200/80 bg-red-50/40 p-6">
        <h2 className="text-lg font-semibold text-stone-900">Delete room</h2>
        <p className="mt-1 text-sm text-stone-600">
          Removes this room and its meter readings. You can only delete a room
          after every tenant has been removed or moved to another room.
        </p>
        {tenantCount > 0 ? (
          <p className="mt-3 text-sm font-medium text-amber-900">
            {tenantCount} tenant{tenantCount !== 1 ? "s" : ""} still assigned to
            this room — remove or reassign them first.
          </p>
        ) : null}
        {confirmDeleteRoom ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-red-900">
              This cannot be undone. Meter history for this room will be
              deleted.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => deleteRoom.mutate()}
                disabled={deleteRoom.isPending || tenantCount > 0}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleteRoom.isPending ? "Deleting…" : "Delete permanently"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteRoom(false)}
                className="rounded-lg px-4 py-2 text-sm text-stone-700 hover:bg-stone-100"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDeleteRoom(true)}
            disabled={tenantCount > 0}
            className="mt-4 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Remove room…
          </button>
        )}
        {deleteRoom.isError ? (
          <p className="mt-3 text-sm text-red-600">
            {deleteRoom.error instanceof Error &&
            deleteRoom.error.message === "tenants"
              ? "There are still tenants on this room."
              : "Could not delete room."}
          </p>
        ) : null}
      </section>
    </div>
  );
}
