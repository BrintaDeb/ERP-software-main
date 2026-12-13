import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Minus,
  Package,
  Plus,
  Truck,
} from 'lucide-react';
import { InventoryDepartment } from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import { calculateInventoryValuation, formatINR } from '../../utils/hotelLogic';
import { computeMenuRecipeMargins } from '../../utils/enterpriseUpgradeEngine';

const DEPARTMENTS: InventoryDepartment[] = [
  'Kitchen',
  'Bar',
  'Housekeeping',
  'Engineering',
  'Banquet',
];

export function MaterialsProcurement() {
  const {
    state,
    updateInventoryStock,
    addInventoryItem,
    addVendor,
    createPurchaseOrder,
    updatePoStatus,
    receivePurchaseOrderGrn,
  } = useAurestaStore();

  const [tab, setTab] = useState<'stock' | 'pos' | 'vendors' | 'recipes'>('stock');
  const [deptFilter, setDeptFilter] = useState<'All' | InventoryDepartment>('All');
  const [toast, setToast] = useState<string | null>(null);

  const recipeMargins = useMemo(
    () => computeMenuRecipeMargins(state.menuItems, state.inventory),
    [state.menuItems, state.inventory]
  );

  // Add SKU form
  const [skuCode, setSkuCode] = useState('');
  const [skuName, setSkuName] = useState('');
  const [skuDept, setSkuDept] = useState<InventoryDepartment>('Kitchen');
  const [skuStock, setSkuStock] = useState('20');
  const [skuUnit, setSkuUnit] = useState('kg');
  const [skuCost, setSkuCost] = useState('250');
  const [skuReorder, setSkuReorder] = useState('10');

  // Create PO form
  const [poVendorId, setPoVendorId] = useState(state.vendors[0]?.id ?? '');
  const [poItemId, setPoItemId] = useState(state.inventory[0]?.id ?? '');
  const [poQty, setPoQty] = useState('15');
  const [poExpectedDate, setPoExpectedDate] = useState(state.businessDate);

  // Add Vendor form
  const [venName, setVenName] = useState('');
  const [venCategory, setVenCategory] = useState<InventoryDepartment>('Kitchen');
  const [venContact, setVenContact] = useState('');
  const [venPhone, setVenPhone] = useState('');
  const [venEmail, setVenEmail] = useState('');
  const [venGstin, setVenGstin] = useState('');
  const [venCity, setVenCity] = useState('Agartala, Tripura');
  const [venCreditDays, setVenCreditDays] = useState('30');

  const valuation = useMemo(
    () => calculateInventoryValuation(state.inventory),
    [state.inventory]
  );

  const filteredStock = useMemo(
    () =>
      deptFilter === 'All'
        ? state.inventory
        : state.inventory.filter((i) => i.department === deptFilter),
    [state.inventory, deptFilter]
  );

  const handleAddSku = (e: React.FormEvent) => {
    e.preventDefault();
    if (!skuCode.trim() || !skuName.trim()) return;
    addInventoryItem({
      sku: skuCode.trim().toUpperCase(),
      name: skuName.trim(),
      department: skuDept,
      stock: Math.max(0, Number(skuStock) || 0),
      unit: skuUnit.trim() || 'pcs',
      unitCost: Math.max(1, Number(skuCost) || 0),
      reorderLevel: Math.max(1, Number(skuReorder) || 1),
      vendorId: state.vendors[0]?.id,
    });
    setToast(`Added SKU ${skuCode.trim().toUpperCase()} (${skuName.trim()}) to ${skuDept} Store`);
    setSkuCode('');
    setSkuName('');
  };

  const handleCreatePo = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(poQty);
    if (!poVendorId || !poItemId || !Number.isFinite(qty) || qty <= 0) return;
    const created = createPurchaseOrder({
      vendorId: poVendorId,
      inventoryItemId: poItemId,
      quantity: qty,
      expectedDate: poExpectedDate,
    });
    if (created) {
      setToast(`Issued Purchase Order ${created.poNumber} (${formatINR(created.grandTotal)})`);
    }
  };

  const handleReceiveGrn = (poId: string, poNumber: string) => {
    receivePurchaseOrderGrn(poId);
    setToast(
      `GRN Posted for ${poNumber} — Store stock incremented & Vendor AP recorded in Finance Ledger!`
    );
  };

  const handleAddVendor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!venName.trim() || !venContact.trim() || !venGstin.trim()) return;
    addVendor({
      name: venName.trim(),
      category: venCategory,
      contactPerson: venContact.trim(),
      phone: venPhone.trim() || '+91 98620 00000',
      email: venEmail.trim() || 'vendor@supplier.in',
      gstin: venGstin.trim().toUpperCase(),
      city: venCity.trim() || 'Agartala, Tripura',
      creditDays: Math.max(0, Number(venCreditDays) || 15),
      rating: 4.7,
    });
    setToast(`Onboarded Vendor ${venName.trim()} (GSTIN: ${venGstin.trim().toUpperCase()})`);
    setVenName('');
    setVenContact('');
    setVenPhone('');
    setVenEmail('');
    setVenGstin('');
  };

  return (
    <div className="space-y-6">
      {/* Software Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">Stores &amp; GRN</h1>
          <span className="font-mono text-xs text-[#71717A] tabular-nums">
            {valuation.skuCount} SKUs
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-white p-1 border border-[#E4E4E7]">
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'stock'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Stock ({valuation.skuCount})
          </button>
          <button
            type="button"
            onClick={() => setTab('pos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'pos'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            POs &amp; GRN ({state.purchaseOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('vendors')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'vendors'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Vendors ({state.vendors.length})
          </button>
          <button
            type="button"
            data-testid="stores-tab-recipes"
            onClick={() => setTab('recipes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'recipes'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            Recipe Costing ({recipeMargins.length})
          </button>
        </div>
      </div>

      {toast && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#D4D4D8] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">
            Central Store Valuation
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {formatINR(valuation.totalValuation)}
          </p>
        </div>
        <div className="bg-white border border-amber-300 p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-amber-700">
            Below Reorder Par
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {valuation.lowStockCount} SKUs
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
            Pending GRN POs
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {state.purchaseOrders.filter((p) => p.status !== 'Received (GRN)').length}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
            Approved Suppliers
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {state.vendors.length}
          </p>
        </div>
      </div>

      {/* TAB 1: STOCK LEDGER */}
      {tab === 'stock' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap gap-2">
              {(['All', ...DEPARTMENTS] as const).map((dep) => (
                <button
                  key={dep}
                  type="button"
                  onClick={() => setDeptFilter(dep)}
                  className={`px-3 py-1.5 text-xs border ${
                    deptFilter === dep
                      ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                      : 'bg-white text-[#27272A] border-[#E4E4E7]'
                  }`}
                >
                  {dep}
                </button>
              ))}
            </div>

            <div className="bg-white border border-[#D4D4D8] overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] uppercase tracking-wider">
                    <th className="p-3.5">SKU &amp; Item</th>
                    <th className="p-3.5">Dept</th>
                    <th className="p-3.5 text-right">Stock</th>
                    <th className="p-3.5 text-right">Unit Cost</th>
                    <th className="p-3.5 text-right">Value</th>
                    <th className="p-3.5 text-right">Issue / In</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
                  {filteredStock.map((item) => {
                    const isLow = item.stock <= item.reorderLevel;
                    return (
                      <tr key={item.id} className="hover:bg-[#F4F4F5]">
                        <td className="p-3.5">
                          <p className="text-sm font-medium text-[#09090B]">{item.name}</p>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px]">
                            <span className="font-mono text-[#09090B]">{item.sku}</span>
                            {isLow && (
                              <span className="inline-flex items-center gap-1 text-amber-700">
                                <AlertTriangle className="w-3 h-3" /> Reorder &le; {item.reorderLevel}{' '}
                                {item.unit}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 text-[#52525B]">{item.department}</td>
                        <td className="p-3.5 text-right font-mono text-[#09090B]">
                          {item.stock} {item.unit}
                        </td>
                        <td className="p-3.5 text-right font-mono text-[#52525B]">
                          {formatINR(item.unitCost)}
                        </td>
                        <td className="p-3.5 text-right font-mono text-[#09090B]">
                          {formatINR(item.stock * item.unitCost)}
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateInventoryStock(item.id, -1)}
                              aria-label={`Issue 1 ${item.name}`}
                              className="p-1.5 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateInventoryStock(item.id, 5)}
                              aria-label={`Restock 5 ${item.name}`}
                              className="p-1.5 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]"
                            >
                              <Plus className="w-3 h-3" />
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

          {/* Add New SKU Form */}
          <form
            onSubmit={handleAddSku}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3.5 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B]">
              Add New Store SKU
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[#52525B] mb-1">SKU Code *</label>
                <input
                  type="text"
                  required
                  placeholder="KIT-GHEE-09"
                  value={skuCode}
                  onChange={(e) => setSkuCode(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Department</label>
                <select
                  value={skuDept}
                  onChange={(e) => setSkuDept(e.target.value as InventoryDepartment)}
                  className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Item Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. A2 Bilona Clarified Cow Ghee"
                value={skuName}
                onChange={(e) => setSkuName(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[#52525B] mb-1">Opening Stock</label>
                <input
                  type="number"
                  value={skuStock}
                  onChange={(e) => setSkuStock(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Unit (kg/pcs/L)</label>
                <input
                  type="text"
                  value={skuUnit}
                  onChange={(e) => setSkuUnit(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Unit Cost ₹</label>
                <input
                  type="number"
                  value={skuCost}
                  onChange={(e) => setSkuCost(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Reorder Par</label>
                <input
                  type="number"
                  value={skuReorder}
                  onChange={(e) => setSkuReorder(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Add SKU to Store Ledger
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: PURCHASE ORDERS & GRN */}
      {tab === 'pos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreatePo}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3.5 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B]">
              Issue New Purchase Order (PO)
            </p>
            <div>
              <label className="block text-[#52525B] mb-1">Supplier / Vendor</label>
              <select
                value={poVendorId}
                onChange={(e) => setPoVendorId(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              >
                {state.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.category})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Material / SKU</label>
              <select
                value={poItemId}
                onChange={(e) => setPoItemId(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              >
                {state.inventory.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({formatINR(i.unitCost)}/{i.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[#52525B] mb-1">Order Qty</label>
                <input
                  type="number"
                  min={1}
                  value={poQty}
                  onChange={(e) => setPoQty(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Expected Delivery</label>
                <input
                  type="date"
                  value={poExpectedDate}
                  onChange={(e) => setPoExpectedDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
            </div>
            <button
              type="submit"
              data-testid="create-po-btn"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Generate Approved PO
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3.5">
            {state.purchaseOrders.map((po) => (
              <div
                key={po.id}
                className="bg-white border border-[#E4E4E7] p-5 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E4E7] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[#09090B]">
                        {po.poNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[10px] uppercase tracking-wider border ${
                          po.status === 'Received (GRN)'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : po.status === 'Approved'
                              ? 'bg-sky-50 border-sky-400/45 text-sky-800'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                        }`}
                      >
                        {po.status}
                      </span>
                      {po.grnNumber && (
                        <span className="font-mono text-[10px] text-emerald-700">
                          {po.grnNumber}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-[#09090B] mt-1">{po.vendorName}</p>
                    <p className="text-[#71717A]">
                      Dept: {po.department} · Issued: {po.createdAt} · Expected: {po.expectedDate}
                    </p>
                  </div>

                  <div className="text-right tabular-nums">
                    <p className="font-mono text-base font-semibold text-[#09090B]">
                      {formatINR(po.grandTotal)}
                    </p>
                    <p className="text-[10px] text-[#71717A]">
                      Incl. GST {formatINR(po.gstAmount)}
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  {po.items.map((it) => (
                    <div
                      key={it.inventoryItemId}
                      className="flex justify-between text-[#27272A] tabular-nums"
                    >
                      <span>
                        {it.quantity} {it.unit} × {it.itemName} (@ {formatINR(it.unitCost)})
                      </span>
                      <span className="font-mono">{formatINR(it.total)}</span>
                    </div>
                  ))}
                </div>

                {po.status !== 'Received (GRN)' && (
                  <div className="pt-2 border-t border-[#E4E4E7] flex flex-wrap justify-end gap-2">
                    {po.status === 'Draft' && (
                      <button
                        type="button"
                        onClick={() => updatePoStatus(po.id, 'Approved')}
                        className="px-3.5 py-2 border border-sky-400/45 text-sky-800 hover:bg-sky-50 uppercase tracking-wider font-semibold"
                      >
                        Approve PO
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`receive-grn-${po.poNumber}`}
                      onClick={() => handleReceiveGrn(po.id, po.poNumber)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white uppercase tracking-wider font-semibold"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Receive GRN &amp; Post to Stock + AP
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: VENDOR DIRECTORY */}
      {tab === 'vendors' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddVendor}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B]">
              Onboard New Supplier
            </p>
            <div>
              <label className="block text-[#52525B] mb-1">Vendor Company Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Agartala Fine Dairy & Artisanal Cheese"
                value={venName}
                onChange={(e) => setVenName(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[#52525B] mb-1">Category</label>
                <select
                  value={venCategory}
                  onChange={(e) => setVenCategory(e.target.value as InventoryDepartment)}
                  className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Credit Days</label>
                <input
                  type="number"
                  value={venCreditDays}
                  onChange={(e) => setVenCreditDays(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Contact Person *</label>
              <input
                type="text"
                required
                value={venContact}
                onChange={(e) => setVenContact(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[#52525B] mb-1">Phone</label>
                <input
                  type="tel"
                  value={venPhone}
                  onChange={(e) => setVenPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Email</label>
                <input
                  type="email"
                  value={venEmail}
                  onChange={(e) => setVenEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Supplier GSTIN *</label>
              <input
                type="text"
                required
                placeholder="16AABCV1234K1Z5"
                value={venGstin}
                onChange={(e) => setVenGstin(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">City / Location</label>
              <input
                type="text"
                value={venCity}
                onChange={(e) => setVenCity(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Register Supplier
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
            {state.vendors.map((v) => (
              <div
                key={v.id}
                className="bg-white border border-[#E4E4E7] p-5 space-y-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-[#09090B]">
                      {v.category}
                    </span>
                    <h4 className="font-serif text-lg text-[#09090B] mt-0.5">{v.name}</h4>
                  </div>
                  <span className="font-mono text-[11px] px-2 py-0.5 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]">
                    {v.creditDays}d Credit
                  </span>
                </div>
                <p className="text-[#52525B]">
                  {v.contactPerson} · {v.phone}
                </p>
                <p className="text-[#71717A]">{v.city}</p>
                <p className="font-mono text-[11px] text-emerald-800 pt-2 border-t border-[#E4E4E7]">
                  GSTIN: {v.gstin}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: MENU RECIPE BOM COSTING & AUTO-DEDUCTION PROFITABILITY */}
      {tab === 'recipes' && (
        <div className="bg-white border border-[#D4D4D8] overflow-x-auto" data-testid="recipe-costing-table">
          <div className="px-5 py-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#09090B]">
                Menu Recipe BOM Costing &amp; Live Auto-Stock Deduction
              </h3>
              <p className="text-xs text-[#71717A] mt-0.5">
                Firing kitchen KOTs automatically deducts matched store ingredients and tracks dish food-cost %.
              </p>
            </div>
            <span className="font-mono text-xs text-emerald-700">
              Auto-Deduction: Active on KOT Fire
            </span>
          </div>
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[10px] uppercase tracking-wider text-[#52525B] font-mono">
                <th className="p-3">Menu Dish</th>
                <th className="p-3">Category</th>
                <th className="p-3 text-right">Menu Price</th>
                <th className="p-3 text-right">BOM Cost</th>
                <th className="p-3 text-right">Food Cost %</th>
                <th className="p-3 text-right">Gross Margin</th>
                <th className="p-3">Margin Health</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
              {recipeMargins.map((row) => (
                <tr key={row.menuItemId}>
                  <td className="p-3 font-medium text-[#09090B]">{row.dishName}</td>
                  <td className="p-3 text-[#52525B]">{row.category}</td>
                  <td className="p-3 text-right font-mono">{formatINR(row.sellingPrice)}</td>
                  <td className="p-3 text-right font-mono text-[#52525B]">
                    {formatINR(row.ingredientCost)}
                  </td>
                  <td className="p-3 text-right font-mono font-semibold text-[#09090B]">
                    {row.foodCostPct}%
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-700 font-semibold">
                    {formatINR(row.grossMargin)} ({row.grossMarginPct}%)
                  </td>
                  <td className="p-3">
                    <span
                      className={`font-mono text-[10px] px-2 py-0.5 border ${
                        row.status === 'Healthy'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : row.status === 'Watch'
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
