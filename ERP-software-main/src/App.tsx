import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft, Lock, Monitor, ShieldAlert } from 'lucide-react';
import { AurestaProvider, useAurestaStore } from './store/useAurestaStore';
import { SecurityProvider, useSecurityStore } from './store/useSecurityStore';
import { AurestaOS } from './components/AurestaOS';
import { OSModule } from './types/hotel';
import { WhatsAppModal } from './components/WhatsAppModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { LowRamProfile } from './utils/lowEndPcAppEngine';

const QrRoomServicePortal = lazy(() =>
  import('./components/guest/QrRoomServicePortal').then((m) => ({ default: m.QrRoomServicePortal }))
);
const DirectBookingEngine = lazy(() =>
  import('./components/guest/DirectBookingEngine').then((m) => ({ default: m.DirectBookingEngine }))
);
const DeveloperModeVault = lazy(() =>
  import('./components/dev/DeveloperModeVault').then((m) => ({ default: m.DeveloperModeVault }))
);
const AuthorConsoleModal = lazy(() =>
  import('./components/os/AuthorConsoleModal').then((m) => ({ default: m.AuthorConsoleModal }))
);

const VALID_MODULES: OSModule[] = [
  'dashboard',
  'rooms',
  'housekeeping',
  'channels',
  'pos',
  'concierge',
  'banquet',
  'crm',
  'finance',
  'inventory',
  'whatsapp',
  'enterprise',
  'settings',
];

function parseInitialRoute(): {
  mode: 'os' | 'pc' | 'room-qr' | 'booking' | 'dev';
  module: OSModule;
  roomNumber: string;
  pcHotelId: string;
  pcKey: string;
} {
  if (typeof window === 'undefined') {
    return { mode: 'os', module: 'dashboard', roomNumber: '101', pcHotelId: '', pcKey: '' };
  }
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash || '';

  if (params.get('mode') === 'dev') {
    return { mode: 'dev', module: 'dashboard', roomNumber: '101', pcHotelId: '', pcKey: '' };
  }
  if (params.get('mode') === 'pc') {
    const modParam = params.get('module') as OSModule | null;
    const resolvedModule =
      modParam && VALID_MODULES.includes(modParam) ? modParam : 'dashboard';
    return {
      mode: 'pc',
      module: resolvedModule,
      roomNumber: '101',
      pcHotelId: params.get('hotelId') || '',
      pcKey: params.get('pcKey') || '',
    };
  }
  if (params.get('mode') === 'booking') {
    return { mode: 'booking', module: 'dashboard', roomNumber: '101', pcHotelId: '', pcKey: '' };
  }

  const roomParam = params.get('room');
  if (roomParam) {
    return { mode: 'room-qr', module: 'concierge', roomNumber: roomParam, pcHotelId: '', pcKey: '' };
  }
  const hashRoomMatch = hash.match(/^#room\/([A-Za-z0-9-]+)$/);
  if (hashRoomMatch) {
    return {
      mode: 'room-qr',
      module: 'concierge',
      roomNumber: hashRoomMatch[1],
      pcHotelId: '',
      pcKey: '',
    };
  }

  const modParam = params.get('module') as OSModule | null;
  if (modParam && VALID_MODULES.includes(modParam)) {
    return { mode: 'os', module: modParam, roomNumber: '101', pcHotelId: '', pcKey: '' };
  }

  return { mode: 'os', module: 'dashboard', roomNumber: '101', pcHotelId: '', pcKey: '' };
}

function AurestaErpShell() {
  const { state } = useAurestaStore();
  const { openAuthorConsole, refreshEntitlements, hotelEntitlements } = useSecurityStore();
  const initial = parseInitialRoute();
  const [mode, setMode] = useState<'os' | 'pc' | 'room-qr' | 'booking' | 'dev'>(initial.mode);
  const [osModule, setOsModule] = useState<OSModule>(initial.module);
  const [qrRoomNumber, setQrRoomNumber] = useState<string>(initial.roomNumber);
  const [pcGrantCheck, setPcGrantCheck] = useState<{
    status: 'idle' | 'checking' | 'granted' | 'denied';
    profile: LowRamProfile;
    error?: string;
  }>({
    status: initial.mode === 'pc' ? 'checking' : 'idle',
    profile: 'ultra_light_2gb',
  });

  useEffect(() => {
    if (mode !== 'pc') {
      setPcGrantCheck((prev) => (prev.status === 'idle' ? prev : { ...prev, status: 'idle' }));
      return;
    }
    let cancelled = false;
    const verifyPcAccess = async () => {
      if (initial.pcHotelId && initial.pcKey) {
        try {
          const qs = new URLSearchParams({
            hotelId: initial.pcHotelId,
            pcKey: initial.pcKey,
          });
          const res = await fetch(`/api/pc-app/verify-grant?${qs.toString()}`, {
            cache: 'no-store',
          });
          const data = (await res.json()) as {
            valid?: boolean;
            lowRamProfile?: LowRamProfile;
            error?: string;
          };
          if (cancelled) return;
          if (res.ok && data.valid) {
            setPcGrantCheck({
              status: 'granted',
              profile: data.lowRamProfile || 'ultra_light_2gb',
            });
            return;
          }
          setPcGrantCheck({
            status: 'denied',
            profile: 'ultra_light_2gb',
            error:
              data.error ||
              'Developer access is required before this Low-End PC app can run for this hotel.',
          });
          return;
        } catch {
          if (cancelled) return;
          if (hotelEntitlements?.pcDeployment?.granted) {
            setPcGrantCheck({
              status: 'granted',
              profile: hotelEntitlements.pcDeployment.lowRamProfile || 'ultra_light_2gb',
            });
            return;
          }
          setPcGrantCheck({
            status: 'denied',
            profile: 'ultra_light_2gb',
            error: 'Offline launch blocked until Developer PC deployment access is verified online.',
          });
          return;
        }
      }

      if (hotelEntitlements?.pcDeployment?.granted) {
        setPcGrantCheck({
          status: 'granted',
          profile: hotelEntitlements.pcDeployment.lowRamProfile || 'ultra_light_2gb',
        });
      } else {
        setPcGrantCheck({
          status: 'denied',
          profile: 'ultra_light_2gb',
          error:
            'Low-End PC Application delivery is locked. Only the Developer can grant access to this hotel.',
        });
      }
    };
    void verifyPcAccess();
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    initial.pcHotelId,
    initial.pcKey,
    hotelEntitlements?.pcDeployment?.granted,
    hotelEntitlements?.pcDeployment?.lowRamProfile,
  ]);

  // Sync document title dynamically with the configured white-label software & hotel name
  useEffect(() => {
    const hotelName = state.propertyConfig.hotelName.trim() || 'Grand Heritage Hotel';
    const softwareName = state.propertyConfig.softwareName?.trim() || 'HotelOS Enterprise';
    document.title =
      mode === 'dev'
        ? `Developer Mode Vault | ${softwareName}`
        : mode === 'room-qr'
          ? `Room ${qrRoomNumber} In-Room Concierge | ${hotelName}`
          : mode === 'booking'
            ? `Direct Booking | ${hotelName}`
            : `${softwareName} — ${hotelName}`;
  }, [state.propertyConfig.hotelName, state.propertyConfig.softwareName, mode, qrRoomNumber]);

  // Listen to hash changes for QR room preview deep links
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash || '';
      const hashRoomMatch = hash.match(/^#room\/([A-Za-z0-9-]+)$/);
      if (hashRoomMatch) {
        setQrRoomNumber(hashRoomMatch[1]);
        setMode('room-qr');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Hidden Author Security & Software Analysis Console shortcut (Ctrl+Shift+Alt+D)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        openAuthorConsole();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [openAuthorConsole]);

  const switchToMode = (
    nextMode: 'os' | 'pc' | 'room-qr' | 'booking' | 'dev',
    targetModule?: OSModule
  ) => {
    if (targetModule) setOsModule(targetModule);
    setMode(nextMode);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (nextMode === 'os') {
        url.searchParams.delete('room');
        url.searchParams.delete('mode');
        url.searchParams.delete('hotelId');
        url.searchParams.delete('pcKey');
        url.hash = '';
        window.history.replaceState({}, '', url.pathname + url.search);
      } else if (nextMode === 'booking' || nextMode === 'dev') {
        url.searchParams.set('mode', nextMode);
        url.searchParams.delete('room');
        url.searchParams.delete('hotelId');
        url.searchParams.delete('pcKey');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F4F5] text-[#09090B]">
      {mode === 'dev' ? (
        <Suspense
          fallback={
            <div className="min-h-dvh flex items-center justify-center text-xs text-[#52525B]">
              Loading Developer Vault…
            </div>
          }
        >
          <DeveloperModeVault
            onExitToErp={() => {
              void refreshEntitlements();
              switchToMode('os', 'dashboard');
            }}
          />
        </Suspense>
      ) : mode === 'room-qr' ? (
        <Suspense
          fallback={
            <div className="min-h-dvh flex items-center justify-center bg-[#08080A] text-xs text-[#E6CA7E]">
              Opening Suite Concierge…
            </div>
          }
        >
          <QrRoomServicePortal
            initialRoomNumber={qrRoomNumber}
            onExitToWebsite={() => switchToMode('os', 'concierge')}
            onOpenErpDesk={() => switchToMode('os', 'concierge')}
          />
        </Suspense>
      ) : mode === 'booking' ? (
        <Suspense
          fallback={
            <div className="min-h-dvh flex items-center justify-center text-xs text-[#52525B]">
              Loading Direct Booking Engine…
            </div>
          }
        >
          <DirectBookingEngine onBackToErp={() => switchToMode('os', 'rooms')} />
        </Suspense>
      ) : mode === 'pc' && pcGrantCheck.status === 'checking' ? (
        <div className="min-h-dvh flex items-center justify-center p-6 bg-[#F4F4F5] text-[#09090B]">
          <div className="bg-white border border-[#D4D4D8] rounded-lg p-6 max-w-sm w-full text-center space-y-2 text-xs">
            <Monitor className="w-6 h-6 mx-auto text-[#09090B] animate-pulse" />
            <p className="font-semibold text-sm">Verifying Developer PC Access…</p>
            <p className="text-[#52525B]">
              Confirming active Low-End PC deployment approval for this hotel property.
            </p>
          </div>
        </div>
      ) : mode === 'pc' && pcGrantCheck.status === 'denied' ? (
        <div
          data-testid="pc-app-access-blocked"
          className="min-h-dvh flex items-center justify-center p-4 sm:p-6 bg-[#F4F4F5] text-[#09090B]"
        >
          <div className="bg-white border border-[#09090B]/20 rounded-xl shadow-lg max-w-md w-full overflow-hidden">
            <div className="bg-[#09090B] text-white px-5 py-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-amber-400">
                  Developer-Gated PC Deployment
                </p>
                <h1 className="text-base font-semibold">Low-End PC Application Locked</h1>
              </div>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-[#27272A] leading-relaxed">
                {pcGrantCheck.error ||
                  'Only the Developer can grant access to deliver and run the Low-End PC Application for a hotel.'}
              </p>
              <div className="p-3 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] flex items-start gap-2.5 text-[11px] text-[#52525B]">
                <Lock className="w-4 h-4 text-[#09090B] shrink-0 mt-0.5" />
                <span>
                  Ask your Developer to enable <strong>Grant PC App Access</strong> for your
                  Hotel ID in Developer Mode Vault, then re-download the launcher.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  data-testid="pc-blocked-standard-btn"
                  onClick={() => switchToMode('os', 'dashboard')}
                  className="flex-1 py-2 px-3 rounded-lg bg-[#09090B] text-white font-semibold hover:bg-[#27272A] inline-flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Standard Web Access
                </button>
                <button
                  type="button"
                  data-testid="pc-blocked-dev-btn"
                  onClick={() => switchToMode('dev')}
                  className="py-2 px-3 rounded-lg border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] font-medium"
                >
                  Developer Mode
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <AurestaOS
          activeModule={osModule}
          onSelectModule={setOsModule}
          onSwitchToGuest={() => switchToMode('booking')}
          onOpenRoomQr={(roomNum) => {
            setQrRoomNumber(roomNum);
            switchToMode('room-qr');
          }}
          onOpenDirectBooking={() => switchToMode('booking')}
          onOpenDeveloperMode={() => switchToMode('dev')}
          lowEndPcMode={mode === 'pc' && pcGrantCheck.status === 'granted'}
          pcProfile={pcGrantCheck.profile}
          onExitPcMode={() => switchToMode('os', osModule)}
        />
      )}

      {/* Global Interactive WhatsApp Dispatch Preview Modal */}
      <WhatsAppModal />

      {/* Hidden Author Security & Software Analysis Console (triple-click Author or Ctrl+Shift+Alt+D) */}
      <Suspense fallback={null}>
        <AuthorConsoleModal />
      </Suspense>

      {/* Global Offline & Auto-Sync Recovery Indicator */}
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AurestaProvider>
        <SecurityProvider>
          <AurestaErpShell />
        </SecurityProvider>
      </AurestaProvider>
    </ErrorBoundary>
  );
}
