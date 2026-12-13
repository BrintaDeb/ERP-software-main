/**
 * Pure Advanced Front Desk Operations Engine (#7):
 * - Dynamic Early Check-In & Late Check-Out Slab Fees (with GST)
 * - Exact Itemized Folio Split (Company Bill A vs Guest Personal Bill B)
 * - Wedding / Corporate Group Master Folio Consolidation
 * - Self-Contained Downloadable GST Invoice HTML Generator
 */

import type { FolioCharge, PropertyConfig, Room } from '../types/hotel';
import { calculateRoomFolioSummary, formatINR } from './hotelLogic';

export type EarlyLateFeeMode = 'early_checkin' | 'late_checkout';

export interface EarlyLateFeeQuote {
  mode: EarlyLateFeeMode;
  hoursDeviation: number;
  slabLabel: string;
  chargePct: number;
  baseAmountInr: number;
  gstRatePct: number;
  gstAmountInr: number;
  totalAmountInr: number;
  description: string;
}

export interface SplitFolioResult {
  billA: { label: string; charges: FolioCharge[]; subtotalInr: number; gstInr: number; grandTotalInr: number; advanceAppliedInr: number; payableInr: number };
  billB: { label: string; charges: FolioCharge[]; subtotalInr: number; gstInr: number; grandTotalInr: number; advanceAppliedInr: number; payableInr: number };
  totalBalancedInr: number;
}

export interface GroupMasterSummary {
  groupTag: string;
  roomNumbers: string[];
  guestCount: number;
  totalNights: number;
  roomSubtotalInr: number;
  fnbSubtotalInr: number;
  totalGstInr: number;
  grandTotalInr: number;
  totalAdvancePaidInr: number;
  netBalanceDueInr: number;
}

export function calculateEarlyLateStayFee(params: {
  baseTariffInr: number;
  roomGstRatePct: number;
  mode: EarlyLateFeeMode;
  hoursDeviation: number;
}): EarlyLateFeeQuote {
  const hours = Math.max(0, Math.min(24, Number(params.hoursDeviation) || 0));
  const tariff = Math.max(500, Math.round(params.baseTariffInr));
  let chargePct = 0;
  let slabLabel = 'Complimentary Grace (<= 1 hr)';

  if (hours > 5) {
    chargePct = 100;
    slabLabel = 'Full Day Tariff (> 5 hrs)';
  } else if (hours > 2) {
    chargePct = 50;
    slabLabel = 'Half-Day Slab (2-5 hrs)';
  } else if (hours > 1) {
    chargePct = 25;
    slabLabel = 'Short Extension Slab (1-2 hrs)';
  }

  const baseAmountInr = Math.round((tariff * chargePct) / 100);
  const gstAmountInr = Math.round((baseAmountInr * params.roomGstRatePct) / 100);
  const totalAmountInr = baseAmountInr + gstAmountInr;
  const labelPrefix =
    params.mode === 'early_checkin' ? 'Early Check-In Fee' : 'Late Check-Out Fee';

  return {
    mode: params.mode,
    hoursDeviation: hours,
    slabLabel,
    chargePct,
    baseAmountInr,
    gstRatePct: params.roomGstRatePct,
    gstAmountInr,
    totalAmountInr,
    description: `${labelPrefix} (${hours}h · ${chargePct}% of night tariff)`,
  };
}

/**
 * Splits a room's folio charges cleanly between Company / Primary Bill A and Guest Personal Bill B,
 * conserving total GST and Grand Total down to the exact INR.
 */
export function splitFolioCharges(
  charges: FolioCharge[],
  billAChargeIds: string[],
  advancePaidInr: number,
  billALabel = 'Company / Room Master Bill (A)',
  billBLabel = 'Guest Incidentals Bill (B)'
): SplitFolioResult {
  const idSet = new Set(billAChargeIds);
  const aCharges: FolioCharge[] = [];
  const bCharges: FolioCharge[] = [];
  for (const ch of charges) {
    if (idSet.has(ch.id)) aCharges.push(ch);
    else bCharges.push(ch);
  }

  const sumBucket = (list: FolioCharge[]) => {
    const subtotalInr = list.reduce((s, c) => s + c.amount, 0);
    const gstInr = list.reduce((s, c) => s + c.gstAmount, 0);
    const grandTotalInr = list.reduce((s, c) => s + c.total, 0);
    return { subtotalInr, gstInr, grandTotalInr };
  };

  const sumA = sumBucket(aCharges);
  const sumB = sumBucket(bCharges);
  const adv = Math.max(0, Math.round(advancePaidInr));
  const advanceA = Math.min(adv, Math.max(0, sumA.grandTotalInr));
  const advanceB = Math.max(0, Math.min(adv - advanceA, sumB.grandTotalInr));

  return {
    billA: {
      label: billALabel,
      charges: aCharges,
      ...sumA,
      advanceAppliedInr: advanceA,
      payableInr: Math.max(0, sumA.grandTotalInr - advanceA),
    },
    billB: {
      label: billBLabel,
      charges: bCharges,
      ...sumB,
      advanceAppliedInr: advanceB,
      payableInr: Math.max(0, sumB.grandTotalInr - advanceB),
    },
    totalBalancedInr: sumA.grandTotalInr + sumB.grandTotalInr,
  };
}

/** Consolidates rooms sharing a company name or group booking tag into a Master Group Folio. */
export function computeGroupMasterFolio(rooms: Room[], groupTag: string): GroupMasterSummary {
  const q = groupTag.trim().toLowerCase();
  const matched = rooms.filter((r) => {
    if (!r.currentGuest) return false;
    if (!q) return r.status === 'occupied' || r.status === 'reserved';
    const company = (r.currentGuest.companyName || '').toLowerCase();
    const special = (r.currentGuest.specialRequests || '').toLowerCase();
    const bk = r.currentGuest.bookingId.toLowerCase();
    return company.includes(q) || special.includes(q) || bk.includes(q);
  });

  let roomSubtotalInr = 0;
  let fnbSubtotalInr = 0;
  let totalGstInr = 0;
  let grandTotalInr = 0;
  let totalAdvancePaidInr = 0;
  let totalNights = 0;

  for (const r of matched) {
    const f = calculateRoomFolioSummary(r);
    roomSubtotalInr += f.roomSubtotal + f.otherSubtotal;
    fnbSubtotalInr += f.fnbSubtotal;
    totalGstInr += f.totalGst;
    grandTotalInr += f.grandTotal;
    totalAdvancePaidInr += f.advancePaid;
    totalNights += r.currentGuest?.nights || 1;
  }

  return {
    groupTag: groupTag.trim() || 'All Active Folios',
    roomNumbers: matched.map((r) => r.number),
    guestCount: matched.length,
    totalNights,
    roomSubtotalInr,
    fnbSubtotalInr,
    totalGstInr,
    grandTotalInr,
    totalAdvancePaidInr,
    netBalanceDueInr: Math.max(0, grandTotalInr - totalAdvancePaidInr),
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildGstInvoicePrintHtml(params: {
  property: PropertyConfig;
  invoiceNo: string;
  businessDate: string;
  room: Room;
}): string {
  const guest = params.room.currentGuest;
  const folio = calculateRoomFolioSummary(params.room);
  const rows = params.room.folioCharges
    .map(
      (c) => `<tr>
        <td>${escapeHtml(c.description)}</td>
        <td style="text-align:right">${escapeHtml(formatINR(c.amount))}</td>
        <td style="text-align:right">${c.gstRate}% (${escapeHtml(formatINR(c.gstAmount))})</td>
        <td style="text-align:right"><strong>${escapeHtml(formatINR(c.total))}</strong></td>
      </tr>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Tax Invoice ${escapeHtml(params.invoiceNo)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:780px;margin:32px auto;padding:0 16px;color:#09090B}
table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border-bottom:1px solid #e4e4e7;padding:8px 6px;font-size:13px}
.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #09090B;padding-bottom:12px}</style></head>
<body>
<div class="hdr"><div><h2 style="margin:0">${escapeHtml(params.property.hotelName)}</h2>
<p style="margin:4px 0;font-size:12px">${escapeHtml(params.property.legalName)} · GSTIN: ${escapeHtml(params.property.gstin)}</p></div>
<div style="text-align:right;font-size:12px"><strong>TAX INVOICE ${escapeHtml(params.invoiceNo)}</strong><br>Date: ${escapeHtml(params.businessDate)}<br>Room ${escapeHtml(params.room.number)}</div></div>
<p style="font-size:13px"><strong>Billed To:</strong> ${escapeHtml(guest?.guestName || 'Guest')} · ${escapeHtml(guest?.phone || '')}${guest?.companyName ? ` · ${escapeHtml(guest.companyName)}` : ''}</p>
<table><thead><tr><th style="text-align:left">Particulars</th><th style="text-align:right">Taxable</th><th style="text-align:right">GST</th><th style="text-align:right">Total</th></tr></thead>
<tbody>${rows}</tbody></table>
<div style="text-align:right;font-size:14px"><p>Grand Total: <strong>${escapeHtml(formatINR(folio.grandTotal))}</strong></p>
<p>Advance Paid: ${escapeHtml(formatINR(folio.advancePaid))} · Balance Due: <strong>${escapeHtml(formatINR(folio.pendingBalance))}</strong></p></div>
</body></html>`;
}
