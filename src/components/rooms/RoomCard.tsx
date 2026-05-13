import Link from "next/link";
import type { Room } from "@/types/database";

export function RoomCard({ room }: { room: Room }) {
  const keys = Object.keys(room.rent_config ?? {}).sort(
    (a, b) => Number(a) - Number(b),
  );

  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-stone-900">{room.name}</h3>
          <p className="mt-1 text-sm text-stone-500">
            Max {room.max_occupancy} occupant{room.max_occupancy !== 1 ? "s" : ""}
          </p>
        </div>
        <Link
          href={`/rooms/${room.id}`}
          className="shrink-0 text-sm font-medium text-emerald-700 hover:text-emerald-800"
        >
          Edit
        </Link>
      </div>
      <dl className="mt-3 grid gap-1 text-sm">
        {keys.length === 0 ? (
          <p className="text-stone-500">No rent slabs configured.</p>
        ) : (
          keys.map((k) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-stone-500">{k} occupant(s)</dt>
              <dd className="font-medium tabular-nums">
                ₹{(room.rent_config as Record<string, number>)[k]?.toLocaleString("en-IN")}
              </dd>
            </div>
          ))
        )}
      </dl>
    </div>
  );
}
