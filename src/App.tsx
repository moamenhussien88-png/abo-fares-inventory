import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  ChefHat,
  ClipboardCheck,
  FileSpreadsheet,
  Gauge,
  LogOut,
  Menu,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useFactoryServerStore } from './hooks/useFactoryServerStore';
import { ActiveTab } from './types';
import { computeInventoryRow, PERIOD_OPTIONS } from './utils/costing';
import { exportFactoryExcelReport } from './utils/excelExport';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FactoryLoginGate } from './components/FactoryLoginGate';
import { WarehouseStaffPortal } from './components/WarehouseStaffPortal';
import { BranchManagerPortal } from './components/BranchManagerPortal';
import { AccountingClerkPortal } from './components/AccountingClerkPortal';
import { OverviewView } from './components/OverviewView';
import { StocktakingView } from './components/StocktakingView';
import { OverloadView } from './components/OverloadView';
import { RecipesView } from './components/RecipesView';
import { WarehousesView } from './components/WarehousesView';
import { PurchasesView } from './components/PurchasesView';
import { ItemsCatalogView } from './components/ItemsCatalogView';
import { StaffManagementView } from './components/StaffManagementView';
import { ReportsView } from './components/ReportsView';
import { ThemeToggleButton } from './components/ThemeToggleButton';

const NAV_ITEMS: {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'ملخص التكاليف', icon: BarChart3 },
  { id: 'stocktaking', label: 'الجرد والعجوزات', icon: ClipboardCheck },
  { id: 'purchases', label: 'المشتريات والفواتير', icon: Receipt },
  { id: 'overload', label: 'الأوفرلود', icon: Gauge },
  { id: 'recipes', label: 'التصنيع والوصفات', icon: ChefHat },
  { id: 'warehouses', label: 'المخازن والتحويلات', icon: ArrowLeftRight },
  { id: 'items', label: 'كتالوج الأصناف', icon: Package },
  { id: 'staff', label: 'الموظفون والصلاحيات', icon: Users },
  { id: 'reports', label: 'التقارير والنسخ', icon: FileSpreadsheet },
];

export default function App() {
  return (
    <ErrorBoundary>
      <MainWorkspace />
    </ErrorBoundary>
  );
}

function MainWorkspace() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [stocktakingInitialTab, setStocktakingInitialTab] = useState<
    'monthly_table' | 'branch_submissions'
  >('monthly_table');
  const [warehouseInitialSection, setWarehouseInitialSection] = useState<
    'orders_factory' | 'additions' | 'warehouses'
  >('orders_factory');
  const [periodKey, setPeriodKey] = useState<string>('2026-11');
  const [currency, setCurrency] = useState<string>('ج.م');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const {
    user,
    authStatus,
    dataLoaded,
    syncing,
    warehouses,
    items,
    counts,
    recipes,
    transfers,
    batches,
    overloadEntries,
    branchStocktakes,
    branchOrders,
    branchAdditions,
    purchases,
    productOffers,
    staffUsers,
    assignedWarehouse,
    warehouseNames,
    staffItems,
    staffCounts,
    staffTransfers,
    actions,
  } = useFactoryServerStore(periodKey);

  const periodCounts = useMemo(
    () => counts.filter((c) => c.periodKey === periodKey),
    [counts, periodKey]
  );

  const periodTransfers = useMemo(
    () => transfers.filter((t) => t.periodKey === periodKey),
    [transfers, periodKey]
  );

  const periodBatches = useMemo(
    () => batches.filter((b) => b.periodKey === periodKey),
    [batches, periodKey]
  );

  const computedRows = useMemo(() => {
    const whMap = new Map(warehouses.map((w) => [w.id, w]));
    const itMap = new Map(items.map((i) => [i.id, i]));
    return periodCounts.map((rec) =>
      computeInventoryRow(rec, itMap.get(rec.itemId), whMap.get(rec.warehouseId))
    );
  }, [periodCounts, warehouses, items]);

  const pendingBranchCount = useMemo(
    () => branchStocktakes.filter((s) => s.status === 'submitted').length,
    [branchStocktakes]
  );

  const warehouseAttentionCount = useMemo(
    () =>
      branchOrders.filter(
        (o) => o.status === 'pending' || o.status === 'shortage_reported'
      ).length + branchAdditions.filter((a) => a.status === 'recorded').length,
    [branchOrders, branchAdditions]
  );

  const pendingPurchasesCount = useMemo(
    () => purchases.filter((p) => p.status === 'pending_review').length,
    [purchases]
  );

  // 1. Unauthenticated -> Unified Username / Password Login Gate (or First-Run Owner Claim)
  if (!user) {
    return (
      <FactoryLoginGate
        authStatus={authStatus}
        onLogin={actions.login}
        onBootstrapOwner={actions.bootstrapOwner}
      />
    );
  }

  // 2a. Branch Manager Role -> Strictly Isolated Single-Branch Daily/Weekly/Monthly Stocktake & Orders Portal
  if (user.role === 'branch_manager') {
    return (
      <BranchManagerPortal
        user={user}
        periodKey={periodKey}
        onChangePeriod={setPeriodKey}
        assignedWarehouse={assignedWarehouse}
        warehouseNames={warehouseNames}
        items={staffItems}
        counts={staffCounts}
        transfers={staffTransfers}
        branchStocktakes={branchStocktakes}
        branchOrders={branchOrders}
        branchAdditions={branchAdditions}
        syncing={syncing}
        onRefresh={() => actions.refreshWorkspace()}
        onLogout={actions.logout}
        onCreateStocktake={actions.createBranchStocktake}
        onDeleteStocktake={actions.deleteBranchStocktake}
        onCreateBranchItem={actions.createBranchItem}
        onCreateBranchOrder={actions.createBranchOrder}
        onReceiveBranchOrder={actions.receiveBranchOrder}
        onDeleteBranchOrder={actions.deleteBranchOrder}
        onCreateBranchAddition={actions.createBranchAddition}
        onDeleteBranchAddition={actions.deleteBranchAddition}
        onUpdateCount={actions.updateCountRecord}
        onCompleteTransfer={actions.completeTransfer}
      />
    );
  }

  // 2b. Warehouse Staff Role -> Strictly Isolated Warehouse Entry Portal (NO prices/costs/accounting)
  if (user.role === 'warehouse_staff') {
    return (
      <WarehouseStaffPortal
        user={user}
        periodKey={periodKey}
        onChangePeriod={setPeriodKey}
        assignedWarehouse={assignedWarehouse}
        warehouseNames={warehouseNames}
        items={staffItems}
        counts={staffCounts}
        transfers={staffTransfers}
        branchOrders={branchOrders}
        syncing={syncing}
        onRefresh={() => actions.refreshWorkspace()}
        onLogout={actions.logout}
        onUpdateCount={actions.updateCountRecord}
        onCompleteTransfer={actions.completeTransfer}
        onCreateBranchOrder={actions.createBranchOrder}
        onReceiveBranchOrder={actions.receiveBranchOrder}
        onDeleteBranchOrder={actions.deleteBranchOrder}
      />
    );
  }

  // 2c. Accounting Clerk Role -> Strictly Upload-Only Purchases & Invoices (NO viewing/tracking/printing/downloading/comparing)
  if (user.role === 'accounting_clerk') {
    return (
      <AccountingClerkPortal
        user={user}
        periodKey={periodKey}
        onChangePeriod={setPeriodKey}
        warehouses={warehouses}
        items={staffItems}
        onCreatePurchase={actions.createPurchase}
        onLogout={actions.logout}
      />
    );
  }

  // 3. Owner / Accounting Manager Portal -> Full Costing, Variance, Overload, & Staff Control
  if (user.role !== 'owner' && user.role !== 'accountant') {
    return null;
  }

  const activeNavTitle =
    NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'ملخص التكاليف';

  const roleLabel =
    user.role === 'owner' ? 'الأونر — الإدارة العليا' : 'مدير الحسابات';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 flex" dir="rtl">
      {/* Sidebar Navigation (Desktop) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-slate-950 text-slate-100 border-l border-slate-800 sticky top-0 h-screen justify-between">
        <div className="p-5 space-y-6 overflow-y-auto">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-800">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
              alt="شعار أبو فارس السوري"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-lg object-cover border border-slate-700 shrink-0 bg-[#e9dcc4]"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                أبو فارس السوري
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                تكاليف المصنع والمطاعم
              </div>
            </div>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id === 'stocktaking') {
                      setStocktakingInitialTab(
                        pendingBranchCount > 0 ? 'branch_submissions' : 'monthly_table'
                      );
                    }
                    if (item.id === 'warehouses') {
                      setWarehouseInitialSection('orders_factory');
                    }
                    setActiveTab(item.id);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-amber-600 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'stocktaking' && pendingBranchCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num shrink-0">
                      {pendingBranchCount}
                    </span>
                  )}
                  {item.id === 'purchases' && pendingPurchasesCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num shrink-0">
                      {pendingPurchasesCount}
                    </span>
                  )}
                  {item.id === 'warehouses' && warehouseAttentionCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num shrink-0">
                      {warehouseAttentionCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Logged-In Account & Logout */}
        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="px-1.5 space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{roleLabel}</span>
            </div>
            <div className="text-xs font-medium text-white truncate">
              {user.displayName}
            </div>
            <div className="text-[11px] text-slate-400 font-mono-num truncate" dir="ltr">
              @{user.username}
            </div>
          </div>
          <button
            onClick={actions.logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-slate-950 text-white h-full p-5 flex flex-col justify-between z-10 overflow-y-auto">
            <div className="space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <span className="font-bold text-sm">أبو فارس السوري</span>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (item.id === 'stocktaking') {
                          setStocktakingInitialTab(
                            pendingBranchCount > 0 ? 'branch_submissions' : 'monthly_table'
                          );
                        }
                        if (item.id === 'warehouses') {
                          setWarehouseInitialSection('orders_factory');
                        }
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm rounded-lg cursor-pointer ${
                        active ? 'bg-amber-600 text-white font-semibold' : 'text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'stocktaking' && pendingBranchCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num shrink-0">
                          {pendingBranchCount}
                        </span>
                      )}
                      {item.id === 'purchases' && pendingPurchasesCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num shrink-0">
                          {pendingPurchasesCount}
                        </span>
                      )}
                      {item.id === 'warehouses' && warehouseAttentionCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num shrink-0">
                          {warehouseAttentionCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <div className="text-xs font-semibold text-amber-300 truncate">
                {roleLabel} · {user.displayName}
              </div>
              <button
                onClick={actions.logout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs text-slate-300 bg-slate-900 rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 truncate">
                مصنع ومطاعم أبو فارس السوري / {activeNavTitle}
              </div>
              <h1 className="text-lg font-bold text-slate-900 truncate">
                {activeNavTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              value={periodKey}
              onChange={(e) => setPeriodKey(e.target.value)}
              aria-label="الفترة المحاسبية"
              className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              {PERIOD_OPTIONS.map((p) => (
                <option key={p.key} value={p.key}>
                  فترة: {p.label}
                </option>
              ))}
            </select>

            <ThemeToggleButton variant="compact" />

            <button
              type="button"
              onClick={() => actions.refreshWorkspace()}
              disabled={syncing}
              title="تحديث مدخلات المخازن"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">تحديث</span>
            </button>

            <button
              type="button"
              disabled={!dataLoaded}
              onClick={() =>
                exportFactoryExcelReport({
                  periodKey,
                  currency,
                  warehouses,
                  items,
                  rows: computedRows,
                  recipes,
                  transfers: periodTransfers,
                  batches: periodBatches,
                  overloadEntries,
                  branchStocktakes,
                  branchOrders,
                  branchAdditions,
                  purchases,
                  productOffers,
                })
              }
              title="تحميل تقرير مايكروسوفت إكسل (.xlsx)"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تقرير Excel</span>
            </button>

            <button
              onClick={() => {
                setStocktakingInitialTab('monthly_table');
                setActiveTab('stocktaking');
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>اعتماد الجرد</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {!dataLoaded ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-28 bg-white border border-slate-200 rounded-xl"
                  />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  rows={computedRows}
                  warehouses={warehouses}
                  items={items}
                  batches={periodBatches}
                  branchStocktakes={branchStocktakes}
                  branchOrders={branchOrders}
                  branchAdditions={branchAdditions}
                  purchases={purchases}
                  currency={currency}
                  onNavigate={(tab, whId) => {
                    if (whId) setSelectedWarehouseId(whId);
                    if (tab === 'stocktaking') setStocktakingInitialTab('monthly_table');
                    if (tab === 'warehouses') setWarehouseInitialSection('orders_factory');
                    setActiveTab(tab);
                  }}
                  onOpenBranchStocktakes={() => {
                    setStocktakingInitialTab('branch_submissions');
                    setActiveTab('stocktaking');
                  }}
                  onOpenWarehouseTab={(section) => {
                    setWarehouseInitialSection(section);
                    setActiveTab('warehouses');
                  }}
                />
              )}
              {activeTab === 'stocktaking' && (
                <StocktakingView
                  periodKey={periodKey}
                  rows={computedRows}
                  warehouses={warehouses}
                  items={items}
                  branchStocktakes={branchStocktakes}
                  currency={currency}
                  selectedWarehouseId={selectedWarehouseId}
                  initialViewMode={stocktakingInitialTab}
                  onSelectWarehouse={setSelectedWarehouseId}
                  onUpdateCount={actions.updateCountRecord}
                  onCreateCount={actions.createCountRecord}
                  onDeleteCount={actions.deleteCountRecord}
                  onReviewBranchStocktake={actions.reviewBranchStocktake}
                  onDeleteBranchStocktake={actions.deleteBranchStocktake}
                />
              )}
              {activeTab === 'overload' && (
                <OverloadView
                  periodKey={periodKey}
                  rows={computedRows}
                  warehouses={warehouses}
                  items={items}
                  batches={periodBatches}
                  overloadEntries={overloadEntries}
                  currency={currency}
                  onNavigate={(tab, whId) => {
                    if (whId) setSelectedWarehouseId(whId);
                    setActiveTab(tab);
                  }}
                  onCreateOverload={actions.createOverload}
                  onToggleOverload={actions.toggleOverload}
                  onDeleteOverload={actions.deleteOverload}
                />
              )}
              {activeTab === 'recipes' && (
                <RecipesView
                  periodKey={periodKey}
                  recipes={recipes}
                  batches={periodBatches}
                  items={items}
                  productOffers={productOffers}
                  currency={currency}
                  onCreateRecipe={actions.createRecipe}
                  onUpdateRecipe={actions.updateRecipe}
                  onDeleteRecipe={actions.deleteRecipe}
                  onCreateProductOffer={actions.createProductOffer}
                  onDeleteProductOffer={actions.deleteProductOffer}
                  onCreateBatch={actions.createProductionBatch}
                  onCompleteBatch={actions.completeProductionBatch}
                />
              )}
              {activeTab === 'warehouses' && (
                <WarehousesView
                  periodKey={periodKey}
                  warehouses={warehouses}
                  items={items}
                  rows={computedRows}
                  transfers={periodTransfers}
                  branchOrders={branchOrders}
                  branchAdditions={branchAdditions}
                  currency={currency}
                  initialSection={warehouseInitialSection}
                  onOpenWarehouseStock={(whId) => {
                    setSelectedWarehouseId(whId);
                    setActiveTab('stocktaking');
                  }}
                  onCreateWarehouse={actions.createWarehouse}
                  onCreateTransfer={actions.createTransfer}
                  onCompleteTransfer={actions.completeTransfer}
                  onDispatchBranchOrder={actions.dispatchBranchOrder}
                  onDeleteBranchOrder={actions.deleteBranchOrder}
                  onReviewBranchAddition={actions.reviewBranchAddition}
                  onDeleteBranchAddition={actions.deleteBranchAddition}
                />
              )}
              {activeTab === 'purchases' && (
                <PurchasesView
                  periodKey={periodKey}
                  currency={currency}
                  warehouses={warehouses}
                  items={items}
                  recipes={recipes}
                  purchases={purchases}
                  onCreatePurchase={actions.createPurchase}
                  onUpdatePurchase={actions.updatePurchase}
                  onDeletePurchase={actions.deletePurchase}
                />
              )}
              {activeTab === 'items' && (
                <ItemsCatalogView
                  items={items}
                  warehouses={warehouses}
                  periodKey={periodKey}
                  currency={currency}
                  canManageCatalog={
                    user.role === 'owner' || user.role === 'accountant'
                  }
                  onSaveItem={actions.saveItem}
                  onDeleteItem={actions.deleteItem}
                  onBulkImportItems={actions.bulkImportItems}
                  onExtractItemsFromImage={actions.extractItemsFromImage}
                  onCreatePurchase={actions.createPurchase}
                />
              )}
              {activeTab === 'staff' && (
                <StaffManagementView
                  currentUser={user}
                  staffUsers={staffUsers}
                  warehouses={warehouses}
                  items={items}
                  counts={periodCounts}
                  transfers={periodTransfers}
                  onCreateStaff={actions.createStaffUser}
                  onUpdateStaff={actions.updateStaffUser}
                  onDeleteStaff={actions.deleteStaffUser}
                />
              )}
              {activeTab === 'reports' && (
                <ReportsView
                  periodKey={periodKey}
                  currency={currency}
                  onChangeCurrency={setCurrency}
                  warehouses={warehouses}
                  items={items}
                  rows={computedRows}
                  recipes={recipes}
                  transfers={periodTransfers}
                  batches={periodBatches}
                  overloadEntries={overloadEntries}
                  branchStocktakes={branchStocktakes}
                  branchOrders={branchOrders}
                  branchAdditions={branchAdditions}
                  purchases={purchases}
                  productOffers={productOffers}
                  onReseedFactoryData={() => actions.reseedData(periodKey)}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
