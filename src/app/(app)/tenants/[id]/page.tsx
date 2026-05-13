"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { useRef, useState } from "react";
import { TenantMonthWorkspace } from "@/components/tenants/TenantMonthWorkspace";
import { ReceiptPreview } from "@/components/receipts/ReceiptPreview";
import type { ReceiptPreviewData } from "@/components/receipts/ReceiptPreview";
import { createClient } from "@/lib/supabase/client";
import {
  billStatusFromPaid,
  moveOutRefund,
  rentFromConfig,
} from "@/lib/billing";
import { downloadReceiptPdf, receiptPdfBlob } from "@/lib/pdf/receipt";
import type { Bill, Payment, Room, Tenant } from "@/types/database";

export default function TenantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const supabase = createClient();
  const qc = useQueryClient();
  const receiptRef = useRef<HTMLDivElement>(null);
  const [confirmDeleteTenant, setConfirmDeleteTenant] = useState(false);

  const [payAmount, setPayAmount] = useState("");
  const [payType, setPayType] = useState<Payment["type"]>("rent");
  const [payMonth, setPayMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [payBillId, setPayBillId] = useState<string>("");
  const [payDesc, setPayDesc] = useState("");
  const [damages, setDamages] = useState("0");
  const [switchRoomId, setSwitchRoomId] = useState("");
  const [switchOcc, setSwitchOcc] = useState("");
  const [receiptData, setReceiptData] = useState<ReceiptPreviewData | null>(
    null,
  );

  const { data, isLoading } = useQuery({
    queryKey: ["tenant", id],
    queryFn: async () => {
      const { data: tenant, error: tErr } = await supabase
        .from("tenants")
        .select("*, rooms(*)")
        .eq("id", id)
        .single();
      if (tErr) throw tErr;

      const { data: bills } = await supabase
        .from("bills")
        .select("*")
        .eq("tenant_id", id)
        .order("month", { ascending: false });

      const { data: payments } = await supabase
        .from("payments")
        .select("*")
        .eq("tenant_id", id)
        .order("created_at", { ascending: false });

      const { data: rooms } = await supabase
        .from("rooms")
        .select("*")
        .order("name");

      return {
        tenant: tenant as Tenant & { rooms: Room | null },
        bills: (bills ?? []) as Bill[],
        payments: (payments ?? []) as Payment[],
        rooms: (rooms ?? []) as Room[],
      };
    },
    enabled: !!id,
  });

  const recordPayment = useMutation({
    mutationFn: async () => {
      const amount = parseInt(payAmount, 10);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("amount");

      const insert: Record<string, unknown> = {
        tenant_id: id,
        amount,
        type: payType,
        month: payMonth || null,
        description: payDesc.trim() || null,
      };
      if (payBillId) insert.bill_id = payBillId;

      const { data: paymentRow, error: pErr } = await supabase
        .from("payments")
        .insert(insert)
        .select()
        .single();
      if (pErr) throw pErr;

      if (payBillId) {
        const { data: freshBill, error: billErr } = await supabase
          .from("bills")
          .select("paid_amount, total_amount")
          .eq("id", payBillId)
          .single();
        if (!billErr && freshBill) {
          const paid = freshBill.paid_amount + amount;
          const status = billStatusFromPaid(paid, freshBill.total_amount);
          await supabase
            .from("bills")
            .update({ paid_amount: paid, status })
            .eq("id", payBillId);
        }
      }

      return paymentRow as Payment;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tenant", id] });
      void qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
      void qc.invalidateQueries({ queryKey: ["payments-list"] });
      setPayAmount("");
      setPayDesc("");
      setPayBillId("");
    },
  });

  const applyRoomSwitch = useMutation({
    mutationFn: async () => {
      if (!data?.tenant) throw new Error("tenant");
      const roomId = switchRoomId || data.tenant.room_id;
      const occ =
        switchOcc !== ""
          ? Math.max(1, parseInt(switchOcc, 10) || 1)
          : data.tenant.occupancy_count;
      const { data: roomRow, error } = await supabase
        .from("rooms")
        .select("rent_config")
        .eq("id", roomId)
        .single();
      if (error) throw error;
      const rent = rentFromConfig(roomRow.rent_config as Room["rent_config"], occ);
      const deposit = Math.round(0.5 * rent);
      await supabase
        .from("tenants")
        .update({
          room_id: roomId,
          occupancy_count: occ,
          rent,
          deposit_amount: deposit,
        })
        .eq("id", id);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tenant", id] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      setSwitchRoomId("");
      setSwitchOcc("");
    },
  });

  const vacateTenant = useMutation({
    mutationFn: async () => {
      await supabase.from("tenants").update({ status: "vacated" }).eq("id", id);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tenant", id] });
      void qc.invalidateQueries({ queryKey: ["tenants"] });
    },
  });

  const deleteTenant = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("tenants").delete().eq("id", id);
      if (error) throw error;
      const { data: files, error: listErr } = await supabase.storage
        .from("receipts")
        .list(id);
      if (!listErr && files?.length) {
        const paths = files.map((f) => `${id}/${f.name}`);
        await supabase.storage.from("receipts").remove(paths);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tenants"] });
      void qc.invalidateQueries({ queryKey: ["tenant"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["payments-list"] });
      void qc.invalidateQueries({ queryKey: ["tenant-month-workspace"] });
      void qc.invalidateQueries({ queryKey: ["room-tenant-count"] });
      void qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
      router.push("/tenants");
    },
  });

  function previewForPayment(
    tenant: Tenant & { rooms: Room | null },
    payment: Payment,
  ): ReceiptPreviewData | null {
    if (!tenant.rooms) return null;
    return {
      receiptId: payment.id.slice(0, 8).toUpperCase(),
      tenantName: tenant.name,
      roomName: tenant.rooms.name,
      date: new Date(payment.created_at).toLocaleDateString("en-IN"),
      breakdown: [
        {
          label:
            payment.type === "rent"
              ? `Rent (${payment.month ?? "—"})`
              : payment.type,
          amount: payment.amount,
        },
      ],
      total: payment.amount,
      notes: payment.description ?? undefined,
    };
  }

  async function handleReceiptDownload(payment: Payment) {
    if (!data?.tenant) return;
    const preview = previewForPayment(data.tenant, payment);
    if (!preview) return;
    flushSync(() => setReceiptData(preview));
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    const el = receiptRef.current;
    if (!el) return;
    await downloadReceiptPdf(
      el,
      `receipt-${payment.id.slice(0, 8)}.pdf`,
    );
  }

  async function handleReceiptUpload(payment: Payment) {
    if (!data?.tenant) return;
    const preview = previewForPayment(data.tenant, payment);
    if (!preview) return;
    flushSync(() => setReceiptData(preview));
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    const el = receiptRef.current;
    if (!el) return;
    const blob = await receiptPdfBlob(el);
    const path = `${id}/${payment.id}.pdf`;
    const { error: upErr } = await supabase.storage
      .from("receipts")
      .upload(path, blob, { contentType: "application/pdf", upsert: true });
    if (upErr) throw upErr;
    const {
      data: { publicUrl },
    } = supabase.storage.from("receipts").getPublicUrl(path);
    await supabase.from("receipts").insert({
      tenant_id: id,
      payment_id: payment.id,
      receipt_url: publicUrl,
    });
    void qc.invalidateQueries({ queryKey: ["tenant", id] });
  }

  if (isLoading || !data) return <p className="text-stone-500">Loading…</p>;

  const { tenant, bills, payments, rooms } = data;
  const room = tenant.rooms;
  const pendingBills = bills.filter(
    (b) =>
      (b.status === "pending" ||
        b.status === "partial" ||
        b.status === "draft") &&
      b.total_amount > b.paid_amount,
  );
  const pendingTotal = pendingBills.reduce(
    (s, b) => s + (b.total_amount - b.paid_amount),
    0,
  );
  const refund = moveOutRefund({
    depositAmount: tenant.deposit_amount,
    pendingBillsTotal: pendingTotal,
    damages: parseInt(damages, 10) || 0,
  });

  return (
    <div>
      <Link href="/tenants" className="text-sm text-emerald-700 hover:underline">
        ← Tenants
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">{tenant.name}</h1>
          <p className="mt-1 text-stone-600">
            {room?.name ?? "No room"} · {tenant.status}
          </p>
        </div>
        {tenant.status === "active" ? (
          <button
            type="button"
            onClick={() => vacateTenant.mutate()}
            disabled={vacateTenant.isPending}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            Mark vacated
          </button>
        ) : null}
      </div>

      <dl className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <dt className="text-sm text-stone-500">Rent</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">
            ₹{tenant.rent.toLocaleString("en-IN")}
          </dd>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <dt className="text-sm text-stone-500">Deposit</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">
            ₹{tenant.deposit_amount.toLocaleString("en-IN")}
          </dd>
        </div>
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <dt className="text-sm text-stone-500">Pending dues</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">
            ₹{pendingTotal.toLocaleString("en-IN")}
          </dd>
        </div>
      </dl>

      {room && tenant.status === "active" ? (
        <div className="mt-8">
          <TenantMonthWorkspace
            tenantId={tenant.id}
            tenant={tenant}
            roomId={room.id}
            roomName={room.name}
          />
        </div>
      ) : null}

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Switch room / occupancy</h2>
        <p className="mt-1 text-sm text-stone-600">
          Recalculates rent and deposit from the room slab.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="text-stone-600">Room</span>
            <select
              value={switchRoomId || tenant.room_id}
              onChange={(e) => setSwitchRoomId(e.target.value)}
              className="mt-1 block rounded-lg border border-stone-200 px-3 py-2"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-stone-600">Occupancy</span>
            <input
              type="number"
              min={1}
              placeholder={String(tenant.occupancy_count)}
              value={switchOcc}
              onChange={(e) => setSwitchOcc(e.target.value)}
              className="mt-1 w-24 rounded-lg border border-stone-200 px-3 py-2"
            />
          </label>
          <button
            type="button"
            onClick={() => applyRoomSwitch.mutate()}
            disabled={applyRoomSwitch.isPending}
            className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Apply
          </button>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Record payment</h2>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            recordPayment.mutate();
          }}
        >
          <label className="text-sm">
            <span className="text-stone-600">Amount ₹</span>
            <input
              type="number"
              min={1}
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="mt-1 w-28 rounded-lg border border-stone-200 px-3 py-2"
            />
          </label>
          <label className="text-sm">
            <span className="text-stone-600">Type</span>
            <select
              value={payType}
              onChange={(e) =>
                setPayType(e.target.value as Payment["type"])
              }
              className="mt-1 rounded-lg border border-stone-200 px-3 py-2"
            >
              <option value="rent">Rent</option>
              <option value="deposit">Deposit</option>
              <option value="electricity">Electricity</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="text-stone-600">Month</span>
            <input
              type="month"
              value={payMonth}
              onChange={(e) => setPayMonth(e.target.value)}
              className="mt-1 rounded-lg border border-stone-200 px-3 py-2"
            />
          </label>
          <label className="text-sm">
            <span className="text-stone-600">Apply to bill</span>
            <select
              value={payBillId}
              onChange={(e) => setPayBillId(e.target.value)}
              className="mt-1 max-w-[200px] rounded-lg border border-stone-200 px-3 py-2"
            >
              <option value="">None</option>
              {pendingBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.month} · bal ₹
                  {(b.total_amount - b.paid_amount).toLocaleString("en-IN")}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-stone-600">Note</span>
            <input
              value={payDesc}
              onChange={(e) => setPayDesc(e.target.value)}
              className="mt-1 w-48 rounded-lg border border-stone-200 px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={recordPayment.isPending}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Save payment
          </button>
        </form>
        {recordPayment.isError ? (
          <p className="mt-2 text-sm text-red-600">Could not record payment.</p>
        ) : null}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Move-out settlement</h2>
        <p className="mt-2 text-sm text-stone-600">
          Refund = deposit − pending dues − damages (adjust damages manually).
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="text-stone-600">Damages ₹</span>
            <input
              type="number"
              min={0}
              value={damages}
              onChange={(e) => setDamages(e.target.value)}
              className="mt-1 w-28 rounded-lg border border-stone-200 px-3 py-2"
            />
          </label>
          <p className="text-sm font-semibold tabular-nums">
            Estimated refund: ₹{refund.toLocaleString("en-IN")}
          </p>
        </div>
      </section>

      <section className="mt-10 rounded-xl border border-red-200/80 bg-red-50/40 p-6">
        <h2 className="text-lg font-semibold text-stone-900">Remove tenant</h2>
        <p className="mt-1 text-sm text-stone-600">
          Permanently deletes this person&apos;s record, all bills, payments,
          and receipt links. PDF files in storage under this tenant are removed
          when possible.
        </p>
        {confirmDeleteTenant ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm font-medium text-red-900">
              This cannot be undone. Export anything you need before continuing.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => deleteTenant.mutate()}
                disabled={deleteTenant.isPending}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleteTenant.isPending ? "Deleting…" : "Delete permanently"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteTenant(false)}
                className="rounded-lg px-4 py-2 text-sm text-stone-700 hover:bg-stone-100"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDeleteTenant(true)}
            className="mt-4 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50"
          >
            Remove tenant…
          </button>
        )}
        {deleteTenant.isError ? (
          <p className="mt-3 text-sm text-red-600">Could not remove tenant.</p>
        ) : null}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Bills</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {bills.length === 0 ? (
            <li className="text-stone-500">No bills yet.</li>
          ) : (
            bills.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2"
              >
                <span>
                  {b.month} · rent ₹{b.rent_amount} + elec ₹{b.electricity_amount}
                  {(b.misc_amount ?? 0) > 0
                    ? ` + misc ₹${b.misc_amount}`
                    : ""}{" "}
                  · total ₹{b.total_amount}
                </span>
                <span className="capitalize text-stone-600">{b.status}</span>
              </li>
            ))
          )}
        </ul>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Payments</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {payments.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2"
            >
              <span>
                {new Date(p.created_at).toLocaleDateString("en-IN")} · {p.type}{" "}
                · ₹{p.amount.toLocaleString("en-IN")}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleReceiptDownload(p)}
                  className="text-emerald-700 hover:underline"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => void handleReceiptUpload(p)}
                  className="text-stone-600 hover:underline"
                >
                  Upload
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div
        className="pointer-events-none fixed left-[-9999px] top-0 opacity-0"
        aria-hidden
      >
        {receiptData ? (
          <ReceiptPreview ref={receiptRef} data={receiptData} />
        ) : null}
      </div>
    </div>
  );
}
