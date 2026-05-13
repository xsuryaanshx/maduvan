"use client";

import { forwardRef } from "react";

export type ReceiptPreviewData = {
  receiptId: string;
  tenantName: string;
  roomName: string;
  date: string;
  breakdown: { label: string; amount: number }[];
  total: number;
  notes?: string;
};

export const ReceiptPreview = forwardRef<
  HTMLDivElement,
  { data: ReceiptPreviewData }
>(function ReceiptPreview({ data }, ref) {
  return (
    <div
      ref={ref}
      className="w-[400px] rounded-none border border-stone-300 bg-white p-8 text-stone-900 shadow-none"
      style={{ fontFamily: "system-ui, sans-serif" }}
    >
      <div className="border-b border-stone-200 pb-4">
        <h1 className="text-lg font-bold tracking-tight">Payment receipt</h1>
        <p className="mt-1 text-xs text-stone-500">Madhuvan Hostel / PG</p>
      </div>
      <dl className="mt-4 grid gap-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Receipt ID</dt>
          <dd className="font-mono text-xs">{data.receiptId}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Tenant</dt>
          <dd className="font-medium">{data.tenantName}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Room</dt>
          <dd>{data.roomName}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Date</dt>
          <dd className="tabular-nums">{data.date}</dd>
        </div>
      </dl>
      <div className="mt-6 border-t border-stone-200 pt-4">
        <p className="text-xs font-medium uppercase text-stone-500">
          Breakdown
        </p>
        <ul className="mt-2 space-y-1 text-sm">
          {data.breakdown.map((row) => (
            <li key={row.label} className="flex justify-between gap-4">
              <span>{row.label}</span>
              <span className="tabular-nums">
                ₹{row.amount.toLocaleString("en-IN")}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-between border-t border-stone-200 pt-3 text-base font-bold">
          <span>Total</span>
          <span className="tabular-nums">
            ₹{data.total.toLocaleString("en-IN")}
          </span>
        </div>
      </div>
      {data.notes ? (
        <p className="mt-6 text-xs text-stone-500">{data.notes}</p>
      ) : null}
    </div>
  );
});
