import { useState } from 'react';
import {
  Award,
  Building2,
  CheckCircle2,
  Cpu,
  CreditCard,
  Fingerprint,
  Lock,
} from 'lucide-react';
import { useSecurityStore } from '../../store/useSecurityStore';
import { LockableFeatureKey } from '../../utils/featurePaywallEngine';
import { StaffIdVerificationHub } from './StaffIdVerificationHub';
import { ModulePaywallGate } from './ModulePaywallGate';
import {
  ChainCrsPanel,
  HardwareBridgePanel,
  LoyaltyLifecyclePanel,
  PaymentGatewayPanel,
} from './EnterpriseFeaturePanels';

interface EnterpriseExpansionSuiteProps {
  onOpenDeveloperMode?: () => void;
}

type ExpansionTabId =
  | 'chain_crs'
  | 'payment_gateway'
  | 'staff_id_payroll'
  | 'loyalty_lifecycle'
  | 'hardware_bridge';

const EXPANSION_TABS: {
  id: ExpansionTabId;
  label: string;
  short: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'chain_crs', label: '1. Chain & CRS', short: 'Chain & CRS', icon: Building2 },
  { id: 'payment_gateway', label: '2. Payment Gateway', short: 'Payments', icon: CreditCard },
  { id: 'staff_id_payroll', label: '3. Staff ID & Payroll', short: 'Staff ID', icon: Fingerprint },
  { id: 'loyalty_lifecycle', label: '5. Loyalty & Lifecycle', short: 'Loyalty CRM', icon: Award },
  { id: 'hardware_bridge', label: '6. RFID / EPABX / Barcode', short: 'Hardware Bridge', icon: Cpu },
];

export function EnterpriseExpansionSuite({ onOpenDeveloperMode }: EnterpriseExpansionSuiteProps) {
  const { checkFeatureAccess, refreshEntitlements } = useSecurityStore();

  const [activeTab, setActiveTab] = useState<ExpansionTabId>('chain_crs');
  const [banner, setBanner] = useState<string | null>(null);

  const notify = (msg: string) => {
    setBanner(msg);
    window.setTimeout(() => setBanner(null), 4200);
  };

  const activeAccess = checkFeatureAccess(activeTab as LockableFeatureKey);

  return (
    <div data-testid="enterprise-expansion-suite" className="space-y-4">
      <div className="bg-white border border-[#E4E4E7] p-2 flex flex-wrap items-center gap-1.5">
        {EXPANSION_TABS.map((t) => {
          const Icon = t.icon;
          const access = checkFeatureAccess(t.id);
          const isSelected = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`expansion-tab-${t.id}`}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                isSelected
                  ? 'bg-[#09090B] text-white'
                  : 'bg-[#FAFAFA] text-[#3F3F46] hover:bg-[#F4F4F5] hover:text-[#09090B]'
              }`}
            >
              {access.allowed ? (
                <Icon className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {banner && (
        <div
          role="status"
          data-testid="enterprise-expansion-toast"
          className="p-3 bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{banner}</span>
        </div>
      )}

      {!activeAccess.allowed ? (
        <ModulePaywallGate
          featureKey={activeTab}
          onUnlocked={() => void refreshEntitlements()}
          onOpenDeveloperMode={onOpenDeveloperMode}
        />
      ) : (
        <>
          {activeTab === 'chain_crs' && <ChainCrsPanel onNotify={notify} />}
          {activeTab === 'payment_gateway' && <PaymentGatewayPanel onNotify={notify} />}
          {activeTab === 'staff_id_payroll' && <StaffIdVerificationHub />}
          {activeTab === 'loyalty_lifecycle' && <LoyaltyLifecyclePanel onNotify={notify} />}
          {activeTab === 'hardware_bridge' && <HardwareBridgePanel onNotify={notify} />}
        </>
      )}
    </div>
  );
}
