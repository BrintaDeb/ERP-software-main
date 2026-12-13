import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BedDouble,
  Bell,
  CalendarDays,
  CalendarRange,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Command,
  ExternalLink,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Monitor,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tablet,
  Users,
  UtensilsCrossed,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { OSModule, StaffRole } from '../types/hotel';
import { useAurestaStore } from '../store/useAurestaStore';
import { useSecurityStore } from '../store/useSecurityStore';
import { TEMP_STAGING_ADMIN } from '../lib/securityEngine';
import { canRoleAccessModule, formatINR, ROLE_MODULE_ACCESS } from '../utils/hotelLogic';
import {
  buildOperationalAlertFeed,
  ErpOperationalAlert,
} from '../utils/erpIntelligenceEngine';
import {
  DEFAULT_MODULE_FLAGS,
  isModuleEnabledByLicense,
  ModuleFeatureFlagKey,
} from '../utils/enterpriseUpgradeEngine';
import { AurestaCrest } from './AurestaLogo';
import { CommandDashboard } from './os/CommandDashboard';
import { AdminAuthGate } from './os/AdminAuthGate';
import { ClientHandoverModal } from './os/ClientHandoverModal';
import { PWAInstallButton } from './pwa/PWAInstallButton';

// Statically imported department modules so all ERP workspaces switch instantaneously
// even in 100% offline / airplane-mode / cold LAN PWA sessions without chunk fetch errors.
import { PmsTabId, RoomRackPMS } from './os/RoomRackPMS';
import { HousekeepingModule } from './os/HousekeepingModule';
import { RestaurantPosKds } from './os/RestaurantPosKds';
import { QrConciergeHub } from './os/QrConciergeHub';
import { ChannelManager } from './os/ChannelManager';
import { MaterialsProcurement } from './os/MaterialsProcurement';
import { BanquetManager } from './os/BanquetManager';
import { GuestCrmModule } from './os/GuestCrmModule';
import { NightAuditFinance } from './os/NightAuditFinance';
import { WhatsAppHub } from './os/WhatsAppHub';
import { PropertySetupModule } from './os/PropertySetupModule';
import { EnterpriseHubModule, LICENSE_FLAGS_STORAGE_KEY } from './os/EnterpriseHubModule';
import { ModulePaywallGate } from './os/ModulePaywallGate';
import { SubscriptionPlansView } from './os/SubscriptionPlansView';
import {
  isAlwaysUnlockedFeature,
  mapOsModuleToFeatureKey,
} from '../utils/featurePaywallEngine';
import {
  formatTierDisplayName,
  normalizeSubscriptionTier,
} from '../utils/erpSubscriptionTiers';
import {
  LOW_RAM_PROFILE_SPECS,
  LowRamProfile,
} from '../utils/lowEndPcAppEngine';
import { useLanTerminalSync } from '../hooks/useLanTerminalSync';

interface AurestaOSProps {
  activeModule: OSModule;
  onSelectModule: (mod: OSModule) => void;
  onSwitchToGuest?: () => void;
  onOpenRoomQr?: (roomNumber: string) => void;
  onOpenDirectBooking?: () => void;
  onOpenDeveloperMode?: () => void;
  lowEndPcMode?: boolean;
  pcProfile?: LowRamProfile;
  onExitPcMode?: () => void;
}

interface SidebarModuleItem {
  id: OSModule;
  label: string;
  department: string;
  shortcut: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SIDEBAR_GROUPS: { group: string; items: SidebarModuleItem[] }[] = [
  {
    group: 'Front Desk',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        department: 'Overview',
        shortcut: '1',
        keywords: 'kpi flash overview revenue adr revpar autopilot',
        icon: LayoutDashboard,
      },
      {
        id: 'rooms',
        label: 'Front Office PMS',
        department: 'Front Desk',
        shortcut: '2',
        keywords: 'rooms walkin checkin checkout folio invoice kyc night audit',
        icon: BedDouble,
      },
      {
        id: 'housekeeping',
        label: 'Housekeeping & MEP',
        department: 'Operations',
        shortcut: '3',
        keywords: 'dirty clean maintenance tickets lost found',
        icon: Sparkles,
      },
      {
        id: 'channels',
        label: 'Channel Manager',
        department: 'Distribution',
        shortcut: '4',
        keywords: 'ota makemytrip booking rate plan bar stop sell',
        icon: Globe,
      },
    ],
  },
  {
    group: 'F&B & Guest',
    items: [
      {
        id: 'pos',
        label: 'POS & Kitchen KDS',
        department: 'F&B',
        shortcut: '5',
        keywords: 'restaurant dining tables menu kot order lounge ird',
        icon: UtensilsCrossed,
      },
      {
        id: 'concierge',
        label: 'QR Concierge',
        department: 'In-Room QR',
        shortcut: 'Q',
        keywords: 'qr code in-room dining concierge towels butler tent card',
        icon: QrCode,
      },
      {
        id: 'banquet',
        label: 'Banquet & BEO',
        department: 'Events',
        shortcut: '6',
        keywords: 'wedding hall catering calendar prospectus contract',
        icon: CalendarDays,
      },
      {
        id: 'crm',
        label: 'Guest CRM & B2B',
        department: 'CRM',
        shortcut: '7',
        keywords: 'vip profiles corporate credit company ar',
        icon: Users,
      },
    ],
  },
  {
    group: 'Finance & Stock',
    items: [
      {
        id: 'finance',
        label: 'Night Audit & GST',
        department: 'Accounting',
        shortcut: '8',
        keywords: 'ledger vouchers cashier shift gst gstr tally csv night audit',
        icon: Moon,
      },
      {
        id: 'inventory',
        label: 'Stores & GRN',
        department: 'Procurement',
        shortcut: '9',
        keywords: 'stock purchase order vendors supplier reorder',
        icon: Package,
      },
    ],
  },
  {
    group: 'System',
    items: [
      {
        id: 'whatsapp',
        label: 'WhatsApp Desk',
        department: 'Messaging',
        shortcut: 'W',
        keywords: 'alerts automation receipts daily pnl',
        icon: MessageCircle,
      },
      {
        id: 'enterprise',
        label: 'Enterprise & AI',
        department: 'Enterprise',
        shortcut: 'E',
        keywords: 'chain multi property license flags upi qr thermal ota webhook ai copilot briefing review booking engine',
        icon: Layers,
      },
      {
        id: 'settings',
        label: 'Brand & Settings',
        department: 'White-Label',
        shortcut: '0',
        keywords: 'whitelabel naming brand resell client setup property gstin menu tables rooms staff firebase backup',
        icon: Settings,
      },
    ],
  },
];

const ALL_MODULES: SidebarModuleItem[] = SIDEBAR_GROUPS.flatMap((g) => g.items);

const DENSITY_STORAGE_KEY = 'auresta_erp_density_v1';

interface PaletteOption {
  id: string;
  section:
    | 'Quick Actions'
    | 'ERP Modules'
    | 'Live Rooms'
    | 'Guest CRM & Corporate'
    | 'KYC Vault (Masked)'
    | 'Menu Catalog'
    | 'Banquet & BEO Events'
    | 'GST Invoices & Folios';
  title: string;
  subtitle: string;
  meta?: string;
  onSelect: () => void;
}

export function AurestaOS({
  activeModule,
  onSelectModule,
  onSwitchToGuest,
  onOpenRoomQr,
  onOpenDirectBooking,
  onOpenDeveloperMode,
  lowEndPcMode = false,
  pcProfile = 'ultra_light_2gb',
  onExitPcMode,
}: AurestaOSProps) {
  const [licenseFlags, setLicenseFlags] = useState<Record<ModuleFeatureFlagKey, boolean>>(() => {
    try {
      const raw = localStorage.getItem(LICENSE_FLAGS_STORAGE_KEY);
      if (raw) return { ...DEFAULT_MODULE_FLAGS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { ...DEFAULT_MODULE_FLAGS };
  });
  const {
    state,
    activeOperator,
    kycVaultRecords,
    syncStatus,
    cloudSyncState,
    cloudUser,
    isOnline,
    pendingCloudModules,
    lastCloudLatencyMs,
    remoteSyncBanner,
    dismissRemoteSyncBanner,
    syncNowToCloud,
    applyLanSyncPacket,
  } = useAurestaStore();

  const {
    session,
    isUsingTemporaryDemoAdmin,
    sessionIdleSecondsLeft,
    activeHotel,
    hotelEntitlements,
    checkFeatureAccess,
    refreshEntitlements,
    refreshHotelDirectory,
    lockErpSession,
    signOutErpSession,
  } = useSecurityStore();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [handoverRotatedNotice, setHandoverRotatedNotice] = useState<string | null>(null);
  const [pendingPmsTab, setPendingPmsTab] = useState<PmsTabId>('rack');
  const [pendingFocusRoom, setPendingFocusRoom] = useState<string | null>(null);
  const lanSync = useLanTerminalSync({
    hotelId: activeHotel?.id || session?.hotelId,
    hotelToken: session?.hotelToken,
    isOnline,
    onPacket: applyLanSyncPacket,
  });

  const lastPublishedKotSigRef = useRef<string>('');
  useEffect(() => {
    const topKot = state.kots[0];
    if (!topKot || !session?.hotelToken) return;
    const sig = `${topKot.id}:${topKot.status}:${Boolean(topKot.settled)}:${state.kots.length}`;
    if (!lastPublishedKotSigRef.current) {
      lastPublishedKotSigRef.current = sig;
      return;
    }
    if (lastPublishedKotSigRef.current !== sig) {
      lastPublishedKotSigRef.current = sig;
      void lanSync.publishLanUpdate({
        role: activeModule === 'pos' ? 'Kitchen KDS' : 'Reception PC',
        kind: 'kot_status',
        summary: `${topKot.kotNumber} (${topKot.targetLabel}) -> ${topKot.status}`,
        kot: topKot,
      });
    }
  }, [state.kots, session?.hotelToken, activeModule, lanSync]);
  const [compactDensity, setCompactDensity] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DENSITY_STORAGE_KEY) === 'compact';
    } catch {
      return false;
    }
  });
  const [nightDarkMode, setNightDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('hotelos_night_dark_mode') === '1';
    } catch {
      return false;
    }
  });
  const [tabletTouchMode, setTabletTouchMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('hotelos_tablet_touch_mode') === '1';
    } catch {
      return false;
    }
  });

  const toggleNightDarkMode = () => {
    setNightDarkMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('hotelos_night_dark_mode', next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  const toggleTabletTouchMode = () => {
    setTabletTouchMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('hotelos_tablet_touch_mode', next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };
  const [liveClock, setLiveClock] = useState<string>(() =>
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const quickActionRef = useRef<HTMLDivElement | null>(null);
  const alertsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void refreshHotelDirectory();
    void refreshEntitlements();
  }, [refreshHotelDirectory, refreshEntitlements]);

  useEffect(() => {
    const tick = () =>
      setLiveClock(
        new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      );
    const id = window.setInterval(tick, 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!quickActionOpen && !alertsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (quickActionRef.current && !quickActionRef.current.contains(e.target as Node)) {
        setQuickActionOpen(false);
      }
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) {
        setAlertsOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [quickActionOpen, alertsOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickActionOpen(false);
        setAlertsOpen(false);
        setShortcutsOpen(false);
        setCommandOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        setCommandOpen(false);
        setMobileMenuOpen(false);
        setQuickActionOpen(false);
        setAlertsOpen(false);
        setShortcutsOpen(false);
        setHandoverModalOpen(false);
        return;
      }

      if (!inInput && e.key === '?' && e.shiftKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (!inInput && e.altKey && !e.ctrlKey && !e.metaKey) {
        const keyUpper = e.key.toUpperCase();
        const found = ALL_MODULES.find((m) => m.shortcut === keyUpper);
        if (found) {
          e.preventDefault();
          onSelectModule(found.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelectModule]);

  useEffect(() => {
    if (commandOpen) {
      setPaletteIndex(0);
      window.setTimeout(() => searchInputRef.current?.focus(), 35);
    } else {
      setCommandQuery('');
    }
  }, [commandOpen]);

  const toggleDensity = () => {
    setCompactDensity((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(DENSITY_STORAGE_KEY, next ? 'compact' : 'comfort');
      } catch {
        // ignore storage
      }
      return next;
    });
  };

  const badges = useMemo(() => {
    const pendingKots = state.kots.filter((k) => !k.settled && k.status !== 'served').length;
    const openMaint = state.maintenanceTickets.filter((t) => t.status !== 'Resolved').length;
    const lowStock = state.inventory.filter((i) => i.stock <= i.reorderLevel).length;
    const dirtyRooms = state.rooms.filter((r) => r.status === 'housekeeping').length;
    const openQrRequests = state.conciergeRequests.filter((r) => r.status !== 'Completed').length;
    const activeQrKots = state.kots.filter(
      (k) =>
        !k.settled &&
        k.status !== 'served' &&
        (k.orderSource === 'Room QR' || k.captain === 'Guest QR Order')
    ).length;
    return {
      pos: pendingKots,
      concierge: openQrRequests + activeQrKots,
      housekeeping: openMaint + dirtyRooms + openQrRequests,
      inventory: lowStock,
    } as Partial<Record<OSModule, number>>;
  }, [state.kots, state.maintenanceTickets, state.inventory, state.rooms, state.conciergeRequests]);

  const activeFeatureKey = mapOsModuleToFeatureKey(activeModule);
  const activeFeatureAccess = activeFeatureKey
    ? checkFeatureAccess(activeFeatureKey)
    : { allowed: true, reason: 'unlocked' as const };
  const isPaywallLocked = Boolean(activeFeatureKey && !activeFeatureAccess.allowed);

  const hasAccess =
    canRoleAccessModule(activeOperator.role, activeModule) &&
    isModuleEnabledByLicense(activeModule, licenseFlags);
  const activeMeta = ALL_MODULES.find((m) => m.id === activeModule) ?? ALL_MODULES[0];

  const authorizedRoles = useMemo(
    () =>
      (Object.keys(ROLE_MODULE_ACCESS) as StaffRole[]).filter((role) =>
        ROLE_MODULE_ACCESS[role].includes(activeModule)
      ),
    [activeModule]
  );

  const operationalAlerts = useMemo<ErpOperationalAlert[]>(
    () => buildOperationalAlertFeed(state, kycVaultRecords),
    [state, kycVaultRecords]
  );

  const criticalAlertCount = useMemo(
    () => operationalAlerts.filter((a) => a.severity === 'critical').length,
    [operationalAlerts]
  );

  const handleSelectNav = (mod: OSModule) => {
    onSelectModule(mod);
    setMobileMenuOpen(false);
    setCommandOpen(false);
    setQuickActionOpen(false);
    setAlertsOpen(false);
  };

  const navigateDeep = (opts: {
    module: OSModule;
    roomNumber?: string;
    pmsTab?: PmsTabId;
  }) => {
    if (opts.pmsTab) {
      setPendingPmsTab(opts.pmsTab);
    }
    if (opts.roomNumber) {
      setPendingFocusRoom(opts.roomNumber);
    }
    handleSelectNav(opts.module);
  };

  const quickActions = useMemo(
    () => [
      {
        id: 'qa-walkin',
        label: 'Walk-In Check-In',
        detail: 'Front Office PMS',
        icon: BedDouble,
        run: () => navigateDeep({ module: 'rooms', pmsTab: 'rack' }),
      },
      {
        id: 'qa-tape-chart',
        label: '7-Day Room Tape Chart',
        detail: 'Visual Stay Calendar',
        icon: CalendarRange,
        run: () => navigateDeep({ module: 'rooms', pmsTab: 'tape_chart' }),
      },
      {
        id: 'qa-kot',
        label: 'New Food / IRD KOT',
        detail: 'POS & Kitchen KDS',
        icon: UtensilsCrossed,
        run: () => handleSelectNav('pos'),
      },
      {
        id: 'qa-hk',
        label: 'Housekeeping Task',
        detail: `${badges.housekeeping ?? 0} pending`,
        icon: Sparkles,
        run: () => handleSelectNav('housekeeping'),
      },
      {
        id: 'qa-banquet',
        label: 'New Banquet BEO',
        detail: 'Hall Master Calendar',
        icon: CalendarDays,
        run: () => handleSelectNav('banquet'),
      },
      {
        id: 'qa-audit',
        label: 'Night Audit Closeout',
        detail: `Biz ${state.businessDate}`,
        icon: Moon,
        run: () => handleSelectNav('finance'),
      },
      {
        id: 'qa-admin',
        label: 'Property & Cloud Settings',
        detail: 'Masters, Staff & Sync',
        icon: Settings,
        run: () => handleSelectNav('settings'),
      },
    ],
    [badges.housekeeping, state.businessDate]
  );

  const paletteItems = useMemo<PaletteOption[]>(() => {
    const q = commandQuery.trim().toLowerCase();
    const list: PaletteOption[] = [];

    if (!q || 'tape chart calendar sync cloud firebase push compact shortcuts density'.includes(q)) {
      list.push({
        id: 'act-tape-chart',
        section: 'Quick Actions',
        title: 'Open 7-Day Room Tape Chart',
        subtitle: 'Interactive reservation calendar & pickup',
        meta: 'PMS',
        onSelect: () => navigateDeep({ module: 'rooms', pmsTab: 'tape_chart' }),
      });
      if (cloudUser) {
        list.push({
          id: 'act-sync-now',
          section: 'Quick Actions',
          title: 'Sync to Firebase Now',
          subtitle:
            pendingCloudModules > 0
              ? `${pendingCloudModules} queued module(s)`
              : 'Push live state to cloud',
          meta: 'Cloud',
          onSelect: () => {
            setCommandOpen(false);
            void syncNowToCloud();
          },
        });
      }
      list.push({
        id: 'act-toggle-dark-mode',
        section: 'Quick Actions',
        title: nightDarkMode ? 'Switch to Daylight Glass Theme' : 'Switch to Night-Shift Dark Mode',
        subtitle: 'iOS translucent dark glass for night audit & dim POS counters',
        meta: nightDarkMode ? 'Daylight' : 'Night Shift',
        onSelect: () => {
          toggleNightDarkMode();
          setCommandOpen(false);
        },
      });
      list.push({
        id: 'act-toggle-density',
        section: 'Quick Actions',
        title: compactDensity ? 'Switch to Standard Density' : 'Switch to Compact Table Density',
        subtitle: 'Toggle workspace row density',
        meta: 'View',
        onSelect: () => {
          toggleDensity();
          setCommandOpen(false);
        },
      });
      list.push({
        id: 'act-shortcuts',
        section: 'Quick Actions',
        title: 'View Keyboard Shortcuts',
        subtitle: 'Shift + ? for all desk shortcuts',
        meta: 'Shift+?',
        onSelect: () => {
          setCommandOpen(false);
          setShortcutsOpen(true);
        },
      });
    }

    ALL_MODULES.filter((m) => {
      if (!q) return true;
      return (
        m.label.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        m.keywords.includes(q)
      );
    }).forEach((mod) => {
      const allowed = canRoleAccessModule(activeOperator.role, mod.id);
      const featureKey = mapOsModuleToFeatureKey(mod.id);
      const unlocked = !featureKey || checkFeatureAccess(featureKey).allowed;
      list.push({
        id: `mod-${mod.id}`,
        section: 'ERP Modules',
        title: mod.label,
        subtitle: `${mod.department} · Alt+${mod.shortcut}`,
        meta: !allowed ? 'Role Restricted' : unlocked ? 'Open' : 'Locked Add-On',
        onSelect: () => handleSelectNav(mod.id),
      });
    });

    state.rooms
      .filter((r) => {
        if (!q) return r.status === 'occupied';
        return (
          r.number.toLowerCase().includes(q) ||
          (r.currentGuest?.guestName.toLowerCase().includes(q) ?? false) ||
          (r.currentGuest?.bookingId.toLowerCase().includes(q) ?? false) ||
          (r.currentGuest?.phone.toLowerCase().includes(q) ?? false) ||
          r.status.includes(q)
        );
      })
      .slice(0, 5)
      .forEach((room) => {
        list.push({
          id: `rm-${room.number}`,
          section: 'Live Rooms',
          title: `Room ${room.number} · ${room.currentGuest?.guestName ?? 'Vacant'}`,
          subtitle: room.currentGuest
            ? `${room.currentGuest.bookingId} · Floor ${room.floor} · ${room.status.replace('_', ' ')}`
            : `Floor ${room.floor} · ${room.status.replace('_', ' ')}`,
          meta: room.currentGuest ? `Out ${room.currentGuest.checkOut}` : 'Open Folio',
          onSelect: () =>
            navigateDeep({ module: 'rooms', roomNumber: room.number, pmsTab: 'rack' }),
        });
      });

    if (q.length >= 2) {
      state.guestProfiles
        .filter(
          (g) =>
            g.fullName.toLowerCase().includes(q) ||
            g.phone.toLowerCase().includes(q) ||
            (g.companyName?.toLowerCase().includes(q) ?? false)
        )
        .slice(0, 3)
        .forEach((guest) => {
          list.push({
            id: `crm-${guest.id}`,
            section: 'Guest CRM & Corporate',
            title: `${guest.salutation} ${guest.fullName}`,
            subtitle: `${guest.vipTier} · ${guest.totalStays} stays · ${guest.phone}`,
            meta: formatINR(guest.lifetimeSpend),
            onSelect: () => handleSelectNav('crm'),
          });
        });

      state.corporateAccounts
        .filter(
          (c) =>
            c.companyName.toLowerCase().includes(q) ||
            c.gstin.toLowerCase().includes(q) ||
            c.contactPerson.toLowerCase().includes(q)
        )
        .slice(0, 2)
        .forEach((corp) => {
          list.push({
            id: `corp-${corp.id}`,
            section: 'Guest CRM & Corporate',
            title: corp.companyName,
            subtitle: `${corp.accountType} · GSTIN ${corp.gstin}`,
            meta: `AR ${formatINR(corp.outstandingBalance)}`,
            onSelect: () => handleSelectNav('crm'),
          });
        });

      // Masked KYC Vault search (strictly masked numbers & metadata — zero plaintext IDs)
      kycVaultRecords
        .filter(
          (rec) =>
            rec.guestName.toLowerCase().includes(q) ||
            rec.bookingId.toLowerCase().includes(q) ||
            rec.roomNumber.toLowerCase().includes(q) ||
            rec.maskedNumber.toLowerCase().includes(q) ||
            rec.documentType.toLowerCase().includes(q)
        )
        .slice(0, 3)
        .forEach((rec) => {
          list.push({
            id: `kyc-${rec.id}`,
            section: 'KYC Vault (Masked)',
            title: `${rec.guestName} · ${rec.documentType} (${rec.maskedNumber})`,
            subtitle: `Room ${rec.roomNumber} · ${rec.bookingId} · AES-256-GCM Sealed`,
            meta: rec.frroRequired ? `FRRO ${rec.frroStatus}` : 'Verified',
            onSelect: () => navigateDeep({ module: 'rooms', pmsTab: 'kyc_vault' }),
          });
        });

      state.menuItems
        .filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q) ||
            m.cuisine.toLowerCase().includes(q)
        )
        .slice(0, 4)
        .forEach((dish) => {
          list.push({
            id: `dish-${dish.id}`,
            section: 'Menu Catalog',
            title: dish.name,
            subtitle: `${dish.category} · ${dish.cuisine}`,
            meta: formatINR(dish.price),
            onSelect: () => handleSelectNav('pos'),
          });
        });
      state.banquetEvents
        .filter(
          (b) =>
            b.eventType.toLowerCase().includes(q) ||
            b.clientName.toLowerCase().includes(q) ||
            b.referenceCode.toLowerCase().includes(q) ||
            b.date.includes(q)
        )
        .slice(0, 3)
        .forEach((evt) => {
          list.push({
            id: `bqt-${evt.id}`,
            section: 'Banquet & BEO Events',
            title: `${evt.referenceCode} · ${evt.eventType}`,
            subtitle: `${evt.clientName} · ${evt.slot} · ${evt.date}`,
            meta: formatINR(evt.totalContractValue),
            onSelect: () => handleSelectNav('banquet'),
          });
        });

      state.issuedInvoices
        .filter(
          (inv) =>
            inv.guestName.toLowerCase().includes(q) ||
            inv.roomNumber.toLowerCase().includes(q) ||
            inv.invoiceNo.toLowerCase().includes(q)
        )
        .slice(0, 3)
        .forEach((inv) => {
          list.push({
            id: `inv-${inv.invoiceNo}`,
            section: 'GST Invoices & Folios',
            title: `${inv.invoiceNo} · ${inv.guestName}`,
            subtitle: `Room ${inv.roomNumber} · Issued ${inv.businessDate}`,
            meta: formatINR(inv.grandTotal),
            onSelect: () => handleSelectNav('finance'),
          });
        });
    }

    return list;
  }, [
    commandQuery,
    cloudUser,
    pendingCloudModules,
    compactDensity,
    nightDarkMode,
    activeOperator.role,
    checkFeatureAccess,
    state.rooms,
    state.guestProfiles,
    state.corporateAccounts,
    state.menuItems,
    state.banquetEvents,
    state.issuedInvoices,
    kycVaultRecords,
  ]);

  useEffect(() => {
    setPaletteIndex(0);
  }, [commandQuery]);

  const handlePaletteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (paletteItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPaletteIndex((prev) => (prev + 1) % paletteItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPaletteIndex((prev) => (prev - 1 + paletteItems.length) % paletteItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      paletteItems[paletteIndex]?.onSelect();
    }
  };

  const renderSidebarContent = (compact: boolean) => (
    <div className="flex flex-col h-full ios-glass-sidebar">
      {/* Software Brand Bar */}
      <div className="h-12 px-3.5 flex items-center justify-between border-b border-black/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => handleSelectNav('dashboard')}
          className="flex items-center gap-2 min-w-0 text-left rounded-md"
        >
          <AurestaCrest
            monochrome
            monogram={state.propertyConfig.brandMonogram}
            className="w-4 h-6 shrink-0"
          />
          {!compact && (
            <div className="min-w-0 flex items-center gap-1.5">
              <span
                data-testid="brand-header-wordmark"
                className="text-[13px] font-semibold tracking-tight text-[#09090B] truncate"
              >
                {state.propertyConfig.hotelName}
              </span>
              <span
                data-testid="brand-header-badge"
                className="font-mono text-[9px] font-semibold uppercase px-1 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[#52525B] shrink-0"
              >
                {state.propertyConfig.softwareBadge || 'ERP'}
              </span>
            </div>
          )}
        </button>

        {!compact && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            className="hidden lg:inline-flex p-1 rounded text-[#71717A] hover:text-[#09090B] hover:bg-[#F4F4F5] transition-colors"
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Single-Line High-Density Software Navigation */}
      <nav
        aria-label="Enterprise ERP Module Navigation"
        className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3.5"
      >
        {SIDEBAR_GROUPS.map((section) => (
          <div key={section.group} className="space-y-0.5">
            {!compact && (
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
                {section.group}
              </p>
            )}
            {section.items.map((mod) => {
              const Icon = mod.icon;
              const active = activeModule === mod.id;
              const count = badges[mod.id];
              const permitted = canRoleAccessModule(activeOperator.role, mod.id);
              const modFeatureKey = mapOsModuleToFeatureKey(mod.id);
              const modAlwaysOpen = modFeatureKey ? isAlwaysUnlockedFeature(modFeatureKey) : false;
              const modFeatureLocked = Boolean(
                modFeatureKey && !modAlwaysOpen && !checkFeatureAccess(modFeatureKey).allowed
              );
              return (
                <button
                  key={mod.id}
                  type="button"
                  title={
                    compact
                      ? `${mod.label}${modFeatureLocked ? ' (Locked · Pick in Subscription Plans)' : ` (Alt+${mod.shortcut})`}`
                      : undefined
                  }
                  data-testid={`erp-nav-${mod.id}`}
                  onClick={() => handleSelectNav(mod.id)}
                  className={`relative w-full flex items-center rounded-lg ${
                    compact ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-1.5'
                  } text-left transition-colors group ${
                    active
                      ? 'bg-[#09090B] text-white font-medium shadow-xs'
                      : !permitted
                      ? 'text-[#A1A1AA] hover:bg-black/[0.04]'
                      : modFeatureLocked
                      ? 'text-[#52525B] hover:text-[#09090B] hover:bg-amber-50/80'
                      : 'text-[#3F3F46] hover:text-[#09090B] hover:bg-black/[0.04]'
                  }`}
                >
                  <span className="relative z-10 inline-flex items-center gap-2 min-w-0">
                    {!permitted ? (
                      <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    ) : modFeatureLocked ? (
                      <Lock
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-amber-400' : 'text-amber-600'
                        }`}
                      />
                    ) : (
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-white' : 'text-[#52525B] group-hover:text-[#09090B]'
                        }`}
                      />
                    )}
                    {!compact && (
                      <span className="text-[13px] leading-5 truncate">{mod.label}</span>
                    )}
                  </span>
                  {!compact &&
                    !modFeatureLocked &&
                    typeof count === 'number' &&
                    count > 0 &&
                    permitted && (
                      <span
                        className={`relative z-10 font-mono text-[10px] px-1.5 py-0.5 rounded tabular-nums shrink-0 ${
                          active
                            ? 'bg-white/20 text-white font-semibold'
                            : 'bg-[#F4F4F5] text-[#09090B] font-medium'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Compact Software Status & Single-Property Operator Dock */}
      <div className="p-2.5 border-t border-black/[0.06] space-y-2 shrink-0 bg-white/50 backdrop-blur-md">
        {!compact && (
          <div
            data-testid="sidebar-active-property-card"
            className="p-2.5 rounded-xl bg-white/80 border border-white/90 shadow-2xs space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="font-mono font-semibold text-[#09090B] truncate">
                {activeHotel?.licenseKey || session?.hotelLicenseKey || 'ERP-LIC-LOCAL'}
              </span>
              <span className="font-mono text-emerald-800 shrink-0">
                {hotelEntitlements
                  ? `${hotelEntitlements.unlockedCount}/${hotelEntitlements.totalFeatures} Open`
                  : '1/16 Open'}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-[#09090B] truncate leading-tight">
              {activeHotel?.businessName || state.propertyConfig.hotelName}
            </p>
            <p
              data-testid="sidebar-assigned-erp-model"
              className="text-[10px] text-[#52525B] truncate"
            >
              {formatTierDisplayName(
                normalizeSubscriptionTier(hotelEntitlements?.subscriptionTierId)
              )}{' '}
              Plan ·{' '}
              {hotelEntitlements?.maxSelectableServices === 15
                ? 'All 16 Services'
                : `Pick ${hotelEntitlements?.maxSelectableServices ?? 4} + PMS`}
            </p>
            <div className="h-1 w-full rounded-full bg-black/[0.07] overflow-hidden">
              <div
                className="h-full bg-[#09090B] rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(
                    8,
                    Math.round(
                      ((hotelEntitlements?.unlockedCount ?? 1) /
                        Math.max(1, hotelEntitlements?.totalFeatures ?? 16)) *
                        100
                    )
                  )}%`,
                }}
              />
            </div>
            <button
              type="button"
              data-testid="sidebar-open-plans-btn"
              onClick={() => setPlansModalOpen(true)}
              className="w-full mt-1 py-1.5 px-2.5 rounded-lg bg-[#FAFAFA] hover:bg-[#09090B] hover:text-white border border-[#E4E4E7] hover:border-[#09090B] text-[11px] font-semibold text-[#09090B] inline-flex items-center justify-between transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                Plans &amp; Services
              </span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {!compact && (
          <div className="lg:hidden grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={toggleTabletTouchMode}
              className={`py-1.5 px-2 rounded-md border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                tabletTouchMode
                  ? 'bg-[#09090B] text-white border-[#09090B]'
                  : 'bg-white text-[#27272A] border-[#E4E4E7]'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
              {tabletTouchMode ? 'Touch: ON' : 'Touch Mode'}
            </button>
            {onSwitchToGuest && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSwitchToGuest();
                }}
                className="py-1.5 px-2 rounded-md border border-[#E4E4E7] bg-white text-[#09090B] text-[11px] font-medium inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Guest Site
              </button>
            )}
          </div>
        )}
        {!compact && (
          <div className="sm:hidden">
            <PWAInstallButton
              variant="full"
              appName={state.propertyConfig.softwareName?.trim() || 'HotelOS ERP'}
              onOpenApkCenter={() => handleSelectNav('settings')}
            />
          </div>
        )}
        {onOpenDeveloperMode && (
          <button
            type="button"
            data-testid="open-developer-mode-btn"
            onClick={onOpenDeveloperMode}
            title="Developer Mode · SaaS Subscriptions & Usage Vault"
            className={`w-full inline-flex items-center rounded-md ${
              compact ? 'justify-center px-2' : 'justify-between px-2.5'
            } py-1.5 bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-medium transition-colors`}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              {!compact && <span className="truncate">Developer Mode</span>}
            </span>
            {!compact && (
              <span className="font-mono text-[9px] uppercase px-1 py-0.5 rounded bg-white/15 text-emerald-300">
                Vault
              </span>
            )}
          </button>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="erp-cloud-sync-btn"
            onClick={() => handleSelectNav('settings')}
            title="Database & Cloud Sync Settings"
            className={`flex-1 inline-flex items-center rounded-md ${
              compact ? 'justify-center px-2' : 'justify-between px-2.5'
            } py-1.5 border text-[11px] font-mono transition-colors ${
              !isOnline
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : cloudSyncState === 'synced'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : cloudSyncState === 'connecting'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-[#E4E4E7] text-[#27272A] hover:border-[#09090B]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : cloudSyncState === 'synced' ? (
                <Cloud className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 shrink-0" />
              )}
              {!compact && (
                <span className="truncate">
                  {!isOnline
                    ? `Offline (${pendingCloudModules})`
                    : cloudSyncState === 'synced'
                    ? lastCloudLatencyMs
                      ? `Cloud · ${lastCloudLatencyMs}ms`
                      : 'Cloud Synced'
                    : cloudSyncState === 'connecting'
                    ? 'Syncing…'
                    : 'Local DB'}
                </span>
              )}
            </span>
            {!compact && (
              <span className="text-[10px] text-[#71717A] tabular-nums">{state.lastSyncedAt}</span>
            )}
          </button>

          {!compact && cloudUser && (
            <button
              type="button"
              onClick={() => void syncNowToCloud()}
              aria-label="Sync to Firebase now"
              title="Sync to Firebase now"
              className="p-1.5 rounded-md border border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B] transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  syncStatus === 'syncing' || cloudSyncState === 'connecting' ? 'animate-spin' : ''
                }`}
              />
            </button>
          )}
        </div>

        {!compact ? (
          <div className="px-2.5 py-2 bg-white border border-[#E4E4E7] rounded-md flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p
                data-testid="erp-authenticated-operator"
                className="text-xs font-semibold text-[#09090B] truncate leading-tight"
              >
                {session?.displayName ?? activeOperator.fullName}
              </p>
              <p className="text-[10px] text-[#71717A] truncate mt-0.5">
                {session?.role ?? activeOperator.role}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="erp-sidebar-lock-btn"
                onClick={() => void lockErpSession()}
                title="Lock or Switch Operator"
                aria-label="Lock or Switch Operator"
                className="p-1.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] text-[#27272A] hover:border-[#09090B] hover:text-[#09090B] transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="erp-sidebar-signout-btn"
                onClick={() => void signOutErpSession()}
                title="Sign Out"
                aria-label="Sign Out of ERP"
                className="p-1.5 rounded border border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] hover:text-rose-800 hover:border-rose-300 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Expand sidebar"
            className="w-full flex justify-center py-1.5 rounded-md text-[#52525B] hover:text-[#09090B] border border-[#E4E4E7] bg-white"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  if (!session) {
    return <AdminAuthGate onBackToGuest={onSwitchToGuest} />;
  }

  return (
    <div
      data-theme={nightDarkMode ? 'dark' : 'light'}
      className={`erp-mono-shell erp-workspace-bg min-h-dvh overflow-x-clip text-[#09090B] flex ${
        compactDensity || lowEndPcMode ? 'erp-compact' : ''
      } ${nightDarkMode ? 'erp-dark-mode' : ''} ${tabletTouchMode ? 'erp-tablet-touch' : ''} ${
        lowEndPcMode ? 'erp-low-end-pc' : ''
      }`}
    >
      {/* Desktop Left Navigation Rail */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-dvh z-30 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[64px]' : 'w-[232px]'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Slide-Out Sidebar Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[260px] max-w-[82vw] h-full"
            >
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="absolute top-2.5 right-2.5 z-20 p-1.5 text-[#52525B] hover:text-[#09090B]"
              >
                <X className="w-4 h-4" />
              </button>
              {renderSidebarContent(false)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col min-h-dvh">
        {/* Crisp Frosted Glass Toolbar */}
        <header className="sticky top-0 z-20 h-12 ios-glass-header px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Breadcrumb */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open ERP menu"
              data-testid="mobile-erp-menu-btn"
              className="lg:hidden p-2 -ml-1 rounded-md text-[#27272A] hover:text-[#09090B] border border-[#E4E4E7] inline-flex items-center justify-center shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="hidden md:inline text-[#71717A] whitespace-nowrap">
                {activeMeta.department}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA] hidden md:inline shrink-0" />
              <span className="text-[#09090B] font-semibold truncate">{activeMeta.label}</span>
            </div>
          </div>

          {/* Right: PC-Lite Badge, LAN Live Badge, Search, Quick New, Alerts, Theme, Tablet, Lock, Guest Site */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span
              data-testid="erp-lan-sync-badge"
              title={`${lanSync.linkHealth.label} · Rev ${lanSync.lastRev}`}
              className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono border whitespace-nowrap ${
                lanSync.linkHealth.status === 'connected'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : lanSync.linkHealth.status === 'offline'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  lanSync.linkHealth.status === 'connected'
                    ? 'bg-emerald-600'
                    : lanSync.linkHealth.status === 'offline'
                      ? 'bg-amber-500'
                      : 'bg-zinc-400'
                }`}
              />
              {lanSync.linkHealth.status === 'connected'
                ? 'LAN Live'
                : lanSync.linkHealth.status === 'offline'
                  ? 'Offline'
                  : 'LAN Sync'}
            </span>
            {lowEndPcMode && (
              <button
                type="button"
                data-testid="pc-lite-mode-badge"
                onClick={onExitPcMode}
                title="Low-End PC Reception Mode Active (Click to switch to Standard UI)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 border border-emerald-300 text-emerald-900 font-mono text-[10px] font-semibold whitespace-nowrap"
              >
                <Monitor className="w-3 h-3 text-emerald-700" />
                <span>{LOW_RAM_PROFILE_SPECS[pcProfile].shortBadge} · Exit</span>
              </button>
            )}
            <button
              type="button"
              data-testid="erp-command-search-btn"
              onClick={() => setCommandOpen(true)}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B] text-xs text-[#52525B] hover:text-[#09090B] transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-[#52525B]" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline font-mono text-[10px] text-[#71717A] bg-white border border-[#E4E4E7] rounded px-1">
                Ctrl K
              </kbd>
            </button>

            {/* Live Actionable Operational Alert Center */}
            <div className="relative" ref={alertsRef}>
              <button
                type="button"
                data-testid="erp-alerts-btn"
                onClick={() => {
                  setQuickActionOpen(false);
                  setAlertsOpen((o) => !o);
                }}
                aria-expanded={alertsOpen}
                aria-label="Operational Alerts"
                className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                  alertsOpen
                    ? 'bg-[#09090B] text-white border-[#09090B]'
                    : criticalAlertCount > 0
                      ? 'bg-rose-50 text-rose-900 border-rose-200 hover:border-rose-400'
                      : 'bg-white text-[#27272A] border-[#E4E4E7] hover:border-[#09090B]'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span className="font-mono text-[11px] tabular-nums">
                  {operationalAlerts.length}
                </span>
              </button>

              <AnimatePresence>
                {alertsOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.12 }}
                    data-testid="erp-alerts-menu"
                    className="fixed inset-x-3 top-14 sm:inset-auto sm:absolute sm:right-0 sm:top-auto sm:mt-1.5 w-auto sm:w-[380px] max-h-[calc(100dvh-6rem)] ios-glass-panel overflow-hidden z-40"
                  >
                    <div className="px-3.5 py-2.5 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-[#09090B]">
                          Operational Alerts
                        </p>
                        <p className="text-[10px] text-[#71717A] font-mono tabular-nums">
                          {criticalAlertCount} critical · {operationalAlerts.length} total live
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAlertsOpen(false)}
                        aria-label="Close alerts"
                        className="p-1 rounded text-[#71717A] hover:text-[#09090B] hover:bg-[#E4E4E7]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="max-h-[360px] overflow-y-auto divide-y divide-[#F4F4F5]">
                      {operationalAlerts.length === 0 ? (
                        <div className="p-6 text-center space-y-1">
                          <ShieldCheck className="w-5 h-5 text-emerald-700 mx-auto" />
                          <p className="text-xs font-medium text-[#09090B]">
                            All Operations Clear
                          </p>
                          <p className="text-[11px] text-[#71717A]">
                            No pending KYC gates, overdue checkouts, or stock alerts.
                          </p>
                        </div>
                      ) : (
                        operationalAlerts.map((al) => (
                          <button
                            key={al.id}
                            type="button"
                            data-testid={`erp-alert-item-${al.id}`}
                            onClick={() =>
                              navigateDeep({
                                module: al.targetModule,
                                roomNumber: al.targetRoomNumber,
                                pmsTab: al.targetPmsTab,
                              })
                            }
                            className="w-full px-3.5 py-2.5 text-left hover:bg-[#FAFAFA] transition-colors flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                                    al.severity === 'critical'
                                      ? 'bg-rose-600'
                                      : al.severity === 'warning'
                                        ? 'bg-amber-500'
                                        : 'bg-[#09090B]'
                                  }`}
                                />
                                <span className="text-[10px] font-mono uppercase tracking-wide text-[#71717A]">
                                  {al.category}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-[#09090B] leading-snug">
                                {al.title}
                              </p>
                              <p className="text-[11px] text-[#52525B] leading-snug line-clamp-2">
                                {al.detail}
                              </p>
                            </div>
                            <span className="shrink-0 mt-1 px-2 py-0.5 rounded border border-[#D4D4D8] bg-white text-[10px] font-medium text-[#09090B] whitespace-nowrap">
                              {al.actionLabel}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              data-testid="erp-dark-mode-toggle"
              onClick={toggleNightDarkMode}
              title={nightDarkMode ? 'Switch to Daylight Glass Mode' : 'Switch to Night-Shift Dark Mode'}
              aria-label="Toggle Night-Shift Dark Mode"
              className={`inline-flex items-center justify-center p-1.5 rounded-md border transition-colors ${
                nightDarkMode
                  ? 'bg-[#09090B] text-amber-400 border-white/20'
                  : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#09090B] hover:text-[#09090B]'
              }`}
            >
              {nightDarkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              data-testid="erp-tablet-touch-toggle"
              onClick={toggleTabletTouchMode}
              title={tabletTouchMode ? 'Disable Tablet Counter Touch Mode' : 'Enable Tablet Counter Touch Mode'}
              aria-label="Toggle Tablet Touch Mode"
              className={`hidden sm:inline-flex items-center justify-center p-1.5 rounded-md border transition-colors ${
                tabletTouchMode
                  ? 'bg-[#09090B] text-white border-[#09090B]'
                  : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#09090B] hover:text-[#09090B]'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              data-testid="erp-density-toggle-btn"
              onClick={toggleDensity}
              title={compactDensity ? 'Switch to Standard Density' : 'Switch to Compact Density'}
              aria-label="Toggle table density"
              className={`hidden lg:inline-flex items-center justify-center p-1.5 rounded-md border transition-colors ${
                compactDensity
                  ? 'bg-[#09090B] text-white border-[#09090B]'
                  : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#09090B] hover:text-[#09090B]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            <div className="relative" ref={quickActionRef}>
              <button
                type="button"
                data-testid="erp-quick-action-btn"
                onClick={() => {
                  setAlertsOpen(false);
                  setQuickActionOpen((o) => !o);
                }}
                aria-expanded={quickActionOpen}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New</span>
              </button>

              <AnimatePresence>
                {quickActionOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.12 }}
                    data-testid="erp-quick-action-menu"
                    className="fixed inset-x-3 top-14 sm:inset-auto sm:absolute sm:right-0 sm:top-auto sm:mt-1.5 w-auto sm:w-64 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg bg-white border border-[#D4D4D8] shadow-[0_12px_32px_rgba(9,9,11,0.12)] py-1 z-40"
                  >
                    {quickActions.map((act) => {
                      const Icon = act.icon;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={act.run}
                          className="w-full px-3 py-2 text-left hover:bg-[#F4F4F5] flex items-center gap-2.5 transition-colors"
                        >
                          <Icon className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#09090B] truncate">
                              {act.label}
                            </p>
                            <p className="text-[10px] text-[#71717A] truncate">{act.detail}</p>
                          </div>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="hidden xl:flex items-center gap-1.5 text-[11px] font-mono text-[#52525B] tabular-nums whitespace-nowrap px-2 py-1 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
              <span className="text-[#09090B] font-medium">{state.businessDate}</span>
              <span aria-hidden="true" className="text-[#D4D4D8]">
                |
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#71717A]" />
                {liveClock}
              </span>
            </div>

            <div className="hidden sm:inline-flex">
              <PWAInstallButton
                variant="compact"
                appName={state.propertyConfig.softwareName?.trim() || 'HotelOS ERP'}
                onOpenApkCenter={() => handleSelectNav('settings')}
              />
            </div>

            <button
              type="button"
              data-testid="erp-lock-terminal-btn"
              onClick={() => void lockErpSession()}
              title={`Lock Terminal (Auto-locks in ${Math.max(1, Math.ceil(sessionIdleSecondsLeft / 60))}m)`}
              aria-label="Lock ERP terminal"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] bg-white text-[#27272A] hover:text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Lock</span>
            </button>

            {onSwitchToGuest && (
              <button
                type="button"
                data-testid="switch-to-guest-site-btn"
                onClick={onSwitchToGuest}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:bg-[#09090B] hover:text-white transition-colors text-xs font-medium whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Guest Site</span>
              </button>
            )}
          </div>
        </header>

        {/* Compact Pre-Handover Utility Strip */}
        {isUsingTemporaryDemoAdmin && (
          <div
            role="status"
            data-testid="demo-handover-reminder-banner"
            className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950"
          >
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="truncate">
                <strong>Handover Reminder:</strong> Temporary login{' '}
                <span className="font-mono">{TEMP_STAGING_ADMIN.username}</span> is active. Change
                credentials before client handover.
              </span>
            </div>
            <button
              type="button"
              data-testid="open-handover-rotate-btn"
              onClick={() => setHandoverModalOpen(true)}
              className="px-2.5 py-1 rounded bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
            >
              Set Client Credentials
            </button>
          </div>
        )}

        {handoverRotatedNotice && (
          <div
            role="status"
            data-testid="handover-rotated-success-banner"
            className="bg-emerald-50 border-b border-emerald-200 px-4 sm:px-6 py-1.5 flex items-center justify-between gap-3 text-xs text-emerald-900"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="truncate">
                Client credentials active for{' '}
                <strong className="font-mono">{handoverRotatedNotice}</strong>. Temporary staging
                login disabled.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setHandoverRotatedNotice(null)}
              aria-label="Dismiss notice"
              className="p-0.5 text-emerald-800 hover:text-[#09090B]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!isOnline && (
          <div
            role="status"
            data-testid="erp-offline-banner"
            className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-1.5 flex items-center justify-between gap-3 text-xs text-amber-950"
          >
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="truncate">
                Offline Mode — Changes are saved locally and queued for sync.
              </span>
            </div>
            {pendingCloudModules > 0 && (
              <span className="font-mono text-[11px] text-amber-900 shrink-0">
                {pendingCloudModules} queued
              </span>
            )}
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 pt-4 sm:pt-5 pb-28 lg:pb-8">
          {isPaywallLocked && activeFeatureKey ? (
            <ModulePaywallGate
              featureKey={activeFeatureKey}
              onUnlocked={() => void refreshEntitlements()}
              onOpenDeveloperMode={onOpenDeveloperMode}
              onOpenFrontOfficePms={() => handleSelectNav('rooms')}
            />
          ) : !hasAccess ? (
            <div
              data-testid="rbac-access-restricted"
              className="max-w-md mx-auto my-12 erp-panel p-6 text-center space-y-4"
            >
              <div className="w-10 h-10 mx-auto rounded-lg bg-[#F4F4F5] border border-[#E4E4E7] flex items-center justify-center">
                <Lock className="w-4 h-4 text-[#09090B]" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-[#09090B]">
                  {activeMeta.label} Restricted
                </h2>
                <p className="text-xs text-[#52525B] mt-1.5">
                  Operator <strong className="text-[#09090B]">{activeOperator.fullName}</strong> (
                  <span className="font-mono">{activeOperator.role}</span>) does not have permission
                  for this module.
                </p>
                <p className="text-[11px] text-[#71717A] mt-2">
                  Allowed: <span className="font-mono text-[#09090B]">{authorizedRoles.join(', ')}</span>
                </p>
              </div>

              <div className="pt-3 border-t border-[#E4E4E7] flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  data-testid="rbac-lock-switch-btn"
                  onClick={() => void lockErpSession()}
                  className="px-3.5 py-2 rounded-md bg-white border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Switch Operator
                </button>
                <button
                  type="button"
                  onClick={() => onSelectModule('dashboard')}
                  className="px-4 py-2 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium"
                >
                  Back to Dashboard
                </button>
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeModule}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeModule === 'dashboard' && (
                  <CommandDashboard
                    onNavigateModule={onSelectModule}
                    onOpenTapeChart={() =>
                      navigateDeep({ module: 'rooms', pmsTab: 'tape_chart' })
                    }
                  />
                )}
                {activeModule === 'rooms' && (
                  <RoomRackPMS
                    initialTab={pendingPmsTab}
                    focusRoomNumber={pendingFocusRoom}
                    onClearFocusRoom={() => setPendingFocusRoom(null)}
                  />
                )}
                {activeModule === 'housekeeping' && <HousekeepingModule />}
                {activeModule === 'pos' && <RestaurantPosKds />}
                {activeModule === 'concierge' && (
                  <QrConciergeHub
                    onNavigateModule={onSelectModule}
                    onPreviewRoomQr={onOpenRoomQr}
                  />
                )}
                {activeModule === 'channels' && <ChannelManager />}
                {activeModule === 'inventory' && <MaterialsProcurement />}
                {activeModule === 'banquet' && <BanquetManager />}
                {activeModule === 'crm' && <GuestCrmModule />}
                {activeModule === 'finance' && <NightAuditFinance />}
                {activeModule === 'whatsapp' && <WhatsAppHub />}
                {activeModule === 'enterprise' && (
                  <EnterpriseHubModule
                    onOpenDirectBooking={onOpenDirectBooking}
                    onOpenDeveloperMode={onOpenDeveloperMode}
                    onLicenseFlagsChange={setLicenseFlags}
                  />
                )}
                {activeModule === 'settings' && <PropertySetupModule />}
              </motion.div>
            </AnimatePresence>
          )}
        </main>

        {/* #13 Mobile & Tablet Frosted-Glass Bottom Dock */}
        <nav
          aria-label="Mobile and Tablet ERP Navigation"
          data-testid="mobile-pwa-bottom-dock"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 ios-mobile-dock px-2.5 sm:px-4 pt-1.5 grid grid-cols-5 gap-1.5 sm:gap-2.5"
        >
          {(
            [
              { id: 'dashboard' as OSModule, label: 'Home', icon: LayoutDashboard },
              { id: 'rooms' as OSModule, label: 'PMS', icon: BedDouble },
              { id: 'pos' as OSModule, label: 'POS', icon: UtensilsCrossed },
              { id: 'banquet' as OSModule, label: 'Banquet', icon: CalendarRange },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeModule === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectNav(tab.id)}
                className={`flex flex-col items-center justify-center py-2 rounded-xl text-[10px] font-semibold transition-all ${
                  active
                    ? 'text-white bg-[#09090B] shadow-sm'
                    : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center py-2 rounded-xl text-[10px] font-semibold text-[#52525B] hover:text-[#09090B]"
          >
            <Menu className="w-4 h-4 mb-0.5" />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Real-Time Multi-Desk Firebase Sync Toast */}
      <AnimatePresence>
        {remoteSyncBanner && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.16 }}
            role="status"
            className="fixed bottom-24 lg:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 max-w-sm rounded-lg bg-white border border-emerald-300 shadow-lg px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-emerald-900"
          >
            <Zap className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="leading-snug">{remoteSyncBanner}</span>
            <button
              type="button"
              onClick={dismissRemoteSyncBanner}
              aria-label="Dismiss notification"
              className="p-0.5 text-emerald-800/60 hover:text-[#09090B]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Command Palette (Ctrl+K) */}
      <AnimatePresence>
        {commandOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 backdrop-blur-xs pt-10 sm:pt-20 px-3 sm:px-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Quick ERP Command Palette"
            onClick={() => setCommandOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.98, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: -4 }}
              transition={{ duration: 0.14 }}
              data-testid="erp-command-palette"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg ios-glass-panel overflow-hidden"
            >
              <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-[#E4E4E7]">
                <Command className="w-4 h-4 text-[#71717A] shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  data-testid="erp-command-input"
                  value={commandQuery}
                  onChange={(e) => setCommandQuery(e.target.value)}
                  onKeyDown={handlePaletteKeyDown}
                  placeholder="Jump to room, guest, banquet, GST invoice, or dark mode..."
                  className="flex-1 bg-transparent text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setCommandOpen(false)}
                  className="text-[10px] font-mono text-[#71717A] hover:text-[#09090B] px-1.5 py-0.5 rounded border border-[#E4E4E7]"
                >
                  ESC
                </button>
              </div>

              <div className="max-h-[380px] overflow-y-auto p-2 space-y-0.5">
                {paletteItems.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#71717A]">
                    No matches for &ldquo;{commandQuery}&rdquo;.
                  </p>
                ) : (
                  paletteItems.map((item, idx) => {
                    const prevSection = idx > 0 ? paletteItems[idx - 1].section : null;
                    const showHeader = item.section !== prevSection;
                    const active = idx === paletteIndex;
                    return (
                      <React.Fragment key={item.id}>
                        {showHeader && (
                          <p className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
                            {item.section}
                          </p>
                        )}
                        <button
                          type="button"
                          onMouseEnter={() => setPaletteIndex(idx)}
                          onClick={item.onSelect}
                          className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-xs text-left transition-colors ${
                            active
                              ? 'bg-[#09090B] text-white font-medium'
                              : 'text-[#09090B] hover:bg-[#F4F4F5]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate">{item.title}</p>
                            <p
                              className={`text-[10px] truncate ${
                                active ? 'text-white/75' : 'text-[#71717A]'
                              }`}
                            >
                              {item.subtitle}
                            </p>
                          </div>
                          {item.meta && (
                            <span
                              className={`font-mono text-[10px] shrink-0 tabular-nums ${
                                active ? 'text-white' : 'text-[#52525B]'
                              }`}
                            >
                              {item.meta}
                            </span>
                          )}
                        </button>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Keyboard Shortcuts Reference Modal */}
      <AnimatePresence>
        {shortcutsOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard Shortcuts"
            onClick={() => setShortcutsOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg bg-white border border-[#D4D4D8] shadow-xl p-5 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
                <h3 className="text-base font-semibold text-[#09090B]">Keyboard Shortcuts</h3>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(false)}
                  aria-label="Close shortcuts"
                  className="p-1 text-[#52525B] hover:text-[#09090B]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  ['Ctrl + K', 'Quick Search'],
                  ['Shift + ?', 'Shortcuts'],
                  ['Alt + 1', 'Dashboard'],
                  ['Alt + 2', 'Front Office PMS'],
                  ['Alt + 3', 'Housekeeping'],
                  ['Alt + 4', 'Channel Manager'],
                  ['Alt + 5', 'POS & KDS'],
                  ['Alt + 6', 'Banquet & BEO'],
                  ['Alt + 7', 'Guest CRM'],
                  ['Alt + 8', 'Night Audit'],
                  ['Alt + 9', 'Stores & GRN'],
                  ['Alt + 0', 'Settings'],
                ].map(([keys, desc]) => (
                  <div
                    key={keys}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#FAFAFA] border border-[#E4E4E7]"
                  >
                    <span className="text-[#27272A]">{desc}</span>
                    <kbd className="font-mono text-[10px] text-[#09090B] bg-white border border-[#D4D4D8] rounded px-1.5 py-0.5">
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3-Tier ERP Subscription Plans & Pick-Your-Services Modal */}
      <AnimatePresence>
        {plansModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 z-50 overflow-y-auto bg-[#09090B]/60 p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="ERP Subscription Plans and Service Selection"
            onClick={() => setPlansModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="mx-auto max-w-6xl my-2 rounded-2xl bg-[#F4F4F5] border border-black/10 shadow-2xl p-4 sm:p-6"
            >
              <SubscriptionPlansView
                onServicesUpdated={() => void refreshEntitlements()}
                onOpenDeveloperMode={
                  onOpenDeveloperMode
                    ? () => {
                        setPlansModalOpen(false);
                        onOpenDeveloperMode();
                      }
                    : undefined
                }
                onClose={() => setPlansModalOpen(false)}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Client Handover Admin Credential Rotation Modal */}
      <ClientHandoverModal
        open={handoverModalOpen}
        onClose={() => setHandoverModalOpen(false)}
        onRotated={(newUser) => setHandoverRotatedNotice(newUser)}
      />
    </div>
  );
}
