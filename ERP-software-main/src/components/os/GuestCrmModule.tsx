import React, { useMemo, useState } from 'react';
import {
  Award,
  Briefcase,
  CheckCircle2,
  MessageCircle,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  CorporateAccount,
  GuestVipTier,
  IdProofType,
  Salutation,
} from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import { formatINR } from '../../utils/hotelLogic';
import {
  CitizenCategory,
  INTERNATIONAL_COUNTRIES,
  maskDocumentNumber,
  verifyGuestIdentity,
} from '../../utils/kycVerificationEngine';

export function GuestCrmModule() {
  const { state, upsertGuestProfile, addCorporateAccount, openWhatsAppModal } = useAurestaStore();

  const [tab, setTab] = useState<'guests' | 'corporate'>('guests');
  const [search, setSearch] = useState('');
  const [vipFilter, setVipFilter] = useState<'All' | GuestVipTier>('All');
  const [toast, setToast] = useState<string | null>(null);

  // Add Guest Profile state
  const [gSalutation, setGSalutation] = useState<Salutation>('Mr.');
  const [gName, setGName] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gEmail, setGEmail] = useState('');
  const [gCitizenType, setGCitizenType] = useState<CitizenCategory>('indian');
  const [gCountryCode, setGCountryCode] = useState('USA');
  const [gIdType, setGIdType] = useState<IdProofType>('Aadhaar Card');
  const [gIdNum, setGIdNum] = useState('');
  const [gIdError, setGIdError] = useState<string | null>(null);
  const [gVip, setGVip] = useState<GuestVipTier>('Gold');
  const [gCompany, setGCompany] = useState('');
  const [gGstin, setGGstin] = useState('');
  const [gPrefs, setGPrefs] = useState('');

  // Add Corporate Account state
  const [cName, setCName] = useState('');
  const [cType, setCType] = useState<CorporateAccount['accountType']>('Corporate');
  const [cContact, setCContact] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cGstin, setCGstin] = useState('');
  const [cDiscount, setCDiscount] = useState('12');
  const [cLimit, setCLimit] = useState('250000');

  const filteredGuests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.guestProfiles.filter((g) => {
      if (vipFilter !== 'All' && g.vipTier !== vipFilter) return false;
      if (
        q &&
        !g.fullName.toLowerCase().includes(q) &&
        !g.phone.includes(q) &&
        !(g.companyName?.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      return true;
    });
  }, [state.guestProfiles, search, vipFilter]);

  const handleAddGuest = (e: React.FormEvent) => {
    e.preventDefault();
    setGIdError(null);
    if (!gName.trim() || !gPhone.trim()) return;

    const effectiveDocType: IdProofType = gCitizenType === 'international' ? 'Passport' : gIdType;
    const countryMeta = INTERNATIONAL_COUNTRIES.find((c) => c.code === gCountryCode);
    const effectiveNationality =
      gCitizenType === 'indian' ? 'Indian' : countryMeta?.name ?? 'Foreign National';
    const effectiveIso = gCitizenType === 'indian' ? 'IND' : gCountryCode;

    let safeMaskedId = 'Pending Verification';
    if (gIdNum.trim()) {
      if (gCitizenType === 'indian') {
        const check = verifyGuestIdentity({
          citizenType: 'indian',
          guestName: gName.trim(),
          nationality: 'Indian',
          isoCountryCode: 'IND',
          documentType: effectiveDocType,
          documentNumber: gIdNum.trim(),
          businessDate: state.businessDate,
        });
        if (!check.passed) {
          setGIdError(check.blockingErrors[0] ?? 'Invalid Indian ID document number.');
          return;
        }
        safeMaskedId = check.maskedNumber;
      } else {
        const cleaned = gIdNum.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (cleaned.length < 6 || cleaned.length > 12) {
          setGIdError('Foreign Passport number must be 6–12 alphanumeric characters.');
          return;
        }
        safeMaskedId = maskDocumentNumber('Passport', cleaned);
      }
    }

    upsertGuestProfile({
      salutation: gSalutation,
      fullName: gName.trim(),
      phone: gPhone.trim(),
      email: gEmail.trim() || state.propertyConfig.email || 'guest@hotel.local',
      nationality: effectiveNationality,
      citizenType: gCitizenType,
      isoCountryCode: effectiveIso,
      idProofType: effectiveDocType,
      idProofNumber: safeMaskedId,
      vipTier: gVip,
      companyName: gCompany.trim() || undefined,
      companyGstin: gGstin.trim().toUpperCase() || undefined,
      totalStays: 1,
      lifetimeSpend: 0,
      lastVisit: state.businessDate,
      preferences: gPrefs.trim() || 'Recorded via Guest CRM',
    });
    setToast(
      `Saved ${gSalutation} ${gName.trim()} (${gVip}) to Guest CRM · ID Masked (${safeMaskedId})`
    );
    setGName('');
    setGPhone('');
    setGEmail('');
    setGIdNum('');
    setGCompany('');
    setGGstin('');
    setGPrefs('');
  };

  const handleAddCorporate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim() || !cGstin.trim()) return;
    addCorporateAccount({
      companyName: cName.trim(),
      accountType: cType,
      contactPerson: cContact.trim() || 'Travel Desk',
      phone: cPhone.trim() || '+91 98620 00000',
      email: cEmail.trim() || 'desk@company.in',
      gstin: cGstin.trim().toUpperCase(),
      negotiatedDiscountPct: Math.max(0, Number(cDiscount) || 0),
      creditLimit: Math.max(50000, Number(cLimit) || 100000),
      outstandingBalance: 0,
      status: 'Active',
    });
    setToast(`Registered B2B Account: ${cName.trim()} (${cDiscount}% contracted rate)`);
    setCName('');
    setCContact('');
    setCPhone('');
    setCEmail('');
    setCGstin('');
  };

  const handleVipGreeting = (guestName: string, phone: string, vipTier: GuestVipTier) => {
    openWhatsAppModal({
      title: `VIP Concierge Greeting · ${guestName}`,
      recipientName: guestName,
      recipientPhone: phone,
      triggerType: 'CRM VIP Concierge Greeting',
      message: [
        `*${state.propertyConfig.hotelName.toUpperCase()} — ${vipTier.toUpperCase()} CONCIERGE*`,
        `Warm greetings, ${guestName}!`,
        `As a valued ${vipTier} member of ${state.propertyConfig.hotelName} ${state.propertyConfig.city}, you enjoy priority suite upgrades, complimentary airport transfer, and 15% privilege at ${state.propertyConfig.primaryOutletName || 'The Grand Kitchen'}.`,
        `Reply to reserve your upcoming stay or private dining salon directly with zero commission.`,
        `Concierge Desk: ${state.propertyConfig.phone}`,
      ].join('\n'),
    });
  };

  return (
    <div className="space-y-6">
      {/* Software Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">Guest CRM &amp; B2B</h1>
          <span className="font-mono text-xs text-[#71717A] tabular-nums">
            {state.guestProfiles.length} guests · {state.corporateAccounts.length} accounts
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-white p-1 border border-[#E4E4E7]">
          <button
            type="button"
            onClick={() => setTab('guests')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'guests'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Guests ({state.guestProfiles.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('corporate')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'corporate'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            Corporate &amp; TA ({state.corporateAccounts.length})
          </button>
        </div>
      </div>

      {toast && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* TAB 1: GUEST HISTORY DIRECTORY */}
      {tab === 'guests' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search guest name, phone, or company..."
                  aria-label="Search guest profiles"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-[#D4D4D8] text-xs text-[#09090B]"
                />
              </div>
              {(['All', 'Platinum VIP', 'Gold', 'Silver', 'Standard'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setVipFilter(tier)}
                  className={`px-3 py-2 text-xs border ${
                    vipFilter === tier
                      ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                      : 'bg-white text-[#52525B] border-[#E4E4E7]'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {filteredGuests.map((g) => (
                <div
                  key={g.id}
                  className="bg-white border border-[#E4E4E7] p-5 flex flex-wrap items-start justify-between gap-4 text-xs"
                >
                  <div className="space-y-1.5 max-w-xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-serif text-xl text-[#09090B]">
                        {/^(Mr\.|Ms\.|Mrs\.|Dr\.|Prof\.)/i.test(g.fullName) || g.fullName.includes('&')
                          ? g.fullName
                          : `${g.salutation} ${g.fullName}`}
                      </h4>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FAFAFA] border border-[#09090B]/45 text-[10px] text-[#09090B] uppercase tracking-wider">
                        <Award className="w-3 h-3" />
                        {g.vipTier}
                      </span>
                    </div>
                    <p className="text-[#52525B] font-mono">
                      {g.phone} · {g.email} · {g.idProofType}: {g.idProofNumber}
                    </p>
                    {g.companyName && (
                      <p className="text-emerald-800/90">
                        {g.companyName}
                        {g.companyGstin ? ` · GSTIN: ${g.companyGstin}` : ''}
                      </p>
                    )}
                    <p className="text-[#52525B] italic">Preferences: {g.preferences}</p>
                  </div>

                  <div className="text-right space-y-2 shrink-0 tabular-nums">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                        Lifetime Spend ({g.totalStays} Stays)
                      </p>
                      <p className="font-mono text-lg font-semibold text-[#09090B]">
                        {formatINR(g.lifetimeSpend)}
                      </p>
                      <p className="text-[10px] text-[#71717A]">Last Visit: {g.lastVisit}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleVipGreeting(g.fullName, g.phone, g.vipTier)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#09090B]/45 text-[#09090B] hover:bg-[#09090B] hover:text-white text-[11px] font-semibold uppercase tracking-wider"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp VIP
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add Guest Profile Form */}
          <form
            onSubmit={handleAddGuest}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B] flex items-center gap-2">
              <UserPlus className="w-3.5 h-3.5" />
              Add Guest Profile to CRM
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[#52525B] mb-1">Title</label>
                <select
                  value={gSalutation}
                  onChange={(e) => setGSalutation(e.target.value as Salutation)}
                  className="w-full px-2 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  <option value="Mr.">Mr.</option>
                  <option value="Ms.">Ms.</option>
                  <option value="Mrs.">Mrs.</option>
                  <option value="Dr.">Dr.</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[#52525B] mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={gName}
                  onChange={(e) => setGName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#52525B] mb-1">Phone *</label>
                <input
                  type="tel"
                  required
                  value={gPhone}
                  onChange={(e) => setGPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">VIP Tier</label>
                <select
                  value={gVip}
                  onChange={(e) => setGVip(e.target.value as GuestVipTier)}
                  className="w-full px-2 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  <option value="Standard">Standard</option>
                  <option value="Silver">Silver</option>
                  <option value="Gold">Gold</option>
                  <option value="Platinum VIP">Platinum VIP</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Email</label>
              <input
                type="email"
                value={gEmail}
                onChange={(e) => setGEmail(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#52525B] mb-1">Guest Citizenship</label>
                <select
                  aria-label="CRM Guest Citizenship"
                  value={gCitizenType}
                  onChange={(e) => {
                    const next = e.target.value as CitizenCategory;
                    setGCitizenType(next);
                    if (next === 'international') setGIdType('Passport');
                    setGIdError(null);
                  }}
                  className="w-full px-2 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  <option value="indian">Indian Citizen</option>
                  <option value="international">International Guest</option>
                </select>
              </div>
              {gCitizenType === 'international' ? (
                <div>
                  <label className="block text-[#52525B] mb-1">Country</label>
                  <select
                    aria-label="CRM Guest Country"
                    value={gCountryCode}
                    onChange={(e) => setGCountryCode(e.target.value)}
                    className="w-full px-2 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  >
                    {INTERNATIONAL_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[#52525B] mb-1">ID Proof</label>
                  <select
                    value={gIdType}
                    onChange={(e) => {
                      setGIdType(e.target.value as IdProofType);
                      setGIdError(null);
                    }}
                    className="w-full px-2 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  >
                    <option value="Aadhaar Card">Aadhaar</option>
                    <option value="PAN Card">PAN</option>
                    <option value="Passport">Indian Passport</option>
                    <option value="Driving License">Driving License</option>
                    <option value="Voter ID">Voter ID</option>
                  </select>
                </div>
              )}
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">
                {gCitizenType === 'international'
                  ? 'Passport Number (Auto-Masked)'
                  : 'ID Number (Validated & Auto-Masked)'}
              </label>
              <input
                type="text"
                placeholder={
                  gCitizenType === 'international'
                    ? 'Passport No. (full FRRO check at check-in)'
                    : 'Validated & saved masked only'
                }
                value={gIdNum}
                onChange={(e) => {
                  setGIdNum(e.target.value);
                  setGIdError(null);
                }}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
              />
              {gIdError && <p className="mt-1 text-[11px] text-rose-700">{gIdError}</p>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#52525B] mb-1">Company</label>
                <input
                  type="text"
                  value={gCompany}
                  onChange={(e) => setGCompany(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">GSTIN</label>
                <input
                  type="text"
                  value={gGstin}
                  onChange={(e) => setGGstin(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono uppercase"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Stay Preferences</label>
              <input
                type="text"
                placeholder="Pillow choice, dietary notes, suite floor..."
                value={gPrefs}
                onChange={(e) => setGPrefs(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Save Guest Profile
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: CORPORATE & TRAVEL AGENT ACCOUNTS */}
      {tab === 'corporate' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            {state.corporateAccounts.map((acc) => {
              const utilPct = Math.min(
                100,
                Math.round((acc.outstandingBalance / Math.max(1, acc.creditLimit)) * 100)
              );
              return (
                <div
                  key={acc.id}
                  className="bg-white border border-[#E4E4E7] p-5 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]">
                          {acc.accountType}
                        </span>
                        <span className="text-emerald-700 text-[10px] uppercase">
                          {acc.status}
                        </span>
                      </div>
                      <h4 className="font-serif text-xl text-[#09090B] mt-1">{acc.companyName}</h4>
                      <p className="text-[#52525B] mt-0.5">
                        {acc.contactPerson} · {acc.phone} · {acc.email}
                      </p>
                      <p className="font-mono text-[11px] text-emerald-800 mt-1">
                        GSTIN: {acc.gstin}
                      </p>
                    </div>

                    <div className="text-right tabular-nums">
                      <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                        Negotiated Contract Rate
                      </p>
                      <p className="font-mono text-lg font-semibold text-[#09090B]">
                        {acc.negotiatedDiscountPct}% OFF BAR
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E4E4E7] space-y-1.5">
                    <div className="flex justify-between text-[11px] tabular-nums">
                      <span className="text-[#52525B]">
                        Outstanding AR: <strong className="text-[#09090B]">{formatINR(acc.outstandingBalance)}</strong>
                      </span>
                      <span className="text-[#52525B]">
                        Credit Limit: {formatINR(acc.creditLimit)} ({utilPct}% used)
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#FAFAFA] overflow-hidden">
                      <div
                        className="h-full bg-[#09090B]"
                        style={{ width: `${Math.max(4, utilPct)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleAddCorporate}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B]">
              Add Corporate / Travel Agent Account
            </p>
            <div>
              <label className="block text-[#52525B] mb-1">Organization Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Tripura Power Corp Ltd."
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Account Segment</label>
              <select
                value={cType}
                onChange={(e) => setCType(e.target.value as CorporateAccount['accountType'])}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              >
                <option value="Corporate">Corporate</option>
                <option value="Travel Agent">Travel Agent</option>
                <option value="Government / PSU">Government / PSU</option>
              </select>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Contact Person</label>
              <input
                type="text"
                value={cContact}
                onChange={(e) => setCContact(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#52525B] mb-1">Phone</label>
                <input
                  type="tel"
                  value={cPhone}
                  onChange={(e) => setCPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Email</label>
                <input
                  type="email"
                  value={cEmail}
                  onChange={(e) => setCEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Corporate GSTIN *</label>
              <input
                type="text"
                required
                placeholder="16AABCT0001K1Z2"
                value={cGstin}
                onChange={(e) => setCGstin(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono uppercase"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#52525B] mb-1">Discount %</label>
                <input
                  type="number"
                  value={cDiscount}
                  onChange={(e) => setCDiscount(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Credit Limit ₹</label>
                <input
                  type="number"
                  value={cLimit}
                  onChange={(e) => setCLimit(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              data-testid="add-corporate-btn"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Create Corporate Account
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
