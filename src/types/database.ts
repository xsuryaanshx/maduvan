export type TenantStatus = "active" | "vacated";
export type BillStatus = "draft" | "pending" | "partial" | "paid";
export type PaymentType = "rent" | "deposit" | "electricity" | "adjustment";

/** rent_config maps occupancy (as string key) to monthly rent in rupees */
export type RentConfig = Record<string, number>;

export interface Room {
  id: string;
  name: string;
  max_occupancy: number;
  rent_config: RentConfig;
  created_at: string;
}

export interface Tenant {
  id: string;
  name: string;
  phone: string | null;
  room_id: string;
  occupancy_count: number;
  rent: number;
  deposit_amount: number;
  move_in_date: string;
  /** Dial reading recorded at move-in; used as the electricity baseline for the first billing month. */
  move_in_meter_reading: number | null;
  status: TenantStatus;
  created_at: string;
}

/** Cumulative meter reading on the 1st of `month` (room-level, shared by tenants). */
export interface RoomMeterReading {
  id: string;
  room_id: string;
  month: string;
  reading_value: number;
  rate: number;
  created_at: string;
}

export interface Bill {
  id: string;
  tenant_id: string;
  month: string;
  rent_amount: number;
  electricity_amount: number;
  misc_amount: number;
  misc_description: string | null;
  total_amount: number;
  paid_amount: number;
  status: BillStatus;
  created_at: string;
}

export interface Payment {
  id: string;
  tenant_id: string;
  bill_id: string | null;
  amount: number;
  type: PaymentType;
  month: string | null;
  description: string | null;
  created_at: string;
}

export interface Receipt {
  id: string;
  tenant_id: string;
  payment_id: string;
  receipt_url: string | null;
  created_at: string;
}

export interface TenantWithRoom extends Tenant {
  rooms: Pick<Room, "id" | "name"> | null;
}

/** Aggregates for tenant list cards (from bills + payments). */
export interface TenantListBillSummary {
  openBills: number;
  totalDue: number;
  paidBills: number;
  totalBills: number;
  paymentsRecorded: number;
  oldestUnpaidMonth: string | null;
}

export interface BillWithTenant extends Bill {
  tenants: Pick<Tenant, "id" | "name" | "room_id"> | null;
}
