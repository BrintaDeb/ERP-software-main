/**
 * Pure LAN Multi-Terminal Real-Time Sync Engine (#2).
 * Handles reception PC, kitchen KDS, steward tablets, and housekeeping sync packets
 * with tenant isolation, deterministic KOT conflict resolution, and health scoring.
 */

import type { KOTTicket } from '../types/hotel';

export type LanTerminalRole =
  | 'Reception PC'
  | 'Kitchen KDS'
  | 'Steward Tablet'
  | 'Housekeeping Mobile'
  | 'Manager';

export type LanPacketKind =
  | 'kot_dispatch'
  | 'kot_status'
  | 'room_status'
  | 'concierge_update'
  | 'audit_alert'
  | 'full_sync';

export interface LanSyncPacket {
  packetId: string;
  hotelId: string;
  rev: number;
  sourceTerminalId: string;
  sourceRole: LanTerminalRole;
  kind: LanPacketKind;
  summary: string;
  sentAtIso: string;
  kot?: KOTTicket;
  roomPatch?: { roomNumber: string; status: string };
}

export interface LanLinkHealth {
  status: 'connected' | 'reconnecting' | 'offline';
  label: string;
  staleSeconds: number;
}

const KOT_STAGE_RANK: Record<string, number> = {
  new: 1,
  preparing: 2,
  ready: 3,
  served: 4,
};

/** Validates whether an incoming LAN SSE packet should be applied by this terminal. */
export function shouldAcceptLanPacket(
  packet: LanSyncPacket | null | undefined,
  myHotelId: string,
  myTerminalId: string,
  lastSeenRev: number
): boolean {
  if (!packet || !packet.hotelId || !packet.sourceTerminalId) return false;
  if (packet.hotelId !== myHotelId) return false;
  if (packet.sourceTerminalId === myTerminalId) return false;
  if (!Number.isFinite(packet.rev) || packet.rev <= lastSeenRev) return false;
  return true;
}

/**
 * Deterministically merges an incoming KOT ticket into local state without regressing
 * kitchen status progression (e.g., 'preparing' never gets overwritten backward by 'new').
 */
export function mergeLanKotTicket(localKots: KOTTicket[], incoming: KOTTicket): KOTTicket[] {
  const existingIdx = localKots.findIndex((k) => k.id === incoming.id);
  if (existingIdx === -1) {
    return [incoming, ...localKots];
  }
  const current = localKots[existingIdx];
  const curRank = KOT_STAGE_RANK[current.status] ?? 0;
  const incRank = KOT_STAGE_RANK[incoming.status] ?? 0;
  const merged: KOTTicket = {
    ...current,
    ...incoming,
    status: incRank >= curRank ? incoming.status : current.status,
    settled: Boolean(current.settled || incoming.settled),
    paymentMethod: incoming.paymentMethod || current.paymentMethod,
  };
  return localKots.map((k, idx) => (idx === existingIdx ? merged : k));
}

export function classifyLanLinkHealth(
  sseConnected: boolean,
  isOnline: boolean,
  lastHeartbeatMs: number | null,
  nowMs: number = Date.now()
): LanLinkHealth {
  if (!isOnline) {
    return { status: 'offline', label: 'Offline (IndexedDB Vault)', staleSeconds: 0 };
  }
  if (!sseConnected || !lastHeartbeatMs) {
    return { status: 'reconnecting', label: 'LAN Sync Reconnecting', staleSeconds: 0 };
  }
  const staleSeconds = Math.max(0, Math.round((nowMs - lastHeartbeatMs) / 1000));
  if (staleSeconds > 90) {
    return { status: 'reconnecting', label: 'LAN Heartbeat Stale', staleSeconds };
  }
  return { status: 'connected', label: 'LAN Sync Live', staleSeconds };
}
