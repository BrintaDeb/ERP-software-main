import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  classifyLanLinkHealth,
  LanLinkHealth,
  LanPacketKind,
  LanSyncPacket,
  LanTerminalRole,
  shouldAcceptLanPacket,
} from '../utils/lanSyncEngine';
import type { KOTTicket } from '../types/hotel';

function getOrCreateTerminalId(): string {
  if (typeof window === 'undefined') return 'term-server';
  try {
    const key = 'hotelos_lan_terminal_id_v1';
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const created = `term-${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `term-${Date.now().toString(36).slice(-5)}`;
  }
}

export function useLanTerminalSync(params: {
  hotelId: string | undefined;
  hotelToken: string | undefined;
  isOnline: boolean;
  onPacket: (packet: LanSyncPacket) => void;
}) {
  const { hotelId, hotelToken, isOnline, onPacket } = params;
  const terminalId = useMemo(() => getOrCreateTerminalId(), []);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastRev, setLastRev] = useState(0);
  const [lastHeartbeatMs, setLastHeartbeatMs] = useState<number | null>(null);
  const lastRevRef = useRef(0);
  const onPacketRef = useRef(onPacket);
  onPacketRef.current = onPacket;

  useEffect(() => {
    if (!hotelId || !hotelToken || !isOnline || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      setSseConnected(false);
      return;
    }

    const qs = new URLSearchParams({ hotelId, token: hotelToken });
    const es = new EventSource(`/api/lan-sync/stream?${qs.toString()}`);

    es.addEventListener('connected', (ev) => {
      setSseConnected(true);
      setLastHeartbeatMs(Date.now());
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { rev?: number };
        if (typeof data.rev === 'number' && data.rev > lastRevRef.current) {
          lastRevRef.current = data.rev;
          setLastRev(data.rev);
        }
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('heartbeat', () => {
      setLastHeartbeatMs(Date.now());
    });

    es.addEventListener('lan-packet', (ev) => {
      setLastHeartbeatMs(Date.now());
      try {
        const packet = JSON.parse((ev as MessageEvent).data) as LanSyncPacket;
        if (shouldAcceptLanPacket(packet, hotelId, terminalId, lastRevRef.current)) {
          lastRevRef.current = packet.rev;
          setLastRev(packet.rev);
          onPacketRef.current(packet);
        }
      } catch {
        // ignore malformed frames
      }
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [hotelId, hotelToken, isOnline, terminalId]);

  const publishLanUpdate = useCallback(
    async (input: {
      role?: LanTerminalRole;
      kind: LanPacketKind;
      summary: string;
      kot?: KOTTicket;
      roomPatch?: { roomNumber: string; status: string };
    }) => {
      if (!hotelId || !hotelToken || !isOnline) return null;
      try {
        const resp = await fetch('/api/lan-sync/publish', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${hotelToken}`,
          },
          body: JSON.stringify({
            hotelId,
            sourceTerminalId: terminalId,
            sourceRole: input.role || 'Reception PC',
            kind: input.kind,
            summary: input.summary,
            kot: input.kot,
            roomPatch: input.roomPatch,
          }),
        });
        if (!resp.ok) return null;
        const data = (await resp.json()) as { rev?: number; deliveredSubscribers?: number };
        if (typeof data.rev === 'number' && data.rev > lastRevRef.current) {
          lastRevRef.current = data.rev;
          setLastRev(data.rev);
        }
        return data;
      } catch {
        return null;
      }
    },
    [hotelId, hotelToken, isOnline, terminalId]
  );

  const linkHealth: LanLinkHealth = classifyLanLinkHealth(sseConnected, isOnline, lastHeartbeatMs);

  return {
    terminalId,
    lastRev,
    linkHealth,
    publishLanUpdate,
  };
}
