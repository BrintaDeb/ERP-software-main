import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { AurestaCrest } from '../AurestaLogo';
import {
  ClientResellerProfile,
  DEFAULT_WHITE_LABEL_NAMING,
  RESELLER_PROFILES_STORAGE_KEY,
  WHITE_LABEL_PRESETS,
  WhiteLabelFieldKey,
  WhiteLabelNamingValues,
  extractNamingTableRows,
  resolveWhiteLabelBranding,
  sanitizeNamingPatch,
} from '../../utils/whiteLabelEngine';

interface WhiteLabelNamingPanelProps {
  onNotify: (msg: string) => void;
}

function loadResellerProfiles(): ClientResellerProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RESELLER_PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function WhiteLabelNamingPanel({ onNotify }: WhiteLabelNamingPanelProps) {
  const { state, updatePropertyConfig } = useAurestaStore();
  const resolved = useMemo(
    () => resolveWhiteLabelBranding(state.propertyConfig),
    [state.propertyConfig]
  );

  const [draft, setDraft] = useState<WhiteLabelNamingValues>(resolved);
  const [groupFilter, setGroupFilter] = useState<
    'All' | 'Software Identity' | 'Client Property' | 'Outlets & Venues' | 'Commercial & Print'
  >('All');

  // Reseller multi-client profile registry
  const [profiles, setProfiles] = useState<ClientResellerProfile[]>(() => loadResellerProfiles());
  const [clientCode, setClientCode] = useState('');
  const [licenseTier, setLicenseTier] =
    useState<ClientResellerProfile['licenseTier']>('Enterprise');
  const [licenseStatus, setLicenseStatus] =
    useState<ClientResellerProfile['status']>('Active License');

  useEffect(() => {
    setDraft(resolveWhiteLabelBranding(state.propertyConfig));
  }, [state.propertyConfig]);

  const persistProfiles = (next: ClientResellerProfile[]) => {
    setProfiles(next);
    try {
      window.localStorage.setItem(RESELLER_PROFILES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const rows = useMemo(
    () => extractNamingTableRows({ ...state.propertyConfig, ...draft }),
    [state.propertyConfig, draft]
  );

  const filteredRows = useMemo(
    () => (groupFilter === 'All' ? rows : rows.filter((r) => r.group === groupFilter)),
    [rows, groupFilter]
  );

  const hasUnsavedChanges = useMemo(() => {
    return (Object.keys(DEFAULT_WHITE_LABEL_NAMING) as WhiteLabelFieldKey[]).some(
      (k) => draft[k] !== resolved[k]
    );
  }, [draft, resolved]);

  const handleFieldChange = (key: WhiteLabelFieldKey, val: string) => {
    setDraft((prev) => ({
      ...prev,
      [key]: key === 'invoicePrefix' ? val.toUpperCase() : val,
    }));
  };

  const handleApplyNamingTable = (e: React.FormEvent) => {
    e.preventDefault();
    const patch = sanitizeNamingPatch(draft);
    updatePropertyConfig(patch);
    onNotify(
      `Applied white-label naming table for "${patch.hotelName || draft.hotelName}" (${patch.softwareName || draft.softwareName}). Updated live across all 12 ERP modules.`
    );
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = WHITE_LABEL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft(preset.naming);
    updatePropertyConfig(sanitizeNamingPatch(preset.naming));
    onNotify(`Loaded "${preset.title}" white-label branding preset (${preset.naming.hotelName}).`);
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_WHITE_LABEL_NAMING);
    updatePropertyConfig(sanitizeNamingPatch(DEFAULT_WHITE_LABEL_NAMING));
    onNotify('Reset client naming table to neutral white-label defaults.');
  };

  const handleSaveClientProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const code =
      clientCode.trim().toUpperCase() ||
      `CLT-${String(profiles.length + 101)}`;
    const nextProfile: ClientResellerProfile = {
      id: `reseller-${Date.now()}`,
      clientCode: code,
      status: licenseStatus,
      city: state.propertyConfig.city,
      gstin: state.propertyConfig.gstin,
      licenseTier,
      updatedAt: new Date().toISOString().slice(0, 10),
      naming: { ...draft },
    };
    persistProfiles([nextProfile, ...profiles]);
    setClientCode('');
    onNotify(`Saved client deployment "${draft.hotelName}" (${code}) to Reseller Registry.`);
  };

  const handleLoadProfile = (profile: ClientResellerProfile) => {
    setDraft(profile.naming);
    updatePropertyConfig(sanitizeNamingPatch(profile.naming));
    onNotify(`Switched active ERP branding to client "${profile.naming.hotelName}" (${profile.clientCode}).`);
  };

  const handleExportProfileJson = (profile: ClientResellerProfile) => {
    const payload = {
      exportedAt: new Date().toISOString(),
      type: 'WHITE_LABEL_CLIENT_BRAND_BUNDLE',
      client: profile,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whitelabel-${profile.clientCode.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported white-label JSON bundle for ${profile.naming.hotelName}.`);
  };

  const handleDeleteProfile = (id: string) => {
    persistProfiles(profiles.filter((p) => p.id !== id));
    onNotify('Removed client profile from reseller registry.');
  };

  return (
    <div className="space-y-6" data-testid="white-label-naming-panel">
      {/* Live Brand Propagation Preview */}
      <div className="rounded-lg bg-white border border-[#E4E4E7] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B]">
              White-Label Client Naming Table &amp; Reseller Engine
            </h2>
            <p className="text-xs text-[#71717A] mt-0.5">
              Rename the ERP software, hotel property, outlets, banquet hall, and invoice prefix for
              any client you sell this software to. Changes sync to Firebase and propagate live.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#D4D4D8] hover:border-[#09090B] text-xs font-medium text-[#27272A] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Neutral
            </button>
          </div>
        </div>

        {/* Live 4-Column Preview Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
            <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-[#71717A] mb-1.5">
              Sidebar Crest Preview
            </p>
            <div className="flex items-center gap-2">
              <AurestaCrest monochrome monogram={draft.brandMonogram} />
              <span className="font-semibold text-[#09090B] truncate">{draft.hotelName}</span>
              <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-white border border-[#D4D4D8] text-[#52525B]">
                {draft.softwareBadge || 'ERP'}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
            <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-[#71717A] mb-1.5">
              Browser Tab &amp; Software Title
            </p>
            <p className="font-medium text-[#09090B] truncate">
              {draft.softwareName} — {draft.hotelName}
            </p>
            <p className="text-[11px] text-[#71717A] truncate mt-0.5">{draft.vendorName}</p>
          </div>

          <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
            <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-[#71717A] mb-1.5">
              POS &amp; Banquet Outlets
            </p>
            <p className="font-medium text-[#09090B] truncate">{draft.primaryOutletName}</p>
            <p className="text-[11px] text-[#71717A] truncate mt-0.5">{draft.banquetVenueName}</p>
          </div>

          <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
            <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-[#71717A] mb-1.5">
              GST Invoice Sequence
            </p>
            <p className="font-mono font-semibold text-[#09090B] tabular-nums">
              {draft.invoicePrefix}/26-27/0001
            </p>
            <p className="text-[11px] text-[#71717A] truncate mt-0.5">{draft.legalName}</p>
          </div>
        </div>

        {/* 1-Click Industry Client Presets */}
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-[#52525B]">
            Quick-Load White-Label Industry Templates (1-Click Rebrand)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {WHITE_LABEL_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`preset-btn-${preset.id}`}
                onClick={() => handleApplyPreset(preset.id)}
                className="p-3 rounded-md bg-white border border-[#E4E4E7] hover:border-[#09090B] text-left transition-colors group"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#09090B]">{preset.title}</span>
                  <Sparkles className="w-3.5 h-3.5 text-[#71717A] group-hover:text-[#09090B]" />
                </div>
                <p className="text-[11px] text-[#52525B] mt-1 truncate">
                  {preset.naming.hotelName} · {preset.naming.softwareName}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Editable Client Naming Table */}
      <form
        onSubmit={handleApplyNamingTable}
        className="rounded-lg bg-white border border-[#E4E4E7] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#09090B]" />
            <h3 className="text-sm font-semibold text-[#09090B]">
              Master White-Label Naming Table ({rows.length} Fields)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                'All',
                'Software Identity',
                'Client Property',
                'Outlets & Venues',
                'Commercial & Print',
              ] as const
            ).map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setGroupFilter(grp)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  groupFilter === grp
                    ? 'bg-[#09090B] text-white'
                    : 'bg-[#F4F4F5] text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {grp}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse" data-testid="client-naming-table">
            <thead>
              <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] font-semibold uppercase tracking-[0.06em] text-[#71717A]">
                <th className="py-2.5 px-4 w-[24%]">Naming Slot</th>
                <th className="py-2.5 px-4 w-[36%]">Assigned Client Value</th>
                <th className="py-2.5 px-4 w-[28%]">Live Propagation Scope</th>
                <th className="py-2.5 px-4 w-[12%] text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {filteredRows.map((row) => (
                <tr key={row.key} className="hover:bg-[#FAFAFA]/80 transition-colors">
                  <td className="py-2.5 px-4 align-middle">
                    <label
                      htmlFor={`naming-input-${row.key}`}
                      className="block font-medium text-[#09090B]"
                    >
                      {row.label}
                    </label>
                    <span className="text-[10px] text-[#71717A]">{row.group}</span>
                  </td>
                  <td className="py-2.5 px-4 align-middle">
                    <input
                      id={`naming-input-${row.key}`}
                      data-testid={`naming-input-${row.key}`}
                      type="text"
                      maxLength={row.maxLength}
                      value={draft[row.key]}
                      onChange={(e) => handleFieldChange(row.key, e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-white border border-[#D4D4D8] text-xs text-[#09090B] font-medium focus:outline-none focus:border-[#09090B]"
                    />
                  </td>
                  <td className="py-2.5 px-4 align-middle text-[11px] text-[#52525B]">
                    {row.scope}
                  </td>
                  <td className="py-2.5 px-4 align-middle text-right font-mono text-[11px]">
                    {row.isCustom ? (
                      <span className="text-emerald-700 font-semibold">Custom</span>
                    ) : (
                      <span className="text-[#71717A]">Default</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3.5 bg-[#FAFAFA] border-t border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-[#52525B]">
            {hasUnsavedChanges
              ? 'Unsaved white-label edits pending — click Apply Naming Table to push live.'
              : 'All 13 naming slots are synchronized across ERP modules & cloud config.'}
          </p>
          <button
            type="submit"
            data-testid="apply-naming-table-btn"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            Apply Naming Table Live
          </button>
        </div>
      </form>

      {/* Reseller Client Deployment Registry Table */}
      <div className="rounded-lg bg-white border border-[#E4E4E7] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#09090B]">
              Reseller Client Registry ({profiles.length} Saved Deployments)
            </h3>
            <p className="text-[11px] text-[#71717A] mt-0.5">
              Store each buyer&apos;s custom brand naming table, switch between client instances in 1
              click, or export JSON white-label bundles.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSaveClientProfile}
          className="px-5 py-3.5 bg-[#FAFAFA] border-b border-[#E4E4E7] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs"
        >
          <div>
            <label htmlFor="reseller-client-code" className="block text-[11px] font-medium text-[#3F3F46] mb-1">
              Client License Code
            </label>
            <input
              id="reseller-client-code"
              data-testid="reseller-client-code-input"
              type="text"
              value={clientCode}
              onChange={(e) => setClientCode(e.target.value.toUpperCase())}
              placeholder={`CLT-${profiles.length + 101}`}
              className="w-full px-2.5 py-1.5 rounded bg-white border border-[#D4D4D8] font-mono text-xs text-[#09090B] focus:outline-none focus:border-[#09090B]"
            />
          </div>
          <div>
            <label htmlFor="reseller-license-tier" className="block text-[11px] font-medium text-[#3F3F46] mb-1">
              License Tier
            </label>
            <select
              id="reseller-license-tier"
              value={licenseTier}
              onChange={(e) =>
                setLicenseTier(e.target.value as ClientResellerProfile['licenseTier'])
              }
              className="w-full px-2.5 py-1.5 rounded bg-white border border-[#D4D4D8] text-xs text-[#09090B] focus:outline-none focus:border-[#09090B]"
            >
              <option value="Standard">Standard Single-Property</option>
              <option value="Enterprise">Enterprise Hotel + Banquet</option>
              <option value="Multi-Property">Multi-Property Chain</option>
            </select>
          </div>
          <div>
            <label htmlFor="reseller-license-status" className="block text-[11px] font-medium text-[#3F3F46] mb-1">
              Deployment Status
            </label>
            <select
              id="reseller-license-status"
              value={licenseStatus}
              onChange={(e) => setLicenseStatus(e.target.value as ClientResellerProfile['status'])}
              className="w-full px-2.5 py-1.5 rounded bg-white border border-[#D4D4D8] text-xs text-[#09090B] focus:outline-none focus:border-[#09090B]"
            >
              <option value="Active License">Active License</option>
              <option value="Staging / Demo">Staging / Demo</option>
              <option value="Delivered">Delivered</option>
            </select>
          </div>
          <button
            type="submit"
            data-testid="save-client-profile-btn"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Current Brand to Registry
          </button>
        </form>

        {profiles.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#71717A]">
            No client deployments saved yet. Customize the naming table above and click{' '}
            <strong className="text-[#09090B]">Save Current Brand to Registry</strong> to archive
            your first white-label buyer.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E4E4E7] text-[10px] font-semibold uppercase tracking-[0.06em] text-[#71717A]">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Client Property &amp; Software Brand</th>
                  <th className="py-2.5 px-4">Primary Outlet &amp; Prefix</th>
                  <th className="py-2.5 px-4">License &amp; Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {profiles.map((p) => (
                  <tr key={p.id} className="hover:bg-[#FAFAFA]">
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#09090B]">
                      {p.clientCode}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-[#09090B]">{p.naming.hotelName}</p>
                      <p className="text-[11px] text-[#71717A]">
                        {p.naming.softwareName} · {p.city}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-[#52525B]">
                      <p>{p.naming.primaryOutletName}</p>
                      <p className="font-mono text-[10px] text-[#71717A]">
                        {p.naming.invoicePrefix} · {p.updatedAt}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-[11px]">
                      <p className="font-medium text-[#09090B]">{p.licenseTier}</p>
                      <p className="text-emerald-700">{p.status}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleLoadProfile(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-medium"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportProfileJson(p)}
                          aria-label={`Export ${p.naming.hotelName} JSON`}
                          className="p-1.5 rounded border border-[#D4D4D8] text-[#52525B] hover:text-[#09090B] hover:border-[#09090B]"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProfile(p.id)}
                          aria-label={`Remove ${p.naming.hotelName}`}
                          className="p-1.5 rounded border border-[#D4D4D8] text-[#52525B] hover:text-rose-700 hover:border-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
