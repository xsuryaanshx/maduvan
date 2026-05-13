"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RoomCard } from "@/components/rooms/RoomCard";
import { monthNowYm } from "@/lib/meter";
import { createClient } from "@/lib/supabase/client";
import type { RentConfig, Room } from "@/types/database";

const defaultSlabs = (): Record<string, string> => ({
  "1": "5500",
  "2": "6000",
  "3": "6500",
});

function syncSlabsForMax(
  prev: Record<string, string>,
  max: number,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (let i = 1; i <= max; i += 1) {
    const k = String(i);
    if (prev[k] !== undefined && prev[k] !== "") {
      next[k] = prev[k];
    } else {
      const fallback = next[String(i - 1)] ?? prev[String(i - 1)] ?? "";
      next[k] = fallback;
    }
  }
  return next;
}

export default function RoomsPage() {
  const supabase = createClient();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [maxOcc, setMaxOcc] = useState("3");
  const [slabs, setSlabs] = useState<Record<string, string>>(defaultSlabs);
  const [openingMonth, setOpeningMonth] = useState(monthNowYm);
  const [openingReading, setOpeningReading] = useState("");
  const [openingRate, setOpeningRate] = useState("10");

  const max = Math.max(1, parseInt(maxOcc, 10) || 1);

  const { data: rooms, isLoading } = useQuery({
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

  const createRoom = useMutation({
    mutationFn: async () => {
      const rent_config: RentConfig = {};
      for (let i = 1; i <= max; i += 1) {
        const k = String(i);
        rent_config[k] = parseInt(slabs[k] ?? "0", 10) || 0;
      }
      const { data: newRoom, error } = await supabase
        .from("rooms")
        .insert({
          name: name.trim(),
          max_occupancy: max,
          rent_config,
        })
        .select("id")
        .single();
      if (error) throw error;

      const read = parseFloat(openingReading);
      if (!Number.isFinite(read) || read < 0) {
        throw new Error("opening reading required");
      }
      const rRate = parseInt(openingRate, 10) || 10;
      const { error: mErr } = await supabase.from("room_meter_readings").insert({
        room_id: newRoom.id,
        month: openingMonth,
        reading_value: read,
        rate: rRate,
      });
      if (mErr) throw mErr;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["rooms"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      setOpen(false);
      setName("");
      setMaxOcc("3");
      setSlabs(defaultSlabs());
      setOpeningMonth(monthNowYm());
      setOpeningReading("");
      setOpeningRate("10");
    },
  });

  function openAddModal() {
    setName("");
    setMaxOcc("3");
    setSlabs(defaultSlabs());
    setOpeningMonth(monthNowYm());
    setOpeningReading("");
    setOpeningRate("10");
    setOpen(true);
  }

  if (isLoading) return <p className="text-stone-500">Loading…</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Rooms</h1>
          <p className="mt-1 text-stone-600">
            Set monthly rent for each headcount (1 person, 2 sharing, 3
            sharing, …) up to max occupancy.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          Add room
        </button>
      </div>

      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(rooms ?? []).map((r) => (
          <li key={r.id}>
            <RoomCard room={r} />
          </li>
        ))}
      </ul>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-lg">
            <h2 className="text-lg font-semibold">New room</h2>
            <p className="mt-1 text-sm text-stone-500">
              When a tenant moves in, their rent uses the slab for how many
              people are on the lease for this room (e.g. solo ₹5,500, two
              sharers ₹6,000, three ₹6,500).
            </p>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createRoom.mutate();
              }}
            >
              <label className="block text-sm">
                <span className="text-stone-600">Name</span>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                  placeholder="Room 1"
                />
              </label>
              <label className="block text-sm">
                <span className="text-stone-600">Max occupancy</span>
                               <input
                  type="number"
                  min={1}
                  max={20}
                  value={maxOcc}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      setMaxOcc("");
                      return;
                    }
                    const m = Math.min(20, Math.max(1, parseInt(raw, 10) || 1));
                    setMaxOcc(String(m));
                    setSlabs((prev) => syncSlabsForMax(prev, m));
                  }}
                  onBlur={() => {
                    if (maxOcc === "" || parseInt(maxOcc, 10) < 1) {
                      setMaxOcc("1");
                      setSlabs((prev) => syncSlabsForMax(prev, 1));
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2"
                />
                <span className="mt-1 block text-xs text-stone-500">
                  How many people can share this room at most (each level gets
                  its own rent below).
                </span>
              </label>

              <div className="space-y-2 rounded-lg border border-stone-100 bg-stone-50/80 p-3">
                <p className="text-sm font-medium text-stone-800">
                  Monthly rent by number of occupants
                </p>
                {Array.from({ length: max }, (_, i) => i + 1).map((n) => {
                  const k = String(n);
                  return (
                    <label
                      key={k}
                      className="flex items-center gap-3 text-sm max-sm:flex-col max-sm:items-stretch sm:gap-4"
                    >
                      <span className="w-full shrink-0 text-stone-600 sm:w-44">
                        {n} occupant{n !== 1 ? "s" : ""} (entire room
                        {n === 1 ? "" : " shared"})
                      </span>
                      <div className="flex flex-1 items-center gap-2">
                        <span className="text-stone-400" aria-hidden>
                          ₹
                        </span>
                        <input
                          type="number"
                          min={0}
                          required
                          value={slabs[k] ?? ""}
                          onChange={(e) =>
                            setSlabs((s) => ({ ...s, [k]: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-3 py-2"
                        />
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="space-y-3 rounded-lg border border-emerald-100 bg-emerald-50/50 p-3">
                <p className="text-sm font-medium text-stone-800">
                  Opening meter reading
                </p>
                <p className="text-xs text-stone-600">
                  Cumulative dial reading on the 1st of the month you choose
                  (usually this month or last). Required so billing can compute
                  usage later.
                </p>
                <label className="block text-sm">
                  <span className="text-stone-600">Reading month</span>
                  <input
                    type="month"
                    value={openingMonth}
                    onChange={(e) => setOpeningMonth(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-stone-600">Meter reading (dial) *</span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    required
                    value={openingReading}
                    onChange={(e) => setOpeningReading(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2"
                    placeholder="e.g. 10000"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-stone-600">Rs / unit</span>
                  <input
                    type="number"
                    min={1}
                    value={openingRate}
                    onChange={(e) => setOpeningRate(e.target.value)}
                    className="mt-1 w-24 rounded-lg border border-stone-200 bg-white px-3 py-2"
                  />
                </label>
              </div>

              {createRoom.isError ? (
                <p className="text-sm text-red-600">Could not save room.</p>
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
                  disabled={createRoom.isPending}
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
