/**
 * Pure Multi-Property Central Admin & Automated Night Audit Scheduler Engine (#8).
 */

import type { AurestaState } from '../types/hotel';
import { buildDailyNightAuditSummary } from './nightAuditEngine';
import { computeNightAuditReadiness, NightAuditReadinessReport } from './whiteLabelEngine';

export interface NightAuditScheduleConfig {
  enabled: boolean;
  scheduledTime24h: string; // e.g., '23:55'
  autoSettleZeroBalanceKots: boolean;
  notifyOwnerWhatsApp: boolean;
  lastAutoCheckAtIso: string | null;
}

export interface ScheduledAuditEvaluation {
  isBusinessDateBehind: boolean;
  readiness: NightAuditReadinessReport;
  status: 'On Track' | 'Due Now' | 'Action Required';
  headline: string;
  projectedTotalRevenueInr: number;
  projectedGstInr: number;
}

export interface CentralPropertySummaryInput {
  id: string;
  licenseKey: string;
  businessName: string;
  city: string;
  tier: string;
  status: string;
  roomKeys: number;
  occupancyPct: number;
  adrInr: number;
  todayRevenueInr: number;
  openAlertsCount: number;
}

export interface ChainCentralPulse {
  propertyCount: number;
  totalKeys: number;
  weightedOccupancyPct: number;
  weightedAdrInr: number;
  totalDailyRevenueInr: number;
  totalOpenAlerts: number;
  topPerformerName: string;
  attentionNeededName: string | null;
}

export function normalizeScheduleTime24h(raw: string): string {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '23:55';
  const hh = Math.max(0, Math.min(23, Number(m[1])));
  const mm = Math.max(0, Math.min(59, Number(m[2])));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function evaluateScheduledNightAuditRun(
  state: AurestaState,
  config: NightAuditScheduleConfig,
  todayIso: string = new Date().toISOString().slice(0, 10)
): ScheduledAuditEvaluation {
  const readiness = computeNightAuditReadiness(state);
  const daily = buildDailyNightAuditSummary(state, config.autoSettleZeroBalanceKots);
  const isBusinessDateBehind = state.businessDate < todayIso;
  const criticalChecks = readiness.checks.filter((c) => c.severity === 'critical');
  const warningChecks = readiness.checks.filter((c) => c.severity === 'warning');

  let status: ScheduledAuditEvaluation['status'] = 'On Track';
  let headline = `Scheduled auto-check armed for ${config.scheduledTime24h}`;

  if (criticalChecks.length > 0) {
    status = 'Action Required';
    headline = `${criticalChecks.length} critical audit blocker(s) detected before ${config.scheduledTime24h} closeout`;
  } else if (isBusinessDateBehind || warningChecks.length > 0) {
    status = 'Due Now';
    headline = isBusinessDateBehind
      ? `Business date (${state.businessDate}) trails calendar date (${todayIso}) — ready to roll`
      : `${warningChecks.length} pre-audit advisory warning(s) to review`;
  }

  return {
    isBusinessDateBehind,
    readiness,
    status,
    headline,
    projectedTotalRevenueInr: daily.grandTotalCloseout,
    projectedGstInr: daily.grandTotalGst,
  };
}

export function buildChainCentralPulse(
  properties: CentralPropertySummaryInput[]
): ChainCentralPulse {
  if (properties.length === 0) {
    return {
      propertyCount: 0,
      totalKeys: 0,
      weightedOccupancyPct: 0,
      weightedAdrInr: 0,
      totalDailyRevenueInr: 0,
      totalOpenAlerts: 0,
      topPerformerName: 'N/A',
      attentionNeededName: null,
    };
  }

  const totalKeys = properties.reduce((s, p) => s + Math.max(0, p.roomKeys), 0);
  const totalOccWeighted = properties.reduce(
    (s, p) => s + p.occupancyPct * Math.max(1, p.roomKeys),
    0
  );
  const totalWeight = properties.reduce((s, p) => s + Math.max(1, p.roomKeys), 0);
  const totalAdrWeighted = properties.reduce(
    (s, p) => s + p.adrInr * Math.max(1, p.roomKeys),
    0
  );
  const totalDailyRevenueInr = properties.reduce((s, p) => s + p.todayRevenueInr, 0);
  const totalOpenAlerts = properties.reduce((s, p) => s + p.openAlertsCount, 0);

  const sortedByRev = [...properties].sort((a, b) => b.todayRevenueInr - a.todayRevenueInr);
  const sortedByAlerts = [...properties].sort((a, b) => b.openAlertsCount - a.openAlertsCount);

  return {
    propertyCount: properties.length,
    totalKeys,
    weightedOccupancyPct: Math.round(totalOccWeighted / Math.max(1, totalWeight)),
    weightedAdrInr: Math.round(totalAdrWeighted / Math.max(1, totalWeight)),
    totalDailyRevenueInr,
    totalOpenAlerts,
    topPerformerName: sortedByRev[0].businessName,
    attentionNeededName:
      sortedByAlerts[0].openAlertsCount > 0 ? sortedByAlerts[0].businessName : null,
  };
}
