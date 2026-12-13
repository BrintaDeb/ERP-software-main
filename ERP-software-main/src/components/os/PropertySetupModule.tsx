import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BedDouble,
  Building2,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  Database,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  LogOut,
  MonitorDown,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Server,
  ShieldCheck,
  Smartphone,
  Tag,
  Trash2,
  Upload,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { FIREBASE_SERVER_INFO, FirebaseConnectionReport } from '../../lib/firebase';
import { buildWindowsDesktopLauncherBat, formatBytesCompact } from '../../lib/localDb';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useAurestaStore } from '../../store/useAurestaStore';
import { CuisineType, MenuCategory, RoomCategoryId, StaffRole } from '../../types/hotel';
import {
  formatINR,
  INDIAN_GST_STATES,
  ROLE_MODULE_ACCESS,
  validateIndianGstin,
  validateIndianPhone,
} from '../../utils/hotelLogic';
import { WhiteLabelNamingPanel } from './WhiteLabelNamingPanel';
import { AppApkDistributionPanel } from './AppApkDistributionPanel';
import { StaffIdVerificationHub } from './StaffIdVerificationHub';

type SetupTab = 'naming' | 'app-apk' | 'property' | 'inventory' | 'menu' | 'staff' | 'deploy';

const MENU_CATEGORIES: MenuCategory[] = [
  'Starters',
  'Main Course',
  'Indian Breads',
  'Desserts',
  'Beverages',
];

const CUISINE_TYPES: CuisineType[] = [
  'Bengali & Tripuri Royal',
  'North Indian',
  'Continental',
  'Artisanal Beverages',
];

const STAFF_ROLES: StaffRole[] = [
  'GM / Owner',
  'Front Office',
  'POS Captain',
  'Housekeeping',
  'Night Auditor',
];

export function PropertySetupModule() {
  const {
    state,
    activeOperator,
    cloudUser,
    cloudSyncState,
    cloudError,
    localDbStats,
    localCheckpoints,
    createLocalCheckpoint,
    restoreLocalCheckpoint,
    removeLocalCheckpoint,
    lockPersistentStorage,
    signInCloud,
    signOutCloud,
    syncNowToCloud,
    pullFromCloud,
    verifyFirebaseCloud,
    updatePropertyConfig,
    addRoomToInventory,
    removeRoomFromInventory,
    updateRoomCategoryTariff,
    addMenuItem,
    updateMenuItem,
    toggleMenuItemAvailability,
    updateMenuItemPrice,
    removeMenuItem,
    addDiningTable,
    removeDiningTable,
    addStaffMember,
    toggleStaffMemberActive,
    setActiveOperator,
    importPropertyBackup,
    initializeBlankHotel,
    resetDemoData,
  } = useAurestaStore();

  const { isInstallable, isInstalled, swReady, install: installPwa } = usePWAInstall();
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [tab, setTab] = useState<SetupTab>('naming');
  const [toast, setToast] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Property Config Form State
  const [hotelName, setHotelName] = useState(state.propertyConfig.hotelName);
  const [brandSubtitle, setBrandSubtitle] = useState(state.propertyConfig.brandSubtitle);
  const [legalName, setLegalName] = useState(state.propertyConfig.legalName);
  const [address, setAddress] = useState(state.propertyConfig.address);
  const [city, setCity] = useState(state.propertyConfig.city);
  const [stateCode, setStateCode] = useState(state.propertyConfig.stateCode);
  const [pinCode, setPinCode] = useState(state.propertyConfig.pinCode);
  const [phone, setPhone] = useState(state.propertyConfig.phone);
  const [email, setEmail] = useState(state.propertyConfig.email);
  const [gstin, setGstin] = useState(state.propertyConfig.gstin);
  const [fssaiNo, setFssaiNo] = useState(state.propertyConfig.fssaiNo);
  const [invoicePrefix, setInvoicePrefix] = useState(state.propertyConfig.invoicePrefix);
  const [sacRoom, setSacRoom] = useState(state.propertyConfig.sacRoom);
  const [sacRestaurant, setSacRestaurant] = useState(state.propertyConfig.sacRestaurant);
  const [sacBanquet, setSacBanquet] = useState(state.propertyConfig.sacBanquet);
  const [roomGstThreshold, setRoomGstThreshold] = useState(
    String(state.propertyConfig.roomGstThreshold)
  );
  const [fnbGstRate, setFnbGstRate] = useState(String(state.propertyConfig.fnbGstRate));
  const [checkInTime, setCheckInTime] = useState(state.propertyConfig.checkInTime);
  const [checkOutTime, setCheckOutTime] = useState(state.propertyConfig.checkOutTime);
  const [bankName, setBankName] = useState(state.propertyConfig.bankName);
  const [bankAccountNo, setBankAccountNo] = useState(state.propertyConfig.bankAccountNo);
  const [bankIfsc, setBankIfsc] = useState(state.propertyConfig.bankIfsc);
  const [upiId, setUpiId] = useState(state.propertyConfig.upiId);

  // Sync form inputs whenever propertyConfig updates externally (onboarding, backup import, checkpoint restore, cloud pull)
  useEffect(() => {
    const cfg = state.propertyConfig;
    setHotelName(cfg.hotelName);
    setBrandSubtitle(cfg.brandSubtitle);
    setLegalName(cfg.legalName);
    setAddress(cfg.address);
    setCity(cfg.city);
    setStateCode(cfg.stateCode);
    setPinCode(cfg.pinCode);
    setPhone(cfg.phone);
    setEmail(cfg.email);
    setGstin(cfg.gstin);
    setFssaiNo(cfg.fssaiNo);
    setInvoicePrefix(cfg.invoicePrefix);
    setSacRoom(cfg.sacRoom);
    setSacRestaurant(cfg.sacRestaurant);
    setSacBanquet(cfg.sacBanquet);
    setRoomGstThreshold(String(cfg.roomGstThreshold));
    setFnbGstRate(String(cfg.fnbGstRate));
    setCheckInTime(cfg.checkInTime);
    setCheckOutTime(cfg.checkOutTime);
    setBankName(cfg.bankName);
    setBankAccountNo(cfg.bankAccountNo);
    setBankIfsc(cfg.bankIfsc);
    setUpiId(cfg.upiId);
  }, [state.propertyConfig]);

  // Room Master Add Form
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [newRoomFloor, setNewRoomFloor] = useState('1');
  const [newRoomCat, setNewRoomCat] = useState<RoomCategoryId>('deluxe-king');
  const [roomError, setRoomError] = useState<string | null>(null);

  // Menu & Dining Tables Master Forms
  const [dishName, setDishName] = useState('');
  const [dishCategory, setDishCategory] = useState<MenuCategory>('Main Course');
  const [dishCuisine, setDishCuisine] = useState<CuisineType>('North Indian');
  const [dishPrice, setDishPrice] = useState('450');
  const [dishPrepMins, setDishPrepMins] = useState('18');
  const [dishIsVeg, setDishIsVeg] = useState(true);
  const [dishDesc, setDishDesc] = useState('');
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuFilter, setMenuFilter] = useState('');
  const [menuStockFilter, setMenuStockFilter] = useState<'all' | 'available' | 'out_of_stock'>('all');
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [editDishName, setEditDishName] = useState('');
  const [editDishCategory, setEditDishCategory] = useState<MenuCategory>('Main Course');
  const [editDishCuisine, setEditDishCuisine] = useState<CuisineType>('North Indian');
  const [editDishPrice, setEditDishPrice] = useState('');
  const [editDishPrep, setEditDishPrep] = useState('15');
  const [editDishIsVeg, setEditDishIsVeg] = useState(true);
  const [editDishDesc, setEditDishDesc] = useState('');
  const [editDishAvailable, setEditDishAvailable] = useState(true);
  const [editDishOosReason, setEditDishOosReason] = useState('');

  const [newTableCode, setNewTableCode] = useState('');
  const [newTableSeats, setNewTableSeats] = useState('4');
  const [newTableZone, setNewTableZone] = useState('Main Dining');
  const [tableError, setTableError] = useState<string | null>(null);
  const [pullingCloud, setPullingCloud] = useState(false);
  const [verifyingCloud, setVerifyingCloud] = useState(false);
  const [firebaseDiagnostic, setFirebaseDiagnostic] = useState<FirebaseConnectionReport | null>(
    null
  );

  // Staff Add Form
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('Front Office');
  const [staffDept, setStaffDept] = useState('Reception & Reservations');
  const [staffError, setStaffError] = useState<string | null>(null);

  // New Client Hotel Onboarding Form
  const [clientName, setClientName] = useState('');
  const [clientLegal, setClientLegal] = useState('');
  const [clientCity, setClientCity] = useState('');
  const [clientStateCode, setClientStateCode] = useState('27');
  const [clientGstin, setClientGstin] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientError, setClientError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4500);
  };

  const stateOptions = useMemo(
    () =>
      Object.entries(INDIAN_GST_STATES).sort((a, b) => a[1].localeCompare(b[1])),
    []
  );

  const handleSaveProperty = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (hotelName.trim().length < 2) {
      setFormError('Hotel Display Name must be at least 2 characters.');
      return;
    }
    if (legalName.trim().length < 2) {
      setFormError('Legal Entity Name is required for Indian GST Tax Invoices.');
      return;
    }
    const gstCheck = validateIndianGstin(gstin);
    if (!gstCheck.valid) {
      setFormError(gstCheck.error || 'Invalid GSTIN.');
      return;
    }
    if (gstCheck.stateCode !== stateCode) {
      setFormError(
        `GSTIN state prefix (${gstCheck.stateCode} - ${gstCheck.stateName}) must match selected Property State (${stateCode} - ${INDIAN_GST_STATES[stateCode]}).`
      );
      return;
    }
    if (!/^[0-9]{6}$/.test(pinCode.trim())) {
      setFormError('Indian PIN Code must be exactly 6 numeric digits.');
      return;
    }
    if (!validateIndianPhone(phone)) {
      setFormError('Enter a valid 10-digit Indian contact phone number.');
      return;
    }
    const thresholdNum = Number(roomGstThreshold);
    const fnbRateNum = Number(fnbGstRate);
    if (Number.isNaN(thresholdNum) || thresholdNum < 0) {
      setFormError('Room GST threshold must be a valid positive INR value.');
      return;
    }

    updatePropertyConfig({
      hotelName: hotelName.trim(),
      brandSubtitle: brandSubtitle.trim(),
      legalName: legalName.trim(),
      address: address.trim(),
      city: city.trim(),
      stateCode,
      state: INDIAN_GST_STATES[stateCode] ?? state.propertyConfig.state,
      pinCode: pinCode.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: gstCheck.normalized,
      fssaiNo: fssaiNo.trim(),
      invoicePrefix: invoicePrefix.trim().toUpperCase() || 'INV',
      sacRoom: sacRoom.trim() || '996311',
      sacRestaurant: sacRestaurant.trim() || '996332',
      sacBanquet: sacBanquet.trim() || '996334',
      roomGstThreshold: Math.round(thresholdNum),
      fnbGstRate: Math.max(0, Math.min(28, Number.isNaN(fnbRateNum) ? 5 : fnbRateNum)),
      checkInTime: checkInTime.trim() || '2:00 PM',
      checkOutTime: checkOutTime.trim() || '11:00 AM',
      bankName: bankName.trim(),
      bankAccountNo: bankAccountNo.trim(),
      bankIfsc: bankIfsc.trim().toUpperCase(),
      upiId: upiId.trim(),
    });
    notify(
      `Property profile saved for ${hotelName.trim()} (${gstCheck.normalized}). All invoices, BEOs, and headers updated.`
    );
  };

  const handleAddRoom = (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError(null);
    const res = addRoomToInventory(newRoomNumber, Number(newRoomFloor) || 1, newRoomCat);
    if (!res.ok) {
      setRoomError(res.error || 'Unable to add room.');
      return;
    }
    notify(`Room ${newRoomNumber.trim().toUpperCase()} added to live PMS & Housekeeping inventory.`);
    setNewRoomNumber('');
  };

  const handleRemoveRoom = (roomNumber: string) => {
    setRoomError(null);
    const res = removeRoomFromInventory(roomNumber);
    if (!res.ok) {
      setRoomError(res.error || 'Cannot remove room.');
      return;
    }
    notify(`Room ${roomNumber} retired from property inventory.`);
  };

  const filteredMenuItems = useMemo(() => {
    const q = menuFilter.trim().toLowerCase();
    return state.menuItems.filter((m) => {
      const isAvail = m.available !== false;
      if (menuStockFilter === 'available' && !isAvail) return false;
      if (menuStockFilter === 'out_of_stock' && isAvail) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.cuisine.toLowerCase().includes(q)
      );
    });
  }, [state.menuItems, menuFilter, menuStockFilter]);

  const outOfStockCount = useMemo(
    () => state.menuItems.filter((m) => m.available === false).length,
    [state.menuItems]
  );

  const beginEditDish = (itemId: string) => {
    const target = state.menuItems.find((m) => m.id === itemId);
    if (!target) return;
    setEditingDishId(target.id);
    setEditDishName(target.name);
    setEditDishCategory(target.category);
    setEditDishCuisine(target.cuisine);
    setEditDishPrice(String(target.price));
    setEditDishPrep(String(target.prepMinutes));
    setEditDishIsVeg(target.isVeg);
    setEditDishDesc(target.description);
    setEditDishAvailable(target.available !== false);
    setEditDishOosReason(target.outOfStockReason || '');
  };

  const handleSaveEditedDish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDishId) return;
    const res = updateMenuItem(editingDishId, {
      name: editDishName.trim(),
      category: editDishCategory,
      cuisine: editDishCuisine,
      price: Number(editDishPrice),
      prepMinutes: Number(editDishPrep) || 15,
      isVeg: editDishIsVeg,
      description: editDishDesc.trim(),
      available: editDishAvailable,
      outOfStockReason: editDishAvailable ? undefined : editDishOosReason.trim() || 'Sold out for current service',
    });
    if (!res.ok) {
      setMenuError(res.error || 'Could not update dish.');
      return;
    }
    notify(`Updated "${editDishName.trim()}" across POS, KDS & Guest QR Menu.`);
    setEditingDishId(null);
  };

  const handleAddDish = (e: React.FormEvent) => {
    e.preventDefault();
    setMenuError(null);
    const priceNum = Number(dishPrice);
    const prepNum = Number(dishPrepMins) || 15;
    const res = addMenuItem({
      name: dishName.trim(),
      category: dishCategory,
      cuisine: dishCuisine,
      price: priceNum,
      isVeg: dishIsVeg,
      prepMinutes: Math.max(5, Math.min(90, prepNum)),
      description:
        dishDesc.trim() || `${dishCuisine} ${dishCategory.toLowerCase()} crafted fresh to order.`,
    });
    if (!res.ok) {
      setMenuError(res.error || 'Unable to add dish.');
      return;
    }
    notify(`Added "${dishName.trim()}" (${formatINR(priceNum)}) live to POS & Guest Menu.`);
    setDishName('');
    setDishDesc('');
  };

  const handleApplyDishPrice = (itemId: string, itemName: string) => {
    const raw = priceDrafts[itemId];
    if (raw === undefined) return;
    const parsed = Number(raw);
    if (Number.isNaN(parsed) || parsed < 10) return;
    updateMenuItemPrice(itemId, Math.round(parsed));
    setPriceDrafts((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    notify(`Updated "${itemName}" price to ${formatINR(Math.round(parsed))}.`);
  };

  const handleAddTable = (e: React.FormEvent) => {
    e.preventDefault();
    setTableError(null);
    const res = addDiningTable(newTableCode, Number(newTableSeats) || 4, newTableZone);
    if (!res.ok) {
      setTableError(res.error || 'Unable to add table.');
      return;
    }
    notify(`Dining Table ${newTableCode.trim().toUpperCase()} added to POS floor plan.`);
    setNewTableCode('');
  };

  const handleRemoveTable = (tableId: string, label: string) => {
    setTableError(null);
    const res = removeDiningTable(tableId);
    if (!res.ok) {
      setTableError(res.error || 'Cannot remove table.');
      return;
    }
    notify(`Dining Table ${label} removed from floor plan.`);
  };

  const handlePullFromCloud = async () => {
    setPullingCloud(true);
    try {
      const res = await pullFromCloud();
      notify(res.message);
    } finally {
      setPullingCloud(false);
    }
  };

  const handleVerifyFirebaseCloud = async () => {
    setVerifyingCloud(true);
    try {
      const report = await verifyFirebaseCloud();
      setFirebaseDiagnostic(report);
    } finally {
      setVerifyingCloud(false);
    }
  };

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError(null);
    if (staffName.trim().length < 2 || !staffEmail.includes('@')) {
      setStaffError('Provide a valid staff full name and email address.');
      return;
    }
    addStaffMember({
      fullName: staffName.trim(),
      email: staffEmail.trim().toLowerCase(),
      role: staffRole,
      department: staffDept.trim() || staffRole,
      active: true,
    });
    notify(`Staff account created for ${staffName.trim()} (${staffRole}).`);
    setStaffName('');
    setStaffEmail('');
  };

  const handleExportBackup = () => {
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = state.propertyConfig.hotelName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `${slug}-erp-backup-${state.businessDate}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Full property JSON backup downloaded.');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importPropertyBackup(String(reader.result || ''));
      if (!res.ok) {
        setClientError(res.error || 'Import failed.');
      } else {
        setClientError(null);
        notify('Property backup restored cleanly across all ERP modules.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleProvisionBlankHotel = (e: React.FormEvent) => {
    e.preventDefault();
    setClientError(null);
    if (clientName.trim().length < 2 || clientLegal.trim().length < 2 || clientCity.trim().length < 2) {
      setClientError('Hotel Name, Legal Name, and City are required.');
      return;
    }
    const gstCheck = validateIndianGstin(clientGstin);
    if (!gstCheck.valid) {
      setClientError(gstCheck.error || 'Invalid GSTIN.');
      return;
    }
    if (gstCheck.stateCode !== clientStateCode) {
      setClientError(
        `Client GSTIN state code (${gstCheck.stateCode}) must match selected state (${clientStateCode}).`
      );
      return;
    }
    if (!validateIndianPhone(clientPhone)) {
      setClientError('Enter a valid 10-digit Indian phone number for the client hotel.');
      return;
    }

    const slugPrefix = clientName
      .trim()
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 3)
      .toUpperCase();

    initializeBlankHotel({
      hotelName: clientName.trim(),
      legalName: clientLegal.trim(),
      city: clientCity.trim(),
      stateCode: clientStateCode,
      state: INDIAN_GST_STATES[clientStateCode] ?? 'Maharashtra',
      gstin: gstCheck.normalized,
      phone: clientPhone.trim(),
      invoicePrefix: `${slugPrefix || 'HTL'}-INV`,
    });

    setHotelName(clientName.trim());
    setLegalName(clientLegal.trim());
    setCity(clientCity.trim());
    setStateCode(clientStateCode);
    setGstin(gstCheck.normalized);
    setPhone(clientPhone.trim());
    notify(
      `Provisioned clean live hotel instance for ${clientName.trim()}! Ready for Day-1 check-ins.`
    );
    setTab('property');
  };

  return (
    <div className="space-y-6">
      {/* Software Settings Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">Settings</h1>
          <span className="text-xs text-[#71717A]">
            {state.propertyConfig.hotelName} · {state.propertyConfig.gstin}
          </span>
        </div>

        <div className="erp-scroll-tabs items-center gap-1 rounded-md bg-white border border-[#E4E4E7] p-1 w-full lg:w-auto">
          {(
            [
              ['naming', 'Brand & Naming', Tag],
              ['app-apk', 'App & APK', Smartphone],
              ['property', 'Property & GST', Building2],
              ['inventory', `Rooms & Rates (${state.rooms.length})`, BedDouble],
              ['menu', `Menu & Tables (${state.menuItems.length})`, UtensilsCrossed],
              ['staff', `Staff & Cloud (${state.staffMembers.length})`, Users],
              ['deploy', 'Backup & System', Rocket],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              data-testid={`setup-tab-${id}`}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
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

      {toast && (
        <div
          role="status"
          className="p-3.5 bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* TAB 0: WHITE-LABEL CLIENT NAMING TABLE & RESELLER PROFILES */}
      {tab === 'naming' && <WhiteLabelNamingPanel onNotify={notify} />}

      {/* TAB 0B: CLIENT MOBILE APP, ANDROID APK & OFFLINE AUTO-SYNC HUB */}
      {tab === 'app-apk' && <AppApkDistributionPanel onNotify={notify} />}

      {/* TAB 1: WHITE-LABEL PROPERTY IDENTITY, INDIAN GST & BANK DETAILS */}
      {tab === 'property' && (
        <form onSubmit={handleSaveProperty} className="space-y-6">
          {formError && (
            <div
              role="alert"
              className="p-3.5 bg-rose-50 border border-rose-300 text-xs text-rose-800 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-700" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Brand & Location */}
            <div className="lg:col-span-6 bg-white border border-[#E4E4E7] p-6 space-y-4">
              <div className="border-b border-[#E4E4E7] pb-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B]">
                  1. White-Label Property Identity
                </p>
                <p className="text-xs text-[#52525B] mt-1">
                  Updates headers, GST Tax Invoices, Banquet BEOs, and WhatsApp vouchers live.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="prop-hotel-name" className="block text-[#52525B] mb-1">
                    Hotel Display Name *
                  </label>
                  <input
                    id="prop-hotel-name"
                    type="text"
                    required
                    value={hotelName}
                    onChange={(e) => setHotelName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="prop-subtitle" className="block text-[#52525B] mb-1">
                    Brand Subtitle
                  </label>
                  <input
                    id="prop-subtitle"
                    type="text"
                    value={brandSubtitle}
                    onChange={(e) => setBrandSubtitle(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="prop-legal-name" className="block text-[#52525B] mb-1">
                    Registered Legal Entity Name (For GST Tax Invoices) *
                  </label>
                  <input
                    id="prop-legal-name"
                    type="text"
                    required
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="prop-address" className="block text-[#52525B] mb-1">
                    Street Address *
                  </label>
                  <input
                    id="prop-address"
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="prop-city" className="block text-[#52525B] mb-1">
                    City *
                  </label>
                  <input
                    id="prop-city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="prop-state" className="block text-[#52525B] mb-1">
                    Indian GST State &amp; Code *
                  </label>
                  <select
                    id="prop-state"
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  >
                    {stateOptions.map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} — {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="prop-pin" className="block text-[#52525B] mb-1">
                    PIN Code (6 Digits) *
                  </label>
                  <input
                    id="prop-pin"
                    type="text"
                    maxLength={6}
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="prop-phone" className="block text-[#52525B] mb-1">
                    Front Desk / Concierge Phone *
                  </label>
                  <input
                    id="prop-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="prop-email" className="block text-[#52525B] mb-1">
                    Official Reservation Email
                  </label>
                  <input
                    id="prop-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="prop-checkin" className="block text-[#52525B] mb-1">
                    Standard Check-In Time
                  </label>
                  <input
                    id="prop-checkin"
                    type="text"
                    value={checkInTime}
                    onChange={(e) => setCheckInTime(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="prop-checkout" className="block text-[#52525B] mb-1">
                    Standard Check-Out Time
                  </label>
                  <input
                    id="prop-checkout"
                    type="text"
                    value={checkOutTime}
                    onChange={(e) => setCheckOutTime(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
              </div>
            </div>

            {/* Statutory Indian GST & Bank Remittance */}
            <div className="lg:col-span-6 bg-white border border-[#E4E4E7] p-6 space-y-4">
              <div className="border-b border-[#E4E4E7] pb-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B]">
                  2. Indian Statutory Tax Engine &amp; Bank Remittance
                </p>
                <p className="text-xs text-[#52525B] mt-1">
                  Enforces CGST+SGST vs IGST Place-of-Supply rules and sequential FY invoicing.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="prop-gstin" className="block text-[#52525B] mb-1">
                    Hotel GSTIN (15-Char Indian Format) *
                  </label>
                  <input
                    id="prop-gstin"
                    type="text"
                    maxLength={15}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#09090B]/45 text-[#09090B] font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="prop-fssai" className="block text-[#52525B] mb-1">
                    FSSAI License Number (Restaurant / Banquet)
                  </label>
                  <input
                    id="prop-fssai"
                    type="text"
                    value={fssaiNo}
                    onChange={(e) => setFssaiNo(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="prop-inv-prefix" className="block text-[#52525B] mb-1">
                    Tax Invoice Prefix *
                  </label>
                  <input
                    id="prop-inv-prefix"
                    type="text"
                    maxLength={14}
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="prop-threshold" className="block text-[#52525B] mb-1">
                    18% Room GST Threshold (INR)
                  </label>
                  <input
                    id="prop-threshold"
                    type="number"
                    min={0}
                    value={roomGstThreshold}
                    onChange={(e) => setRoomGstThreshold(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:col-span-2">
                  <div>
                    <label htmlFor="prop-sac-room" className="block text-[#52525B] mb-1">
                      SAC Rooms
                    </label>
                    <input
                      id="prop-sac-room"
                      type="text"
                      value={sacRoom}
                      onChange={(e) => setSacRoom(e.target.value)}
                      className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="prop-sac-fnb" className="block text-[#52525B] mb-1">
                      SAC F&amp;B
                    </label>
                    <input
                      id="prop-sac-fnb"
                      type="text"
                      value={sacRestaurant}
                      onChange={(e) => setSacRestaurant(e.target.value)}
                      className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="prop-fnb-gst" className="block text-[#52525B] mb-1">
                      F&amp;B GST %
                    </label>
                    <input
                      id="prop-fnb-gst"
                      type="number"
                      min={0}
                      max={28}
                      value={fnbGstRate}
                      onChange={(e) => setFnbGstRate(e.target.value)}
                      className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-[#E4E4E7]">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B] mb-3">
                    Remittance Details (Printed on Tax Invoices &amp; Banquet BEOs)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="prop-bank" className="block text-[#52525B] mb-1">
                        Bank &amp; Branch
                      </label>
                      <input
                        id="prop-bank"
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="prop-acc" className="block text-[#52525B] mb-1">
                        Account Number
                      </label>
                      <input
                        id="prop-acc"
                        type="text"
                        value={bankAccountNo}
                        onChange={(e) => setBankAccountNo(e.target.value)}
                        className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="prop-ifsc" className="block text-[#52525B] mb-1">
                        IFSC Code
                      </label>
                      <input
                        id="prop-ifsc"
                        type="text"
                        value={bankIfsc}
                        onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                        className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label htmlFor="prop-upi" className="block text-[#52525B] mb-1">
                        Merchant UPI ID
                      </label>
                      <input
                        id="prop-upi"
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              data-testid="save-property-config-btn"
              className="px-7 py-3 bg-[#09090B] text-white text-xs font-semibold uppercase tracking-[0.18em] hover:bg-[#09090B] transition-colors"
            >
              Save White-Label Property &amp; Tax Settings
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: ROOM INVENTORY & CATEGORY RACK RATES */}
      {tab === 'inventory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {/* Category Rack Rate Master */}
            <div className="bg-white border border-[#E4E4E7] p-6 space-y-4">
              <div className="border-b border-[#E4E4E7] pb-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B]">
                  Category Rack Rate Master
                </p>
                <p className="text-xs text-[#52525B] mt-1">
                  Updates base nightly tariffs across Guest Portal, PMS Walk-Ins, and Channel Manager.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {state.roomCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="p-4 bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#09090B]">{cat.name}</p>
                      <p className="text-[11px] text-[#71717A] mt-0.5">
                        {state.rooms.filter((r) => r.categoryId === cat.id).length} rooms · SAC{' '}
                        {state.propertyConfig.sacRoom}
                      </p>
                    </div>
                    <div className="w-28">
                      <label className="sr-only" htmlFor={`tariff-${cat.id}`}>
                        Tariff for {cat.name}
                      </label>
                      <input
                        id={`tariff-${cat.id}`}
                        type="number"
                        min={500}
                        step={100}
                        value={cat.tariff}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isNaN(val) && val >= 500) {
                            updateRoomCategoryTariff(cat.id, val);
                          }
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-right font-mono text-xs text-[#09090B]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Physical Room Master Table */}
            <div className="bg-white border border-[#E4E4E7] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] uppercase tracking-[0.18em] text-[#52525B]">
                  <tr>
                    <th className="px-4 py-3">Room No.</th>
                    <th className="px-4 py-3">Floor</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Current Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {state.rooms.map((room) => {
                    const cat = state.roomCategories.find((c) => c.id === room.categoryId);
                    const locked = room.status === 'occupied' || room.status === 'reserved';
                    return (
                      <tr key={room.number} className="hover:bg-[#F4F4F5]">
                        <td className="px-4 py-3 font-mono font-semibold text-[#09090B]">
                          Room {room.number}
                        </td>
                        <td className="px-4 py-3 font-mono text-[#27272A]">Floor {room.floor}</td>
                        <td className="px-4 py-3 text-[#09090B]">{cat?.name ?? room.categoryId}</td>
                        <td className="px-4 py-3 uppercase text-[10px] tracking-wider text-[#52525B]">
                          {room.status.replace('_', ' ')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => handleRemoveRoom(room.number)}
                            aria-label={`Remove Room ${room.number}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-rose-300 text-rose-800 text-[10px] uppercase tracking-wider disabled:opacity-35 disabled:cursor-not-allowed hover:bg-rose-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            Retire
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add New Room Form */}
          <form
            onSubmit={handleAddRoom}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-6 space-y-4 text-xs"
          >
            <h3 className="text-[11px] uppercase tracking-[0.22em] text-[#09090B] flex items-center gap-2">
              <Plus className="w-3.5 h-3.5" />
              Add Physical Room to Hotel
            </h3>
            {roomError && (
              <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800 text-[11px]">
                {roomError}
              </div>
            )}
            <div>
              <label htmlFor="new-room-num" className="block text-[#52525B] mb-1">
                Room Number *
              </label>
              <input
                id="new-room-num"
                type="text"
                required
                placeholder="e.g. 105 or 405"
                value={newRoomNumber}
                onChange={(e) => setNewRoomNumber(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono uppercase"
              />
            </div>
            <div>
              <label htmlFor="new-room-floor" className="block text-[#52525B] mb-1">
                Floor Number
              </label>
              <input
                id="new-room-floor"
                type="number"
                min={1}
                max={50}
                value={newRoomFloor}
                onChange={(e) => setNewRoomFloor(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
              />
            </div>
            <div>
              <label htmlFor="new-room-cat" className="block text-[#52525B] mb-1">
                Suite Category
              </label>
              <select
                id="new-room-cat"
                value={newRoomCat}
                onChange={(e) => setNewRoomCat(e.target.value as RoomCategoryId)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
              >
                {state.roomCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatINR(c.tariff)})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              data-testid="add-room-btn"
              className="w-full py-2.5 bg-[#09090B] text-white text-xs font-semibold uppercase tracking-[0.16em]"
            >
              Add Room to Live PMS
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: RESTAURANT MENU & DINING TABLES MASTER */}
      {tab === 'menu' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 cols: Live Menu Catalog Master */}
          <div className="lg:col-span-7 bg-white border border-[#E4E4E7]">
            <div className="p-5 border-b border-[#E4E4E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B]">
                    Live Restaurant &amp; In-Room Dining Menu Editor
                  </p>
                  <p className="text-xs text-[#52525B] mt-0.5">
                    Edit dishes, change prices, or mark items Out of Stock — syncs instantly to POS Terminal, KDS, and Guest QR Menu.
                  </p>
                </div>
                <input
                  type="text"
                  placeholder="Filter menu..."
                  aria-label="Filter menu items"
                  value={menuFilter}
                  onChange={(e) => setMenuFilter(e.target.value)}
                  className="px-3 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-xs text-[#09090B] w-44"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {(
                  [
                    ['all', `All Dishes (${state.menuItems.length})`],
                    ['available', `In Stock (${state.menuItems.length - outOfStockCount})`],
                    ['out_of_stock', `Out of Stock (${outOfStockCount})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`menu-stock-filter-${id}`}
                    onClick={() => setMenuStockFilter(id)}
                    className={`px-2.5 py-1 border font-medium transition-colors ${
                      menuStockFilter === id
                        ? 'bg-[#09090B] text-white border-[#09090B]'
                        : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7] hover:border-[#09090B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {editingDishId && (
              <form
                onSubmit={handleSaveEditedDish}
                data-testid="menu-inline-edit-form"
                className="p-4 bg-[#FAFAFA] border-b border-[#09090B] space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#09090B]">
                    Editing Menu Item
                  </p>
                  <button
                    type="button"
                    onClick={() => setEditingDishId(null)}
                    className="p-1 text-[#52525B] hover:text-[#09090B]"
                    aria-label="Cancel dish edit"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    data-testid="edit-dish-name-input"
                    value={editDishName}
                    onChange={(e) => setEditDishName(e.target.value)}
                    placeholder="Dish Name"
                    className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B]"
                  />
                  <input
                    type="number"
                    min={10}
                    required
                    data-testid="edit-dish-price-input"
                    value={editDishPrice}
                    onChange={(e) => setEditDishPrice(e.target.value)}
                    placeholder="Price (₹)"
                    className="px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono text-[#09090B]"
                  />
                  <select
                    value={editDishCategory}
                    onChange={(e) => setEditDishCategory(e.target.value as MenuCategory)}
                    className="px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B]"
                  >
                    {MENU_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editDishCuisine}
                    onChange={(e) => setEditDishCuisine(e.target.value as CuisineType)}
                    className="px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B]"
                  >
                    {CUISINE_TYPES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={editDishPrep}
                      onChange={(e) => setEditDishPrep(e.target.value)}
                      className="w-16 px-2 py-1.5 bg-white border border-[#D4D4D8] font-mono text-[#09090B]"
                      aria-label="Prep minutes"
                    />
                    <button
                      type="button"
                      onClick={() => setEditDishIsVeg((v) => !v)}
                      className={`flex-1 py-1.5 border text-[10px] font-semibold uppercase ${
                        editDishIsVeg
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-rose-50 border-rose-300 text-rose-800'
                      }`}
                    >
                      {editDishIsVeg ? 'Veg' : 'Non-Veg'}
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={editDishDesc}
                  onChange={(e) => setEditDishDesc(e.target.value)}
                  placeholder="Menu description"
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditDishAvailable((v) => !v)}
                      className={`px-2.5 py-1 border text-[11px] font-semibold ${
                        editDishAvailable
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-rose-50 border-rose-400 text-rose-800'
                      }`}
                    >
                      {editDishAvailable ? 'Status: In Stock' : 'Status: Out of Stock'}
                    </button>
                    {!editDishAvailable && (
                      <input
                        type="text"
                        value={editDishOosReason}
                        onChange={(e) => setEditDishOosReason(e.target.value)}
                        placeholder="Reason (e.g. Fresh catch sold out)"
                        className="px-2.5 py-1 bg-white border border-rose-300 text-[#09090B] w-56"
                      />
                    )}
                  </div>
                  <button
                    type="submit"
                    data-testid="save-edited-dish-btn"
                    className="px-4 py-1.5 bg-[#09090B] text-white text-[11px] font-semibold uppercase tracking-wider"
                  >
                    Save Menu Changes
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] uppercase tracking-[0.16em] text-[#52525B] sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Dish &amp; Category</th>
                    <th className="px-3 py-3">Availability</th>
                    <th className="px-3 py-3 text-right">Price (₹)</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {filteredMenuItems.map((item) => {
                    const draft = priceDrafts[item.id] ?? String(item.price);
                    const dirty = priceDrafts[item.id] !== undefined && Number(draft) !== item.price;
                    const isAvailable = item.available !== false;
                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-[#F4F4F5] ${!isAvailable ? 'bg-rose-50/40' : ''}`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <p
                              className={`font-medium ${
                                isAvailable ? 'text-[#09090B]' : 'text-[#71717A] line-through'
                              }`}
                            >
                              {item.name}
                            </p>
                            <span
                              className={`text-[9px] font-mono uppercase ${
                                item.isVeg ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {item.isVeg ? 'Veg' : 'Non-Veg'}
                            </span>
                          </div>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            {item.category} · {item.cuisine} · {item.prepMinutes}m
                            {!isAvailable && item.outOfStockReason ? ` · ${item.outOfStockReason}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            data-testid={`toggle-stock-${item.id}`}
                            onClick={() => {
                              toggleMenuItemAvailability(item.id, !isAvailable);
                              notify(
                                !isAvailable
                                  ? `"${item.name}" marked Back In Stock across POS & QR Menu.`
                                  : `"${item.name}" marked Out of Stock across POS & QR Menu.`
                              );
                            }}
                            className={`px-2.5 py-1 border text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap transition-colors ${
                              isAvailable
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800'
                                : 'bg-rose-100 border-rose-400 text-rose-900 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800'
                            }`}
                          >
                            {isAvailable ? 'In Stock' : 'Out of Stock'}
                          </button>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <input
                              type="number"
                              min={10}
                              aria-label={`Price for ${item.name}`}
                              value={draft}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleApplyDishPrice(item.id, item.name);
                                }
                              }}
                              className="w-20 px-2 py-1 bg-[#FAFAFA] border border-[#D4D4D8] text-right font-mono text-xs text-[#09090B] tabular-nums"
                            />
                            {dirty && (
                              <button
                                type="button"
                                onClick={() => handleApplyDishPrice(item.id, item.name)}
                                className="px-2 py-1 bg-[#09090B] text-white text-[10px] font-semibold uppercase"
                              >
                                Save
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`edit-dish-${item.id}`}
                              onClick={() => beginEditDish(item.id)}
                              aria-label={`Edit ${item.name}`}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-[#D4D4D8] text-[#09090B] text-[10px] uppercase hover:bg-[#09090B] hover:text-white"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                removeMenuItem(item.id);
                                notify(`Removed "${item.name}" from live menu.`);
                              }}
                              aria-label={`Remove ${item.name}`}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-rose-300 text-rose-800 text-[10px] uppercase hover:bg-rose-50"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right 5 cols: Add Dish Form + Dining Tables Master */}
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleAddDish}
              className="bg-white border border-[#D4D4D8] p-5 space-y-3.5 text-xs"
            >
              <h3 className="text-[11px] uppercase tracking-[0.22em] text-[#09090B] flex items-center gap-2">
                <Plus className="w-3.5 h-3.5" />
                Add New Menu Dish (Live to POS &amp; Website)
              </h3>
              {menuError && (
                <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800 text-[11px]">
                  {menuError}
                </div>
              )}
              <div>
                <label htmlFor="new-dish-name" className="block text-[#52525B] mb-1">
                  Dish Name *
                </label>
                <input
                  id="new-dish-name"
                  type="text"
                  required
                  placeholder="e.g. Royal Paneer Tikka"
                  value={dishName}
                  onChange={(e) => setDishName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-dish-category" className="block text-[#52525B] mb-1">
                    Course / Category
                  </label>
                  <select
                    id="new-dish-category"
                    value={dishCategory}
                    onChange={(e) => setDishCategory(e.target.value as MenuCategory)}
                    className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  >
                    {MENU_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-dish-cuisine" className="block text-[#52525B] mb-1">
                    Cuisine
                  </label>
                  <select
                    id="new-dish-cuisine"
                    value={dishCuisine}
                    onChange={(e) => setDishCuisine(e.target.value as CuisineType)}
                    className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  >
                    {CUISINE_TYPES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:items-end">
                <div>
                  <label htmlFor="new-dish-price" className="block text-[#52525B] mb-1">
                    Price (₹) *
                  </label>
                  <input
                    id="new-dish-price"
                    type="number"
                    min={10}
                    required
                    value={dishPrice}
                    onChange={(e) => setDishPrice(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="new-dish-prep" className="block text-[#52525B] mb-1">
                    Prep (mins)
                  </label>
                  <input
                    id="new-dish-prep"
                    type="number"
                    min={5}
                    max={90}
                    value={dishPrepMins}
                    onChange={(e) => setDishPrepMins(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setDishIsVeg((v) => !v)}
                  className={`py-2 px-2.5 border text-[11px] font-semibold uppercase tracking-wider ${
                    dishIsVeg
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-rose-50 border-rose-300 text-rose-800'
                  }`}
                >
                  {dishIsVeg ? 'Pure Veg' : 'Non-Veg'}
                </button>
              </div>
              <div>
                <label htmlFor="new-dish-desc" className="block text-[#52525B] mb-1">
                  Short Menu Description
                </label>
                <input
                  id="new-dish-desc"
                  type="text"
                  placeholder="Char-grilled cottage cheese marinated in saffron & hung curd"
                  value={dishDesc}
                  onChange={(e) => setDishDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                />
              </div>
              <button
                type="submit"
                data-testid="add-menu-dish-btn"
                className="w-full py-2.5 bg-[#09090B] text-white text-xs font-semibold uppercase tracking-[0.16em] hover:bg-[#09090B]"
              >
                Publish Dish to Live Menu
              </button>
            </form>

            {/* Dining Tables Floor Master */}
            <div className="bg-white border border-[#E4E4E7] p-5 space-y-4 text-xs">
              <div className="border-b border-[#E4E4E7] pb-2.5 flex items-center justify-between">
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#09090B]">
                  Dining Tables Floor Master ({state.tables.length})
                </p>
              </div>

              {tableError && (
                <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800 text-[11px]">
                  {tableError}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                {state.tables.map((t) => {
                  const busy = t.status !== 'available';
                  return (
                    <div
                      key={t.id}
                      className="p-2.5 bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-[#09090B]">{t.label}</p>
                        <p className="text-[10px] text-[#71717A] truncate">
                          {t.seats}p · {t.zone}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemoveTable(t.id, t.label)}
                        aria-label={`Remove table ${t.label}`}
                        className="p-1 text-rose-800 hover:text-rose-800 disabled:opacity-25 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleAddTable} className="pt-3 border-t border-[#E4E4E7] space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="new-table-code" className="block text-[10px] text-[#52525B] mb-1">
                      Table Code *
                    </label>
                    <input
                      id="new-table-code"
                      type="text"
                      required
                      placeholder="T13"
                      value={newTableCode}
                      onChange={(e) => setNewTableCode(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-table-seats" className="block text-[10px] text-[#52525B] mb-1">
                      Seats
                    </label>
                    <input
                      id="new-table-seats"
                      type="number"
                      min={1}
                      max={24}
                      value={newTableSeats}
                      onChange={(e) => setNewTableSeats(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-table-zone" className="block text-[10px] text-[#52525B] mb-1">
                      Zone
                    </label>
                    <select
                      id="new-table-zone"
                      value={newTableZone}
                      onChange={(e) => setNewTableZone(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                    >
                      <option value="Main Dining">Main Dining</option>
                      <option value="Brass Lounge">Brass Lounge</option>
                      <option value="Courtyard">Courtyard</option>
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  data-testid="add-table-btn"
                  className="w-full py-2 border border-[#09090B]/45 text-[#09090B] hover:bg-[#09090B] hover:text-white text-[11px] font-semibold uppercase tracking-[0.15em] transition-colors"
                >
                  + Add Dining Table to POS
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: STAFF RBAC & FIREBASE MULTI-DESK CLOUD SYNC */}
      {tab === 'staff' && (
        <div className="space-y-6">
          {/* Firebase Cloud Sync Control & Live Server Diagnostics Card */}
          <div className="erp-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <div className="flex items-center gap-2">
                  {cloudUser ? (
                    <Cloud className="w-4 h-4 text-emerald-700" />
                  ) : (
                    <CloudOff className="w-4 h-4 text-[#09090B]" />
                  )}
                  <h3 className="text-sm font-semibold text-[#09090B]">
                    Firebase Cloud Sync
                  </h3>
                </div>
                <p className="text-xs text-[#52525B]">
                  {cloudUser
                    ? `Signed in as ${cloudUser.email} · Syncing property "${state.propertyConfig.propertyId}".`
                    : 'Local storage active. Sign in with Google to sync across terminals in real time.'}
                </p>
                {cloudError && (
                  <p className="text-[11px] text-rose-800 font-mono">{cloudError}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {cloudUser ? (
                  <>
                    <button
                      type="button"
                      data-testid="push-cloud-btn"
                      onClick={() => void syncNowToCloud()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A]"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${cloudSyncState === 'connecting' ? 'animate-spin' : ''}`}
                      />
                      Push ({cloudSyncState})
                    </button>
                    <button
                      type="button"
                      data-testid="pull-cloud-btn"
                      disabled={pullingCloud}
                      onClick={() => void handlePullFromCloud()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-300 text-emerald-800 text-xs font-medium hover:bg-emerald-50 disabled:opacity-45"
                    >
                      <CloudDownload className="w-3.5 h-3.5" />
                      {pullingCloud ? 'Pulling…' : 'Pull'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void signOutCloud()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#D4D4D8] text-[#27272A] text-xs font-medium hover:border-[#09090B]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-testid="connect-firebase-btn"
                    onClick={() => void signInCloud()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A]"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Connect Firebase
                  </button>
                )}
                <button
                  type="button"
                  data-testid="verify-firebase-cloud-btn"
                  disabled={verifyingCloud}
                  onClick={() => void handleVerifyFirebaseCloud()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors disabled:opacity-45"
                >
                  <Activity className={`w-3.5 h-3.5 ${verifyingCloud ? 'animate-pulse' : ''}`} />
                  {verifyingCloud ? 'Testing…' : 'Test Connection'}
                </button>
              </div>
            </div>

            {/* Live Firebase Server Endpoint Metadata & Full 10/10 Module Sync Coverage */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#E4E4E7] text-xs">
              <div className="p-3 bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#71717A] flex items-center gap-1.5">
                  <Server className="w-3 h-3 text-[#09090B]" />
                  Firebase Project ID
                </p>
                <p className="font-mono text-[#09090B] font-medium mt-1 truncate">
                  {FIREBASE_SERVER_INFO.projectId}
                </p>
              </div>
              <div className="p-3 bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#71717A] flex items-center gap-1.5">
                  <Cloud className="w-3 h-3 text-emerald-700" />
                  Live Firestore Database
                </p>
                <p
                  className="font-mono text-[#09090B] font-medium mt-1 truncate"
                  title={FIREBASE_SERVER_INFO.firestoreDatabaseId}
                >
                  {FIREBASE_SERVER_INFO.firestoreDatabaseId}
                </p>
              </div>
              <div className="p-3 bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#71717A] flex items-center gap-1.5">
                  <Globe className="w-3 h-3 text-[#09090B]" />
                  Auth Domain &amp; Property Key
                </p>
                <p className="font-mono text-[#09090B] font-medium mt-1 truncate">
                  {FIREBASE_SERVER_INFO.authDomain} · {state.propertyConfig.propertyId}
                </p>
              </div>
              <div className="p-3 bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#71717A] flex items-center gap-1.5">
                  <ShieldCheck className="w-3 h-3 text-emerald-700" />
                  Module Sync Coverage
                </p>
                <p className="font-mono text-[#09090B] font-semibold mt-1 tabular-nums">
                  9/9 Modules + Config
                </p>
                <p className="text-[10px] text-[#52525B] mt-0.5 truncate">
                  PMS · POS · QR · HK · Stock · Audit · CRM
                </p>
              </div>
            </div>

            {firebaseDiagnostic && (
              <div
                role="status"
                data-testid="firebase-diagnostic-report"
                className={`p-4 border text-xs space-y-2 ${
                  firebaseDiagnostic.reachable &&
                  firebaseDiagnostic.authenticated &&
                  firebaseDiagnostic.emailVerified
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : firebaseDiagnostic.reachable
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-rose-50 border-rose-300 text-rose-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Live Firebase Diagnostics ({firebaseDiagnostic.projectId})
                  </p>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                    <span>Reachable: {firebaseDiagnostic.reachable ? 'YES' : 'NO'}</span>
                    <span>·</span>
                    <span>Auth: {firebaseDiagnostic.userEmail ?? 'Not Signed In'}</span>
                    <span>·</span>
                    <span>Modules Synced: {firebaseDiagnostic.syncedModulesCount}/9</span>
                    <span>·</span>
                    <span>{firebaseDiagnostic.latencyMs}ms</span>
                  </div>
                </div>
                <p className="leading-relaxed">{firebaseDiagnostic.statusMessage}</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Staff Directory & Active Operator Switcher */}
            <div className="lg:col-span-8 erp-panel p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#09090B]">Staff Roster &amp; Access</h3>
                  <p className="text-xs text-[#71717A] mt-0.5">
                    Active Operator:{' '}
                    <span className="text-[#09090B] font-medium">
                      {activeOperator.fullName} ({activeOperator.role})
                    </span>
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {state.staffMembers.map((staff) => {
                  const isCurrent = staff.id === activeOperator.id;
                  const moduleCount = ROLE_MODULE_ACCESS[staff.role]?.length ?? 0;
                  return (
                    <div
                      key={staff.id}
                      className={`p-3.5 rounded-md border flex flex-wrap items-center justify-between gap-3 text-xs ${
                        isCurrent
                          ? 'bg-[#FAFAFA] border-[#09090B]'
                          : 'bg-white border-[#E4E4E7]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-[#09090B]">{staff.fullName}</p>
                          <span className="px-2 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-medium text-[#27272A]">
                            {staff.role}
                          </span>
                          {!staff.active && (
                            <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-[10px] font-medium text-rose-800">
                              Suspended
                            </span>
                          )}
                        </div>
                        <p className="text-[#71717A] font-mono text-[11px]">
                          {staff.email} · {staff.department} · {moduleCount} modules
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!staff.active || isCurrent}
                          onClick={() => {
                            setActiveOperator(staff.id);
                            notify(`Switched active desk session to ${staff.fullName} (${staff.role}).`);
                          }}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                            isCurrent
                              ? 'bg-[#09090B] text-white border-[#09090B]'
                              : 'bg-white border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] disabled:opacity-35'
                          }`}
                        >
                          {isCurrent ? 'Active' : 'Switch Shift'}
                        </button>
                        {staff.id !== 'staff-gm' && (
                          <button
                            type="button"
                            onClick={() => toggleStaffMemberActive(staff.id)}
                            className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#E4E4E7] text-[#52525B] hover:text-[#09090B] hover:border-[#D4D4D8]"
                          >
                            {staff.active ? 'Disable' : 'Enable'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Add New Staff Member */}
            <form
              onSubmit={handleAddStaff}
              className="lg:col-span-4 erp-panel p-5 space-y-3.5 text-xs"
            >
              <h3 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
                <KeyRound className="w-3.5 h-3.5" />
                Add Staff Operator
              </h3>
              {staffError && (
                <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                  {staffError}
                </div>
              )}
              <div>
                <label htmlFor="staff-name" className="block font-medium text-[#3F3F46] mb-1">
                  Full Name *
                </label>
                <input
                  id="staff-name"
                  type="text"
                  required
                  placeholder="Debashis Saha"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                />
              </div>
              <div>
                <label htmlFor="staff-email" className="block font-medium text-[#3F3F46] mb-1">
                  Work Email *
                </label>
                <input
                  id="staff-email"
                  type="email"
                  required
                  placeholder="desk@hotel.com"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                />
              </div>
              <div>
                <label htmlFor="staff-role" className="block font-medium text-[#3F3F46] mb-1">
                  Role
                </label>
                <select
                  id="staff-role"
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffRole)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                >
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="staff-dept" className="block font-medium text-[#3F3F46] mb-1">
                  Department
                </label>
                <input
                  id="staff-dept"
                  type="text"
                  value={staffDept}
                  onChange={(e) => setStaffDept(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium transition-colors"
              >
                Add Staff Account
              </button>
            </form>
          </div>

          {/* IDS Next Staff ID Scanner, Cryptographic Smart Badges & Payroll */}
          <StaffIdVerificationHub />
        </div>
      )}

      {/* TAB 5: SYSTEM, LOCAL DATABASE CHECKPOINTS, BACKUP & PROPERTY RESET */}
      {tab === 'deploy' && (
        <div className="space-y-5">
          {/* Local Database & Desktop App Controls */}
          <div data-testid="windows-serverless-hub" className="erp-panel p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
              <div className="flex items-center gap-2">
                <Laptop className="w-4 h-4 text-[#09090B]" />
                <h3 className="text-sm font-semibold text-[#09090B]">
                  Local Storage &amp; Desktop App
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isInstalled && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await installPwa();
                      if (res === 'accepted') {
                        notify('App installed to desktop.');
                      } else if (res === 'manual') {
                        notify('Use browser Install App icon or download the .BAT launcher.');
                      }
                    }}
                    className="px-3 py-1.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <MonitorDown className="w-3.5 h-3.5" />
                    {isInstallable ? 'Install App' : 'Install Desktop App'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const bat = buildWindowsDesktopLauncherBat(
                      window.location.origin,
                      state.propertyConfig.hotelName
                    );
                    const blob = new Blob([bat], { type: 'application/x-bat;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${state.propertyConfig.hotelName
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')}-launcher.bat`;
                    a.click();
                    URL.revokeObjectURL(url);
                    notify('Downloaded Windows launcher (.BAT).');
                  }}
                  className="px-3 py-1.5 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Windows .BAT
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[#09090B]" />
                  Engine
                </p>
                <p className="text-xs font-semibold text-[#09090B] mt-1">{localDbStats.engine}</p>
                <p className="font-mono text-[10px] text-emerald-800 mt-0.5 tabular-nums">
                  {localDbStats.totalRecords} records
                </p>
              </div>
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-[#09090B]" />
                  Disk Usage
                </p>
                <p className="text-xs font-mono font-semibold text-[#09090B] mt-1 tabular-nums">
                  {formatBytesCompact(localDbStats.estimatedUsageBytes)}
                </p>
                <p className="font-mono text-[10px] text-[#71717A] mt-0.5 tabular-nums">
                  Quota: {formatBytesCompact(localDbStats.estimatedQuotaBytes)}
                </p>
              </div>
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#09090B]" />
                  Persistence
                </p>
                <p className="text-xs font-semibold text-[#09090B] mt-1">
                  {localDbStats.persistentGranted ? 'Locked' : 'Standard'}
                </p>
                {!localDbStats.persistentGranted ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await lockPersistentStorage();
                      notify(ok ? 'Persistent storage lock enabled.' : 'Install app to enable lock.');
                    }}
                    className="text-[10px] text-[#09090B] underline underline-offset-2 mt-0.5"
                  >
                    Request lock
                  </button>
                ) : (
                  <p className="text-[10px] text-emerald-800 mt-0.5">Eviction protected</p>
                )}
              </div>
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  Runtime
                </p>
                <p className="text-xs font-semibold text-emerald-800 mt-1">
                  {isInstalled ? 'Standalone App' : swReady ? 'Offline Ready' : 'Browser'}
                </p>
              </div>
            </div>

            {/* Local IndexedDB Checkpoints */}
            <div className="p-3.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <p className="text-xs font-semibold text-[#09090B]">
                  Local Restore Checkpoints (Last 14)
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder={`Pre-Audit ${state.businessDate}`}
                    value={checkpointLabel}
                    onChange={(e) => setCheckpointLabel(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-[#E4E4E7] text-xs text-[#09090B] w-44 focus:outline-none focus:border-[#09090B]"
                  />
                  <button
                    type="button"
                    data-testid="create-local-checkpoint-btn"
                    onClick={async () => {
                      const cp = await createLocalCheckpoint(checkpointLabel);
                      if (cp) {
                        setCheckpointLabel('');
                        notify(`Saved checkpoint: ${cp.label}`);
                      }
                    }}
                    className="px-3 py-1.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium whitespace-nowrap"
                  >
                    Save Checkpoint
                  </button>
                </div>
              </div>

              {localCheckpoints.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-[#E4E4E7]">
                  {localCheckpoints.slice(0, 4).map((cp) => (
                    <div
                      key={cp.id}
                      className="p-2.5 rounded bg-white border border-[#E4E4E7] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#09090B] truncate">{cp.label}</p>
                        <p className="font-mono text-[10px] text-[#71717A] tabular-nums">
                          {cp.recordCount} records · {formatBytesCompact(cp.sizeBytes)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const res = restoreLocalCheckpoint(cp.id);
                            if (res.ok) notify(`Restored checkpoint: ${cp.label}`);
                          }}
                          className="px-2 py-1 rounded border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-[11px] inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeLocalCheckpoint(cp.id)}
                          aria-label={`Delete checkpoint ${cp.label}`}
                          className="p-1 text-[#71717A] hover:text-rose-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Blank Property Provisioning */}
            <form
              onSubmit={handleProvisionBlankHotel}
              className="lg:col-span-7 erp-panel p-5 space-y-4 text-xs"
            >
              <div className="border-b border-[#E4E4E7] pb-3">
                <h3 className="text-sm font-semibold text-[#09090B]">
                  Initialize New Property
                </h3>
                <p className="text-[#71717A] mt-0.5">
                  Clears sample data and configures a clean database for a property GSTIN.
                </p>
              </div>

              {clientError && (
                <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{clientError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="client-name" className="block font-medium text-[#3F3F46] mb-1">
                    Hotel Name *
                  </label>
                  <input
                    id="client-name"
                    type="text"
                    required
                    placeholder="The Grand Sovereign"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="client-legal" className="block font-medium text-[#3F3F46] mb-1">
                    Legal Entity Name *
                  </label>
                  <input
                    id="client-legal"
                    type="text"
                    required
                    placeholder="Sovereign Hospitality LLP"
                    value={clientLegal}
                    onChange={(e) => setClientLegal(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="client-city" className="block font-medium text-[#3F3F46] mb-1">
                    City *
                  </label>
                  <input
                    id="client-city"
                    type="text"
                    required
                    placeholder="Mumbai"
                    value={clientCity}
                    onChange={(e) => setClientCity(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="client-state" className="block font-medium text-[#3F3F46] mb-1">
                    State *
                  </label>
                  <select
                    id="client-state"
                    value={clientStateCode}
                    onChange={(e) => setClientStateCode(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                  >
                    {stateOptions.map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} — {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="client-gstin" className="block font-medium text-[#3F3F46] mb-1">
                    GSTIN *
                  </label>
                  <input
                    id="client-gstin"
                    type="text"
                    maxLength={15}
                    required
                    placeholder="27AABCS1429B1Z5"
                    value={clientGstin}
                    onChange={(e) => setClientGstin(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="client-phone" className="block font-medium text-[#3F3F46] mb-1">
                    Phone *
                  </label>
                  <input
                    id="client-phone"
                    type="text"
                    required
                    placeholder="+91 98201 11223"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-md bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A]"
              >
                Initialize Clean Property Database
              </button>
            </form>

            {/* Backup & Restore */}
            <div className="lg:col-span-5 erp-panel p-5 space-y-4 text-xs">
              <div className="border-b border-[#E4E4E7] pb-3">
                <h3 className="text-sm font-semibold text-[#09090B]">
                  Backup &amp; Restore
                </h3>
                <p className="text-[#71717A] mt-0.5">
                  Export or restore full property JSON backups.
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="w-full py-2 px-3 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] font-medium flex items-center justify-center gap-2 hover:border-[#09090B]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export JSON Backup
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-2 px-3 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] text-[#27272A] font-medium flex items-center justify-center gap-2 hover:border-[#09090B]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import JSON Backup
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetDemoData();
                    notify('Sample dataset restored.');
                  }}
                  className="w-full py-2 px-3 rounded-md border border-[#E4E4E7] text-[#52525B] hover:text-[#09090B] hover:border-[#D4D4D8]"
                >
                  Reset Sample Data
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
