import { useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import { AurestaProvider } from '../../store/useAurestaStore';
import { LockableFeatureKey } from '../../utils/featurePaywallEngine';
import { RoomRackPMS } from './RoomRackPMS';
import { HousekeepingModule } from './HousekeepingModule';
import { ChannelManager } from './ChannelManager';
import { RestaurantPosKds } from './RestaurantPosKds';
import { QrConciergeHub } from './QrConciergeHub';
import { BanquetManager } from './BanquetManager';
import { GuestCrmModule } from './GuestCrmModule';
import { NightAuditFinance } from './NightAuditFinance';
import { MaterialsProcurement } from './MaterialsProcurement';
import { WhatsAppHub } from './WhatsAppHub';
import { StaffIdVerificationHub } from './StaffIdVerificationHub';
import {
  ChainCrsPanel,
  HardwareBridgePanel,
  LoyaltyLifecyclePanel,
  PaymentGatewayPanel,
} from './EnterpriseFeaturePanels';
import { AiCopilotWorkspace } from './AiCopilotWorkspace';

interface LockedModuleExactDemoProps {
  featureKey: LockableFeatureKey;
  hotelName?: string;
}

/**
 * Renders the exact unlocked workspace component for any locked subscription service
 * inside an isolated in-memory AurestaProvider sandbox (zero mutation of live hotel records).
 */
export function LockedModuleExactDemo({ featureKey, hotelName }: LockedModuleExactDemoProps) {
  const [resetNonce, setResetNonce] = useState(0);
  const [demoToast, setDemoToast] = useState<string | null>(null);

  const notifyDemo = (msg: string) => {
    setDemoToast(msg);
    window.setTimeout(() => setDemoToast((curr) => (curr === msg ? null : curr)), 3600);
  };

  const renderExactModule = () => {
    switch (featureKey) {
      case 'rooms':
        return <RoomRackPMS />;
      case 'housekeeping':
        return <HousekeepingModule />;
      case 'channels':
        return <ChannelManager />;
      case 'pos':
        return <RestaurantPosKds />;
      case 'concierge':
        return <QrConciergeHub onNavigateModule={() => {}} />;
      case 'banquet':
        return <BanquetManager />;
      case 'crm':
        return <GuestCrmModule />;
      case 'finance':
        return <NightAuditFinance />;
      case 'inventory':
        return <MaterialsProcurement />;
      case 'whatsapp':
        return <WhatsAppHub />;
      case 'chain_crs':
        return <ChainCrsPanel demoMode onNotify={notifyDemo} />;
      case 'payment_gateway':
        return <PaymentGatewayPanel demoMode onNotify={notifyDemo} />;
      case 'staff_id_payroll':
        return <StaffIdVerificationHub demoMode />;
      case 'loyalty_lifecycle':
        return <LoyaltyLifecyclePanel onNotify={notifyDemo} />;
      case 'hardware_bridge':
        return <HardwareBridgePanel onNotify={notifyDemo} />;
      case 'ai_copilot':
        return <AiCopilotWorkspace demoMode />;
    }
  };

  return (
    <div data-testid={`exact-module-demo-${featureKey}`} className="space-y-3">
      <div className="px-3.5 py-2 rounded-xl bg-amber-50/90 border border-amber-300/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950">
        <span>
          <strong>Live Sample Hotel Demo</strong> — interactive sandbox (resets anytime).
        </span>
        <button
          type="button"
          data-testid="reset-exact-demo-btn"
          onClick={() => setResetNonce((n) => n + 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 hover:border-[#09090B] font-medium shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          Reset Sample Data
        </button>
      </div>

      {demoToast && (
        <div
          role="status"
          className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 flex items-center gap-2"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{demoToast}</span>
        </div>
      )}

      <div className="rounded-2xl border border-[#D4D4D8] bg-[#F4F4F5] p-3 sm:p-5 max-h-[760px] overflow-y-auto shadow-inner">
        <AurestaProvider
          key={`${featureKey}-${resetNonce}`}
          demoSandbox
          demoHotelName={hotelName}
        >
          {renderExactModule()}
        </AurestaProvider>
      </div>
    </div>
  );
}
