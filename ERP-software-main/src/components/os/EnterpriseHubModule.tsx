import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Palette,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { calculateDashboardKpis, formatINR } from '../../utils/hotelLogic';
import {
  BRAND_ACCENT_PRESETS,
  buildOtaAriXmlPayload,
  buildUpiPaymentUri,
  computeChainRollupSummary,
  DEFAULT_CHAIN_TENANTS,
  DEFAULT_MODULE_FLAGS,
  formatThermalGuestReceipt,
  formatThermalKotSlip,
  LicensedPropertyTenant,
  LicensePlanTier,
  LicenseStatus,
  ModuleFeatureFlagKey,
} from '../../utils/enterpriseUpgradeEngine';
import { QrCodeSvg } from '../ui/QrCodeSvg';
import { EnterpriseExpansionSuite } from './EnterpriseExpansionSuite';
import { ModulePaywallGate } from './ModulePaywallGate';
import { ChainRollupAuditTrailPanel } from './ChainRollupAuditTrailPanel';
import { AiCopilotWorkspace } from './AiCopilotWorkspace';
import { useSecurityStore } from '../../store/useSecurityStore';

const TENANTS_STORAGE_KEY = 'hotel_erp_chain_tenants_v1';
export const LICENSE_FLAGS_STORAGE_KEY = 'hotel_erp_active_module_flags_v1';

interface OtaWebhookLogItem {
  id: string;
  receivedAt: string;
  channelCode: string;
  bookingRef: string;
  guestName: string;
  roomCategory: string;
  nights: number;
  amount: number;
  signatureVerified: boolean;
}

interface EnterpriseHubModuleProps {
  onOpenDirectBooking?: () => void;
  onOpenDeveloperMode?: () => void;
  onLicenseFlagsChange?: (flags: Record<ModuleFeatureFlagKey, boolean>) => void;
}

const FLAG_LABELS: { key: ModuleFeatureFlagKey; label: string }[] = [
  { key: 'pms', label: 'PMS & Rooms' },
  { key: 'pos', label: 'POS & KDS' },
  { key: 'banquet', label: 'Banquet & BEO' },
  { key: 'channels', label: 'Channel Manager' },
  { key: 'inventory', label: 'Stores & GRN' },
  { key: 'finance', label: 'Night Audit & GST' },
  { key: 'aiCopilot', label: 'AI Copilot' },
];

export function EnterpriseHubModule({
  onOpenDirectBooking,
  onOpenDeveloperMode,
  onLicenseFlagsChange,
}: EnterpriseHubModuleProps) {
  const { state, updatePropertyConfig } = useAurestaStore();
  const { checkFeatureAccess, refreshEntitlements, session, getAuthHeaders } = useSecurityStore();
  const prop = state.propertyConfig;
  const kpis = useMemo(() => calculateDashboardKpis(state, state.businessDate), [state]);

  const [tab, setTab] = useState<'expansion' | 'chain' | 'integrations' | 'ai'>('expansion');
  const [toast, setToast] = useState<string | null>(null);

  // Pillar 1: Chain Tenants & Active Instance Module Flags
  const [extraTenants, setExtraTenants] = useState<LicensedPropertyTenant[]>(() => {
    try {
      const raw = localStorage.getItem(TENANTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LicensedPropertyTenant[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return DEFAULT_CHAIN_TENANTS;
  });

  const [activeFlags, setActiveFlags] = useState<Record<ModuleFeatureFlagKey, boolean>>(() => {
    try {
      const raw = localStorage.getItem(LICENSE_FLAGS_STORAGE_KEY);
      if (raw) return { ...DEFAULT_MODULE_FLAGS, ...JSON.parse(raw) };
    } catch {
      // fallback
    }
    return { ...DEFAULT_MODULE_FLAGS };
  });

  const [newClientName, setNewClientName] = useState('');
  const [newClientCity, setNewClientCity] = useState('');
  const [newClientKeys, setNewClientKeys] = useState('28');
  const [newClientPlan, setNewClientPlan] = useState<LicensePlanTier>('Enterprise Full Suite');

  const currentTenantRow: LicensedPropertyTenant = useMemo(
    () => ({
      id: 'tenant-active-current',
      licenseCode: 'LIC-2026-101',
      clientName: prop.hotelName,
      city: prop.city,
      totalKeys: state.rooms.length,
      occupiedKeys: kpis.occupiedCount,
      adr: kpis.adr || 6500,
      monthlyRevenue: Math.max(kpis.totalRevenue * 30, 2850000),
      monthlyGst: Math.round(Math.max(kpis.totalRevenue * 30, 2850000) * 0.12),
      planTier: 'Enterprise Full Suite',
      status: 'Active',
      expiresOn: '2027-12-31',
      accentColor: prop.brandAccentColor || '#09090B',
      moduleFlags: activeFlags,
      isCurrentInstance: true,
    }),
    [prop, state.rooms.length, kpis, activeFlags]
  );

  const allTenants = useMemo(
    () => [currentTenantRow, ...extraTenants],
    [currentTenantRow, extraTenants]
  );
  const rollup = useMemo(() => computeChainRollupSummary(allTenants), [allTenants]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const persistTenants = (next: LicensedPropertyTenant[]) => {
    setExtraTenants(next);
    try {
      localStorage.setItem(TENANTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleToggleActiveFlag = (key: ModuleFeatureFlagKey) => {
    const next = { ...activeFlags, [key]: !activeFlags[key] };
    setActiveFlags(next);
    try {
      localStorage.setItem(LICENSE_FLAGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    onLicenseFlagsChange?.(next);
    notify(
      `${FLAG_LABELS.find((f) => f.key === key)?.label} ${next[key] ? 'enabled' : 'locked'} for active buyer license.`
    );
  };

  const handleAddTenant = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim() || !newClientCity.trim()) return;
    const keys = Math.max(4, Math.min(500, Number(newClientKeys) || 24));
    const occ = Math.round(keys * 0.72);
    const adr = 6800;
    const monthlyRev = occ * adr * 30;
    const nextTenant: LicensedPropertyTenant = {
      id: `tenant-${Date.now()}`,
      licenseCode: `LIC-2026-${102 + extraTenants.length}`,
      clientName: newClientName.trim(),
      city: newClientCity.trim(),
      totalKeys: keys,
      occupiedKeys: occ,
      adr,
      monthlyRevenue: monthlyRev,
      monthlyGst: Math.round(monthlyRev * 0.12),
      planTier: newClientPlan,
      status: 'Active',
      expiresOn: '2027-12-31',
      accentColor: '#09090B',
      moduleFlags: { ...DEFAULT_MODULE_FLAGS },
    };
    persistTenants([nextTenant, ...extraTenants]);
    setNewClientName('');
    setNewClientCity('');
    notify(`Provisioned client license ${nextTenant.licenseCode} for ${nextTenant.clientName}.`);
  };

  const handleCycleTenantStatus = (tenantId: string) => {
    const order: LicenseStatus[] = ['Active', 'Trial', 'Expiring Soon', 'Suspended'];
    const next = extraTenants.map((t) => {
      if (t.id !== tenantId) return t;
      const idx = order.indexOf(t.status);
      return { ...t, status: order[(idx + 1) % order.length] };
    });
    persistTenants(next);
  };

  const handleSetBrandAccent = (hex: string, name: string) => {
    updatePropertyConfig({ brandAccentColor: hex });
    document.documentElement.style.setProperty('--erp-accent', hex);
    notify(`Applied "${name}" (${hex}) buyer accent theme.`);
  };

  // Pillar 2: UPI QR, Thermal Bridge & OTA ARI XML + Live Webhook
  const [upiAmount, setUpiAmount] = useState('4500');
  const [upiNote, setUpiNote] = useState('Front Desk Settlement');
  const [otaChannelCode, setOtaChannelCode] = useState('MMT');
  const [webhookLogs, setWebhookLogs] = useState<OtaWebhookLogItem[]>([]);
  const [webhookBusy, setWebhookBusy] = useState(false);

  const upiUri = useMemo(
    () =>
      buildUpiPaymentUri({
        upiId: prop.upiId,
        payeeName: prop.hotelName,
        amount: Number(upiAmount) || 0,
        note: upiNote,
        reference: `${prop.invoicePrefix}-${Date.now().toString().slice(-5)}`,
      }),
    [prop.upiId, prop.hotelName, prop.invoicePrefix, upiAmount, upiNote]
  );

  const roomsByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of state.rooms) {
      counts[r.categoryId] = (counts[r.categoryId] || 0) + 1;
    }
    return counts;
  }, [state.rooms]);

  const ariXml = useMemo(
    () =>
      buildOtaAriXmlPayload({
        propertyId: prop.propertyId,
        hotelName: prop.hotelName,
        businessDate: state.businessDate,
        channelCode: otaChannelCode,
        categories: state.roomCategories,
        ratePlans: state.ratePlans,
        roomsByCategory,
      }),
    [prop, state.businessDate, otaChannelCode, state.roomCategories, state.ratePlans, roomsByCategory]
  );

  const sampleKotText = useMemo(() => {
    if (state.kots.length > 0) return formatThermalKotSlip(state.kots[0], prop);
    return formatThermalGuestReceipt({
      orderNo: 'POS-TEST-01',
      outlet: prop.primaryOutletName || 'The Grand Kitchen',
      targetLabel: 'Table T1',
      items: [{ menuItemId: 'm1', name: 'Signature Platter', price: 750, quantity: 2, isVeg: true }],
      subtotal: 1500,
      gstAmount: 75,
      total: 1575,
      paymentMethod: 'UPI',
      property: prop,
    });
  }, [state.kots, prop]);

  const fetchWebhookLogs = async () => {
    if (!session?.hotelToken) return;
    try {
      const res = await fetch('/api/webhooks/ota/logs', {
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as { events: OtaWebhookLogItem[] };
        setWebhookLogs(data.events || []);
      }
    } catch {
      // ignore if offline
    }
  };

  useEffect(() => {
    if (tab === 'integrations' && session?.hotelToken) {
      void fetchWebhookLogs();
    }
  }, [tab, session?.hotelToken]);

  const handleSendTestOtaWebhook = async () => {
    setWebhookBusy(true);
    try {
      const res = await fetch('/api/webhooks/ota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelCode: otaChannelCode,
          bookingRef: `${otaChannelCode}-${Math.floor(100000 + Math.random() * 899999)}`,
          guestName: 'Siddharth Verma',
          roomCategory: state.roomCategories[0]?.name || 'Deluxe King',
          nights: 2,
          amount: (state.roomCategories[0]?.tariff || 5500) * 2,
        }),
      });
      if (res.ok) {
        await fetchWebhookLogs();
        notify(`Live OTA webhook accepted by /api/webhooks/ota for ${otaChannelCode}.`);
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        notify(errData.error || `OTA webhook rejected (${res.status}).`);
      }
    } catch {
      notify('Could not reach /api/webhooks/ota endpoint.');
    } finally {
      setWebhookBusy(false);
    }
  };

  // Pillar 6 handled directly via shared AiCopilotWorkspace component.

  return (
    <div className="space-y-5" data-testid="enterprise-hub-module">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">
            Enterprise Suite &amp; AI
          </h1>
          <span className="text-xs text-[#71717A]">
            Chain Rollup · Licensing · UPI/Thermal/OTA · Gemini AI Copilot
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenDeveloperMode && (
            <button
              type="button"
              data-testid="enterprise-open-dev-mode-btn"
              onClick={onOpenDeveloperMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A] transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
              Developer Vault
            </button>
          )}
          {onOpenDirectBooking && (
            <button
              type="button"
              data-testid="open-direct-booking-btn"
              onClick={onOpenDirectBooking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#09090B] bg-white text-xs font-medium text-[#09090B] hover:bg-[#09090B] hover:text-white transition-colors"
            >
              <Globe className="w-3.5 h-3.5" />
              Direct Booking Engine
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          <div className="erp-scroll-tabs items-center gap-1 rounded-md bg-white border border-[#E4E4E7] p-1 w-full lg:w-auto">
            {(
              [
                ['expansion', 'CRS, Payments, Staff ID & Hardware', ShieldCheck],
                ['chain', 'Chain & Branding', Layers],
                ['integrations', 'UPI, Thermal & OTA', Wifi],
                ['ai', 'AI Copilot & Audit', Sparkles],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                data-testid={`enterprise-tab-${id}`}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === id
                    ? 'bg-[#09090B] text-white'
                    : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{toast}</span>
        </div>
      )}

      {tab === 'expansion' && (
        <EnterpriseExpansionSuite onOpenDeveloperMode={onOpenDeveloperMode} />
      )}

      {/* =====================================================================
          TAB 1: MULTI-PROPERTY CHAIN ROLLUP & RESELLER LICENSING CONSOLE
      ===================================================================== */}
      {tab === 'chain' && (
        <div className="space-y-5">
          {/* Consolidated Group KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3" data-testid="chain-rollup-kpis">
            <div className="erp-panel p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#71717A] font-mono">
                Licensed Properties
              </p>
              <p className="text-2xl font-semibold font-mono text-[#09090B] mt-1 tabular-nums">
                {rollup.totalProperties}
              </p>
              <p className="text-[11px] text-[#71717A] mt-0.5">
                {rollup.activeLicenses} active · {rollup.expiringSoonCount} renewing
              </p>
            </div>
            <div className="erp-panel p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#71717A] font-mono">
                Portfolio Inventory
              </p>
              <p className="text-2xl font-semibold font-mono text-[#09090B] mt-1 tabular-nums">
                {rollup.totalOccupied}/{rollup.totalKeys}
              </p>
              <p className="text-[11px] text-[#71717A] mt-0.5">
                {rollup.blendedOccupancyPct}% blended occ.
              </p>
            </div>
            <div className="erp-panel p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#71717A] font-mono">
                Group Weighted ADR
              </p>
              <p className="text-2xl font-semibold font-mono text-[#09090B] mt-1 tabular-nums">
                {formatINR(rollup.weightedAdr)}
              </p>
              <p className="text-[11px] text-[#71717A] mt-0.5">Across all active branches</p>
            </div>
            <div className="erp-panel p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#71717A] font-mono">
                Consolidated Monthly Rev
              </p>
              <p className="text-2xl font-semibold font-mono text-[#09090B] mt-1 tabular-nums">
                {formatINR(rollup.totalMonthlyRevenue)}
              </p>
              <p className="text-[11px] text-emerald-700 mt-0.5">30-day multi-property run rate</p>
            </div>
            <div className="erp-panel p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#71717A] font-mono">
                Group Monthly GST
              </p>
              <p className="text-2xl font-semibold font-mono text-[#09090B] mt-1 tabular-nums">
                {formatINR(rollup.totalMonthlyGst)}
              </p>
              <p className="text-[11px] text-[#71717A] mt-0.5">Consolidated statutory pool</p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Active Client Module Feature Flags & Accent Theme */}
            <section className="xl:col-span-5 erp-panel p-5 space-y-4">
              <div className="border-b border-[#E4E4E7] pb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4" />
                    Active Buyer Module Feature Flags
                  </h2>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Toggle modules on/off for {prop.hotelName} based on subscription plan.
                  </p>
                </div>
                <span className="font-mono text-[11px] text-emerald-700">LIC-2026-101</span>
              </div>

              <div className="grid grid-cols-2 gap-2" data-testid="license-module-flags">
                {FLAG_LABELS.map((item) => {
                  const enabled = activeFlags[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      data-testid={`flag-toggle-${item.key}`}
                      onClick={() => handleToggleActiveFlag(item.key)}
                      className={`px-3 py-2 rounded border text-left text-xs flex items-center justify-between transition-colors ${
                        enabled
                          ? 'bg-[#09090B] text-white border-[#09090B]'
                          : 'bg-[#FAFAFA] text-[#71717A] border-[#E4E4E7] hover:border-[#09090B]'
                      }`}
                    >
                      <span className="font-medium">{item.label}</span>
                      <span className="font-mono text-[10px] uppercase">
                        {enabled ? 'ON' : 'LOCKED'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-[#E4E4E7] pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#09090B] flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    Buyer Brand Accent Theme
                  </p>
                  <span className="font-mono text-[11px] text-[#71717A]">
                    {prop.brandAccentColor || '#09090B'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {BRAND_ACCENT_PRESETS.map((preset) => {
                    const selected = (prop.brandAccentColor || '#09090B') === preset.hex;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSetBrandAccent(preset.hex, preset.name)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-[11px] transition-colors ${
                          selected
                            ? 'border-[#09090B] bg-[#F4F4F5] font-semibold text-[#09090B]'
                            : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#09090B]'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-xs border border-black/15"
                          style={{ backgroundColor: preset.hex }}
                        />
                        {preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Multi-Property Reseller Licensing Table */}
            <section className="xl:col-span-7 erp-panel p-5 space-y-4">
              <div className="border-b border-[#E4E4E7] pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
                    <Building2 className="w-4 h-4" />
                    Multi-Property Reseller License Ledger
                  </h2>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Provision buyer hotel licenses, track renewals, and monitor group performance.
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddTenant} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                <input
                  type="text"
                  required
                  placeholder="Buyer Hotel Name"
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="sm:col-span-4 px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                />
                <input
                  type="text"
                  required
                  placeholder="City"
                  value={newClientCity}
                  onChange={(e) => setNewClientCity(e.target.value)}
                  className="sm:col-span-2 px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                />
                <input
                  type="number"
                  min={4}
                  max={500}
                  value={newClientKeys}
                  onChange={(e) => setNewClientKeys(e.target.value)}
                  placeholder="Keys"
                  className="sm:col-span-2 px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono"
                />
                <select
                  value={newClientPlan}
                  onChange={(e) => setNewClientPlan(e.target.value as LicensePlanTier)}
                  className="sm:col-span-2 px-2 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                >
                  <option value="Starter PMS">Starter PMS</option>
                  <option value="Pro PMS + POS">Pro PMS + POS</option>
                  <option value="Enterprise Full Suite">Enterprise Full</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded bg-[#09090B] text-white font-medium hover:bg-[#27272A]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  License
                </button>
              </form>

              <div className="overflow-x-auto border border-[#E4E4E7] rounded">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] uppercase tracking-wider text-[#71717A] font-mono">
                    <tr>
                      <th className="px-3 py-2">License / Property</th>
                      <th className="px-3 py-2">Plan</th>
                      <th className="px-3 py-2 text-right">Keys / Occ</th>
                      <th className="px-3 py-2 text-right">Monthly Rev</th>
                      <th className="px-3 py-2">Expiry &amp; Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {allTenants.map((t) => {
                      const occPct = t.totalKeys > 0 ? Math.round((t.occupiedKeys / t.totalKeys) * 100) : 0;
                      return (
                        <tr key={t.id} className={t.isCurrentInstance ? 'bg-zinc-50/80' : 'bg-white'}>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#09090B]">
                              {t.clientName}{' '}
                              {t.isCurrentInstance && (
                                <span className="font-mono text-[10px] text-emerald-700 ml-1">
                                  (Live)
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[10px] text-[#71717A]">
                              {t.licenseCode} · {t.city}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-[#52525B]">{t.planTier}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#09090B]">
                            {t.totalKeys} keys · {occPct}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-[#09090B]">
                            {formatINR(t.monthlyRevenue)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] text-[#71717A]">{t.expiresOn}</span>
                              <button
                                type="button"
                                disabled={t.isCurrentInstance}
                                onClick={() => handleCycleTenantStatus(t.id)}
                                className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                                  t.status === 'Active'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : t.status === 'Expiring Soon'
                                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                                      : t.status === 'Suspended'
                                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                                        : 'bg-sky-50 text-sky-800 border-sky-200'
                                }`}
                              >
                                {t.status}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: DYNAMIC UPI QR, 80MM THERMAL BRIDGE & OTA ARI XML / WEBHOOKS
      ===================================================================== */}
      {tab === 'integrations' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Dynamic UPI Payment QR Terminal */}
          <section className="xl:col-span-4 erp-panel p-5 space-y-4" data-testid="upi-qr-terminal">
            <div className="border-b border-[#E4E4E7] pb-3">
              <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
                <QrCode className="w-4 h-4" />
                Dynamic UPI Payment QR
              </h2>
              <p className="text-[11px] text-[#71717A] mt-0.5">
                NPCI standard dynamic amount QR bound to {prop.upiId}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#52525B]">Amount (INR)</span>
                <input
                  type="number"
                  min={1}
                  value={upiAmount}
                  onChange={(e) => setUpiAmount(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#52525B]">Payment Note</span>
                <input
                  type="text"
                  value={upiNote}
                  onChange={(e) => setUpiNote(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                />
              </label>
            </div>

            <div className="flex flex-col items-center p-4 rounded border border-[#E4E4E7] bg-[#FAFAFA] space-y-2">
              <QrCodeSvg value={upiUri} size={160} label={`UPI QR ${prop.hotelName}`} />
              <p className="font-mono text-xs font-semibold text-[#09090B] tabular-nums">
                {formatINR(Number(upiAmount) || 0)} · {prop.upiId}
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(upiUri);
                  notify('Copied NPCI UPI deep-link URI to clipboard.');
                }}
                className="inline-flex items-center gap-1 text-[11px] text-[#52525B] hover:text-[#09090B]"
              >
                <Copy className="w-3 h-3" />
                Copy UPI Link
              </button>
            </div>
          </section>

          {/* 80mm ESC/POS Thermal Receipt & KOT Bridge */}
          <section className="xl:col-span-4 erp-panel p-5 space-y-4" data-testid="thermal-printer-bridge">
            <div className="border-b border-[#E4E4E7] pb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
                  <Printer className="w-4 h-4" />
                  80mm Thermal KOT / Bill Bridge
                </h2>
                <p className="text-[11px] text-[#71717A] mt-0.5">
                  ESC/POS 42-column monospace thermal slip format
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-2.5 py-1 rounded bg-[#09090B] text-white text-[11px] font-medium hover:bg-[#27272A]"
              >
                Print Slip
              </button>
            </div>

            <pre className="p-3.5 rounded bg-[#FAFAFA] border border-[#D4D4D8] font-mono text-[10px] leading-relaxed text-[#09090B] overflow-x-auto whitespace-pre-wrap break-words">
              {sampleKotText}
            </pre>
          </section>

          {/* OTA ARI XML Push & Live Webhook Receiver */}
          <section className="xl:col-span-4 erp-panel p-5 space-y-4" data-testid="ota-webhook-panel">
            <div className="border-b border-[#E4E4E7] pb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
                  <Code2 className="w-4 h-4" />
                  OTA ARI XML &amp; Webhook API
                </h2>
                <p className="text-[11px] text-[#71717A] mt-0.5">
                  Live endpoint: <code className="font-mono">/api/webhooks/ota</code>
                </p>
              </div>
              <select
                value={otaChannelCode}
                onChange={(e) => setOtaChannelCode(e.target.value)}
                className="px-2 py-1 rounded border border-[#D4D4D8] bg-[#FAFAFA] text-xs font-mono"
              >
                <option value="MMT">MMT</option>
                <option value="BDC">Booking.com</option>
                <option value="AGD">Agoda</option>
                <option value="EXP">Expedia</option>
              </select>
            </div>

            <pre className="p-3 rounded bg-[#FAFAFA] border border-[#E4E4E7] font-mono text-[10px] leading-snug text-[#27272A] max-h-40 overflow-auto">
              {ariXml}
            </pre>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                data-testid="send-test-ota-webhook-btn"
                disabled={webhookBusy}
                onClick={handleSendTestOtaWebhook}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A] disabled:opacity-60"
              >
                {webhookBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Dispatch Live OTA Webhook
              </button>
              <button
                type="button"
                onClick={() => void fetchWebhookLogs()}
                className="p-1.5 rounded border border-[#E4E4E7] text-[#52525B] hover:text-[#09090B]"
                aria-label="Refresh webhook logs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-36 overflow-auto">
              {webhookLogs.length === 0 ? (
                <p className="text-[11px] text-[#71717A]">
                  No incoming OTA webhooks yet. Click Dispatch to test live server ingestion.
                </p>
              ) : (
                webhookLogs.slice(0, 4).map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2 rounded border border-[#E4E4E7] bg-[#FAFAFA] text-[11px] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-[#09090B] truncate">
                        [{ev.channelCode}] {ev.bookingRef} · {ev.guestName}
                      </p>
                      <p className="text-[#71717A]">
                        {ev.roomCategory} · {ev.nights}N · {formatINR(ev.amount)}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] text-emerald-700 shrink-0">201 OK</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
          TAB 3: GEMINI AI EXECUTIVE COPILOT, ANOMALY AUDIT & REVIEW RESPONDER
      ===================================================================== */}
      {tab === 'ai' &&
        (!checkFeatureAccess('ai_copilot').allowed ? (
          <ModulePaywallGate
            featureKey="ai_copilot"
            onUnlocked={() => void refreshEntitlements()}
            onOpenDeveloperMode={onOpenDeveloperMode}
          />
        ) : (
          <AiCopilotWorkspace />
        ))}
      {/* #7 Executive Property Rollup & Tamper-Proof Staff Audit Trail */}
      <ChainRollupAuditTrailPanel />
    </div>
  );
}
