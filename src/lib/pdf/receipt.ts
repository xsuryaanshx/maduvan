"use client";

import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

export async function downloadReceiptPdf(
  element: HTMLElement,
  filename: string,
): Promise<void> {
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    logging: false,
    backgroundColor: "#ffffff",
  });
  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const imgW = pageW - 20;
  const imgH = (canvas.height * imgW) / canvas.width;
  const y = imgH > pageH - 20 ? 10 : (pageH - imgH) / 2;
  pdf.addImage(imgData, "PNG", 10, y, imgW, Math.min(imgH, pageH - 20));
  pdf.save(filename);
}

export async function receiptPdfBlob(
  element: HTMLElement,
): Promise<Blob> {
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    logging: false,
    backgroundColor: "#ffffff",
  });
  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const imgW = pageW - 20;
  const imgH = (canvas.height * imgW) / canvas.width;
  const y = imgH > pageH - 20 ? 10 : (pageH - imgH) / 2;
  pdf.addImage(imgData, "PNG", 10, y, imgW, Math.min(imgH, pageH - 20));
  return pdf.output("blob");
}
