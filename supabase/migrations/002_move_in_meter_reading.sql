-- Add opening meter reading captured at tenant move-in.
-- Nullable: existing tenants won't have it; new ones can optionally record it.
-- Used as the electricity baseline for the tenant's first billing month,
-- so mid-month joiners are charged only from their move-in dial reading.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS move_in_meter_reading double precision
    CHECK (move_in_meter_reading IS NULL OR move_in_meter_reading >= 0);
