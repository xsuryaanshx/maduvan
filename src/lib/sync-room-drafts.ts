import type { SupabaseClient } from "@supabase/supabase-js";
import {
  billTotal,
  consumedFromReadings,
  electricityChargeFromUnits,
  previousMonth,
} from "@/lib/meter";

/**
 * For a room + invoice month: compute units from meter readings
 * (reading on 1st of month minus reading on 1st of previous month),
 * then upsert draft bills for every active tenant in that room.
 */
export async function syncDraftBillsForRoom(
  supabase: SupabaseClient,
  roomId: string,
  month: string,
): Promise<void> {
  const prev = previousMonth(month);
  const { data: curRow } = await supabase
    .from("room_meter_readings")
    .select("*")
    .eq("room_id", roomId)
    .eq("month", month)
    .maybeSingle();
  const { data: prevRow } = await supabase
    .from("room_meter_readings")
    .select("*")
    .eq("room_id", roomId)
    .eq("month", prev)
    .maybeSingle();

  const rate =
    (curRow?.rate as number | undefined) ??
    (prevRow?.rate as number | undefined) ??
    10;
  const consumed = consumedFromReadings(
    curRow?.reading_value as number | undefined,
    prevRow?.reading_value as number | undefined,
  );
  const elec = electricityChargeFromUnits(consumed, rate);

  const { data: tenants, error: tErr } = await supabase
    .from("tenants")
    .select("id, rent, move_in_date, move_in_meter_reading")
    .eq("room_id", roomId)
    .eq("status", "active");
  if (tErr) throw tErr;

  for (const t of tenants ?? []) {
    const tenantId = t.id as string;
    const rent = t.rent as number;

    // If this is the tenant's first billing month and they have a move-in
    // meter reading, use it as the baseline so we only charge from the
    // dial value at the time they moved in (not the start of the month).
    const tenantMoveInMonth = (t.move_in_date as string | null)?.slice(0, 7);
    const moveInReading = t.move_in_meter_reading as number | null;
    let tenantElec = elec;
    if (tenantMoveInMonth === month && moveInReading !== null) {
      const tenantConsumed = consumedFromReadings(
        curRow?.reading_value as number | undefined,
        moveInReading,
      );
      tenantElec = electricityChargeFromUnits(tenantConsumed, rate);
    }

    const { data: bill } = await supabase
      .from("bills")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("month", month)
      .maybeSingle();

    const misc = (bill?.misc_amount as number | undefined) ?? 0;
    const miscDesc = (bill?.misc_description as string | null) ?? null;
    const total = billTotal(rent, tenantElec, misc);

    if (!bill) {
      const { error } = await supabase.from("bills").insert({
        tenant_id: tenantId,
        month,
        rent_amount: rent,
        electricity_amount: tenantElec,
        misc_amount: misc,
        misc_description: miscDesc,
        total_amount: total,
        paid_amount: 0,
        status: "draft",
      });
      if (error) throw error;
    } else if ((bill.status as string) === "draft") {
      const { error } = await supabase
        .from("bills")
        .update({
          rent_amount: rent,
          electricity_amount: tenantElec,
          total_amount: total,
        })
        .eq("id", bill.id as string);
      if (error) throw error;
    }
  }
}
