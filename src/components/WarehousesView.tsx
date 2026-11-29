import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Eye,
  Factory,
  FileSpreadsheet,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  BranchAdditionType,
  BranchOrderRecord,
  BranchOrderStatus,
  BranchStockAddition,
  ComputedInventoryRow,
  InventoryItem,
  Warehouse,
  WarehouseTransfer,
  WarehouseType,
} from '../types';
import {
  formatCurrency,
  formatNumber,
  WAREHOUSE_TYPE_LABELS,
} from '../utils/costing';
import { exportBranchOrdersExcel } from '../utils/excelExport';

type WarehouseSection = 'orders_factory' | 'additions' | 'warehouses';

const ORDER_STATUS_META: Record<
  BranchOrderStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'بانتظار الصرف من المصنع',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  dispatched: {
    label: 'تم الصرف — بانتظار استلام الفرع',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  received: {
    label: 'تم الاستلام مطابق',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  shortage_reported: {
    label: 'تم الاستلام مع نواقص / فروقات',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
};

const ADDITION_TYPE_META: Record<
  BranchAdditionType,
  { label: string; badgeClass: string }
> = {
  external_purchase: {
    label: 'شراء من برا للمطعم',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  order_surplus: {
    label: 'زيادة من الطلبية احتاجها الفرع',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  stocktake_new_item: {
    label: 'صنف جديد مضاف للجرد',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

interface WarehousesViewProps {
  periodKey: string;
  warehouses: Warehouse[];
  items: InventoryItem[];
  rows: ComputedInventoryRow[];
  transfers: WarehouseTransfer[];
  branchOrders?: BranchOrderRecord[];
  branchAdditions?: BranchStockAddition[];
  currency: string;
  initialSection?: WarehouseSection;
  onOpenWarehouseStock: (whId: string) => void;
  onCreateWarehouse: (
    wh: Omit<Warehouse, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onCreateTransfer: (
    trf: Omit<WarehouseTransfer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    syncCounts: boolean
  ) => Promise<void>;
  onCompleteTransfer: (id: string) => Promise<void>;
  onDispatchBranchOrder?: (
    id: string,
    payload: {
      lines: { itemId: string; dispatchedQty: number; notes?: string }[];
      adminNotes?: string;
      syncFactoryStock?: boolean;
    }
  ) => Promise<void>;
  onDeleteBranchOrder?: (id: string) => Promise<void>;
  onReviewBranchAddition?: (id: string) => Promise<void>;
  onDeleteBranchAddition?: (id: string) => Promise<void>;
}

export const WarehousesView: React.FC<WarehousesViewProps> = ({
  periodKey,
  warehouses,
  items,
  rows,
  transfers,
  branchOrders = [],
  branchAdditions = [],
  currency,
  initialSection = 'orders_factory',
  onOpenWarehouseStock,
  onCreateWarehouse,
  onCreateTransfer,
  onCompleteTransfer,
  onDispatchBranchOrder,
  onDeleteBranchOrder,
  onReviewBranchAddition,
  onDeleteBranchAddition,
}) => {
  const [section, setSection] = useState<WarehouseSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Factory stock & Orders states
  const [factorySearch, setFactorySearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | BranchOrderStatus>('all');
  const [additionFilter, setAdditionFilter] = useState<'all' | BranchAdditionType>('all');

  // Dispatch draft per orderId
  const [dispatchDrafts, setDispatchDrafts] = useState<
    Record<
      string,
      {
        qtyByItem: Record<string, string>;
        adminNotes: string;
        syncFactoryStock: boolean;
      }
    >
  >({});
  const [dispatchingOrderId, setDispatchingOrderId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Warehouse & Transfer modals
  const [showWhModal, setShowWhModal] = useState(false);
  const [showTrfModal, setShowTrfModal] = useState(false);
  const [previewImg, setPreviewImg] = useState<{ src: string; title: string } | null>(null);

  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whType, setWhType] = useState<WarehouseType>('restaurant_branch');
  const [whLocation, setWhLocation] = useState('');
  const [whManager, setWhManager] = useState('');
  const [savingWh, setSavingWh] = useState(false);

  const [fromWh, setFromWh] = useState(warehouses[1]?.id || warehouses[0]?.id || '');
  const [toWh, setToWh] = useState(warehouses[2]?.id || warehouses[1]?.id || '');
  const [trfItemId, setTrfItemId] = useState(items[0]?.id || '');
  const [trfQty, setTrfQty] = useState('50');
  const [trfNotes, setTrfNotes] = useState('');
  const [syncCounts, setSyncCounts] = useState(true);
  const [savingTrf, setSavingTrf] = useState(false);

  const itemsMap = useMemo(() => {
    const m = new Map<string, InventoryItem>();
    items.forEach((i) => m.set(i.id, i));
    return m;
  }, [items]);

  const whMap = useMemo(() => {
    const m = new Map<string, Warehouse>();
    warehouses.forEach((w) => m.set(w.id, w));
    return m;
  }, [warehouses]);

  const warehouseNamesMap = useMemo(() => {
    const rec: Record<string, string> = {};
    warehouses.forEach((w) => {
      rec[w.id] = w.name;
    });
    return rec;
  }, [warehouses]);

  // Identify factory warehouse (مصنع ابو فارس ابيس or first non-branch warehouse)
  const factoryWarehouse = useMemo(() => {
    return (
      warehouses.find((w) => w.id === 'wh_abufares_abis') ||
      warehouses.find((w) => w.type !== 'restaurant_branch') ||
      warehouses[0] ||
      null
    );
  }, [warehouses]);

  const factoryRowsMap = useMemo(() => {
    const map = new Map<string, ComputedInventoryRow>();
    if (!factoryWarehouse) return map;
    for (const r of rows) {
      if (r.record.warehouseId === factoryWarehouse.id) {
        map.set(r.record.itemId, r);
      }
    }
    return map;
  }, [rows, factoryWarehouse]);

  // Sum of pending requested qty per item across open orders
  const pendingRequestedByItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const ord of branchOrders) {
      if (ord.status !== 'pending') continue;
      for (const l of ord.lines) {
        map.set(l.itemId, (map.get(l.itemId) || 0) + l.requestedQty);
      }
    }
    return map;
  }, [branchOrders]);

  const factoryStockRows = useMemo(() => {
    const q = factorySearch.trim().toLowerCase();
    const list = items.map((item) => {
      const row = factoryRowsMap.get(item.id);
      const available = row ? row.availableQty : 0;
      const transfersOut = row ? row.record.transfersOutQty : 0;
      const theoUsage = row ? row.record.theoreticalUsageQty : 0;
      const issuedOut = transfersOut + theoUsage;
      const remaining = row ? row.record.actualEndingQty : 0;
      const pendingReq = pendingRequestedByItem.get(item.id) || 0;
      const projectedNet = remaining - pendingReq;
      return {
        item,
        available,
        transfersOut,
        theoUsage,
        issuedOut,
        remaining,
        pendingReq,
        projectedNet,
        hasFactoryRecord: Boolean(row),
      };
    });

    const filtered = list.filter((entry) => {
      const relevant =
        entry.hasFactoryRecord || entry.pendingReq > 0 || entry.remaining !== 0;
      if (!relevant && !q) return false;
      if (!q) return true;
      return (
        entry.item.name.toLowerCase().includes(q) ||
        entry.item.sku.toLowerCase().includes(q) ||
        entry.item.category.toLowerCase().includes(q)
      );
    });

    return filtered.sort((a, b) => {
      if (b.pendingReq !== a.pendingReq) return b.pendingReq - a.pendingReq;
      return b.available - a.available;
    });
  }, [items, factoryRowsMap, pendingRequestedByItem, factorySearch]);

  const factoryTotals = useMemo(() => {
    return factoryStockRows.reduce(
      (acc, r) => {
        acc.available += r.available;
        acc.issued += r.issuedOut;
        acc.remaining += r.remaining;
        acc.pending += r.pendingReq;
        return acc;
      },
      { available: 0, issued: 0, remaining: 0, pending: 0 }
    );
  }, [factoryStockRows]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'all') return branchOrders;
    return branchOrders.filter((o) => o.status === orderFilter);
  }, [branchOrders, orderFilter]);

  const filteredAdditions = useMemo(() => {
    if (additionFilter === 'all') return branchAdditions;
    return branchAdditions.filter((a) => a.type === additionFilter);
  }, [branchAdditions, additionFilter]);

  const pendingOrdersCount = useMemo(
    () => branchOrders.filter((o) => o.status === 'pending').length,
    [branchOrders]
  );
  const shortageOrdersCount = useMemo(
    () => branchOrders.filter((o) => o.status === 'shortage_reported').length,
    [branchOrders]
  );
  const unreviewedAdditionsCount = useMemo(
    () => branchAdditions.filter((a) => a.status === 'recorded').length,
    [branchAdditions]
  );

  const getOrderDraft = (order: BranchOrderRecord) => {
    const existing = dispatchDrafts[order.id];
    if (existing) return existing;
    const qtyByItem: Record<string, string> = {};
    order.lines.forEach((l) => {
      const def = l.dispatchedQty > 0 ? l.dispatchedQty : l.requestedQty;
      qtyByItem[l.itemId] = String(def);
    });
    return {
      qtyByItem,
      adminNotes: order.adminNotes || '',
      syncFactoryStock: !order.factorySynced,
    };
  };

  const updateOrderLineDraft = (
    order: BranchOrderRecord,
    itemId: string,
    val: string
  ) => {
    const base = getOrderDraft(order);
    setDispatchDrafts((prev) => ({
      ...prev,
      [order.id]: {
        ...base,
        qtyByItem: {
          ...base.qtyByItem,
          [itemId]: val,
        },
      },
    }));
  };

  const updateOrderMetaDraft = (
    order: BranchOrderRecord,
    patch: Partial<{ adminNotes: string; syncFactoryStock: boolean }>
  ) => {
    const base = getOrderDraft(order);
    setDispatchDrafts((prev) => ({
      ...prev,
      [order.id]: {
        ...base,
        ...patch,
      },
    }));
  };

  const handleDispatchOrder = async (order: BranchOrderRecord) => {
    if (!onDispatchBranchOrder) return;
    setActionMessage(null);
    setActionError(null);
    const draft = getOrderDraft(order);
    const lines = order.lines.map((l) => {
      const raw = Number(draft.qtyByItem[l.itemId]);
      return {
        itemId: l.itemId,
        dispatchedQty: Number.isFinite(raw) && raw >= 0 ? raw : 0,
        notes: l.notes,
      };
    });

    setDispatchingOrderId(order.id);
    try {
      await onDispatchBranchOrder(order.id, {
        lines,
        adminNotes: draft.adminNotes.trim(),
        syncFactoryStock: draft.syncFactoryStock,
      });
      setActionMessage(
        `تم اعتماد وصرف الطلبية (${order.orderNo}) وإشعار فرع ${
          warehouseNamesMap[order.warehouseId] || order.warehouseId
        } بالكميات المصروفة.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'تعذر اعتماد صرف الطلبية'
      );
    } finally {
      setDispatchingOrderId(null);
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whName.trim() || !whCode.trim()) return;
    setSavingWh(true);
    try {
      await onCreateWarehouse({
        code: whCode.trim().slice(0, 40),
        name: whName.trim().slice(0, 120),
        type: whType,
        location: whLocation.trim().slice(0, 120),
        managerName: whManager.trim().slice(0, 80),
      });
      setShowWhModal(false);
      setWhCode('');
      setWhName('');
      setWhLocation('');
      setWhManager('');
    } finally {
      setSavingWh(false);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromWh || !toWh || fromWh === toWh || !trfItemId) return;
    const qty = Math.max(0.01, Number(trfQty) || 0);
    const item = itemsMap.get(trfItemId);
    const unitCost = item?.actualAvgCost || 0;
    setSavingTrf(true);

    try {
      await onCreateTransfer(
        {
          referenceNo: `TR-${periodKey.replace('-', '')}-${transfers.length + 1}`,
          periodKey,
          fromWarehouseId: fromWh,
          toWarehouseId: toWh,
          itemId: trfItemId,
          quantity: qty,
          unitCost,
          transferDate: new Date().toISOString().slice(0, 10),
          status: syncCounts ? 'completed' : 'pending',
          notes: trfNotes.trim().slice(0, 240),
        },
        syncCounts
      );
      setShowTrfModal(false);
      setTrfNotes('');
    } finally {
      setSavingTrf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Section Header & Sub-Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSection('orders_factory')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              section === 'orders_factory'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>طلبيات الفروع ومخزون المصنع</span>
            {(pendingOrdersCount > 0 || shortageOrdersCount > 0) && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950 font-mono-num">
                {pendingOrdersCount + shortageOrdersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSection('additions')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              section === 'additions'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>مشتريات وإضافات الفروع</span>
            {unreviewedAdditionsCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-sky-400 text-slate-950 font-mono-num">
                {unreviewedAdditionsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSection('warehouses')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              section === 'warehouses'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>المخازن وأذون التحويل</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branchOrders.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportBranchOrdersExcel({
                  orders: branchOrders,
                  items,
                  warehouseNames: warehouseNamesMap,
                  filename: `abufares_branch_orders_${periodKey}.xlsx`,
                  headerTitle: `طلبيات الفروع من المصنع ومطابقة النواقص — فترة ${periodKey}`,
                  includeReconciliation: true,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>تحميل الطلبيات Excel (.xlsx)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowWhModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة مخزن / فرع</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFromWh(warehouses[1]?.id || warehouses[0]?.id || '');
              setToWh(warehouses[2]?.id || warehouses[0]?.id || '');
              setTrfItemId(items[0]?.id || '');
              setShowTrfModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>إذن تحويل بين المخازن</span>
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium flex items-center justify-between gap-2">
          <span>{actionMessage}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-700 hover:text-red-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: Factory Stock Balance + Branch Requisitions & Reconciliation */}
      {/* ================================================================= */}
      {section === 'orders_factory' && (
        <div className="space-y-6">
          {/* Live Factory Stock Panel: عنده قد ايه / طلع قد ايه / فاضل قد ايه */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Factory className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    جرد مخزن المصنع الحي ({factoryWarehouse?.name || 'مصنع أبو فارس'})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    متابعة ما لدى المصنع من رصيد متاح، والكميات التي خرجت للفروع/التشغيل، والمتبقي الفعلي الآن أمام الطلبيات المعلقة
                  </p>
                </div>
              </div>

              <div className="relative min-w-[230px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={factorySearch}
                  onChange={(e) => setFactorySearch(e.target.value)}
                  placeholder="بحث في أصناف المصنع..."
                  className="w-full pr-9 pl-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200">
              <div className="bg-white border border-slate-200 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">المتاح بالمصنع (أول مدة + وارد)</div>
                <div className="text-lg font-bold font-mono-num text-slate-900 mt-0.5" dir="ltr">
                  {formatNumber(factoryTotals.available)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">الكمية التي خرجت / اتصرفت</div>
                <div className="text-lg font-bold font-mono-num text-sky-700 mt-0.5" dir="ltr">
                  {formatNumber(factoryTotals.issued)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">المتبقي الفعلي بالمصنع الآن</div>
                <div className="text-lg font-bold font-mono-num text-emerald-700 mt-0.5" dir="ltr">
                  {formatNumber(factoryTotals.remaining)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3">
                <div className="text-[11px] text-slate-500">مطلوب في طلبيات بانتظار الصرف</div>
                <div className="text-lg font-bold font-mono-num text-amber-700 mt-0.5" dir="ltr">
                  {formatNumber(factoryTotals.pending)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">الصنف والوحدة</th>
                    <th className="py-2.5 px-3 text-left">الرصيد المتاح بالمصنع</th>
                    <th className="py-2.5 px-3 text-left">طلع منه (صادر + تشغيل)</th>
                    <th className="py-2.5 px-3 text-left">الفاضل الفعلي بالمصنع</th>
                    <th className="py-2.5 px-3 text-left">مطلوب بالطلبيات المعلقة</th>
                    <th className="py-2.5 px-4 text-left">الصافي المتوقع بعد الصرف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {factoryStockRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        لا توجد أصناف مطابقة في جرد المصنع للفترة المحددة
                      </td>
                    </tr>
                  ) : (
                    factoryStockRows.map((entry) => (
                      <tr key={entry.item.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">
                            {entry.item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            <span className="font-mono-num">{entry.item.sku}</span>
                            <span>· {entry.item.unit}</span>
                            {entry.item.addedByName && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[10px]">
                                أضافه الفرع: {entry.item.addedByName}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-800 font-medium" dir="ltr">
                          {formatNumber(entry.available)}
                        </td>
                        <td className="py-2.5 px-3 text-left font-mono-num tabular-nums text-sky-700 font-semibold" dir="ltr">
                          {formatNumber(entry.issuedOut)}
                          {entry.transfersOut > 0 && entry.theoUsage > 0 && (
                            <div className="text-[10px] text-slate-500 font-normal">
                              تحويل {formatNumber(entry.transfersOut)} · تشغيل {formatNumber(entry.theoUsage)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-left font-mono-num tabular-nums text-emerald-700 font-bold" dir="ltr">
                          {formatNumber(entry.remaining)}
                        </td>
                        <td className="py-2.5 px-3 text-left font-mono-num tabular-nums font-semibold text-amber-700" dir="ltr">
                          {entry.pendingReq > 0 ? formatNumber(entry.pendingReq) : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-left font-mono-num tabular-nums font-bold ${
                            entry.projectedNet < 0
                              ? 'text-red-600'
                              : entry.pendingReq > 0
                              ? 'text-slate-900'
                              : 'text-slate-500'
                          }`}
                          dir="ltr"
                        >
                          {formatNumber(entry.projectedNet)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Incoming Branch Orders Queue */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  طلبيات الفروع الواردة للمصنع ومطابقة النواقص
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  يظهر هنا ما كتبه مدير الفرع (الكمية الموجودة لديه + المطلوبة من المصنع)، ويمكنك تحديد الكمية المصروفة وخصمها من جرد المصنع ومراجعة نواقص الاستلام
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `الكل (${branchOrders.length})` },
                    { id: 'pending', label: `بانتظار الصرف (${pendingOrdersCount})` },
                    {
                      id: 'dispatched',
                      label: `تم الصرف (${
                        branchOrders.filter((o) => o.status === 'dispatched').length
                      })`,
                    },
                    {
                      id: 'shortage_reported',
                      label: `يوجد نواقص (${shortageOrdersCount})`,
                    },
                    {
                      id: 'received',
                      label: `مستلم مطابق (${
                        branchOrders.filter((o) => o.status === 'received').length
                      })`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrderFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                      orderFilter === f.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                لا توجد طلبيات فروع في هذا التصنيف حالياً. عند قيام مدير أي فرع بطلب طلبيته من المصنع ستظهر هنا فوراً.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredOrders.map((order) => {
                  const statusMeta = ORDER_STATUS_META[order.status];
                  const draft = getOrderDraft(order);
                  const branchName =
                    warehouseNamesMap[order.warehouseId] || order.warehouseId;
                  const canDispatch =
                    order.status === 'pending' || order.status === 'dispatched';
                  const isFinalized =
                    order.status === 'received' ||
                    order.status === 'shortage_reported';

                  return (
                    <div key={order.id} className="p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num font-bold text-sm text-slate-900">
                              {order.orderNo}
                            </span>
                            <span className="text-sm font-bold text-amber-700">
                              {branchName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold rounded-md border ${statusMeta.badgeClass}`}
                            >
                              {order.status === 'shortage_reported' && (
                                <AlertTriangle className="w-3 h-3" />
                              )}
                              {statusMeta.label}
                            </span>
                            {order.factorySynced && (
                              <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                تم الخصم من جرد المصنع
                              </span>
                            )}
                            {order.branchSynced && (
                              <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-sky-50 text-sky-700 border border-sky-200">
                                تم ترحيل الاستلام للفرع
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-3">
                            <span>تاريخ الطلب: {order.orderDate}</span>
                            <span>مطلوب ليوم: {order.neededByDate}</span>
                            <span>بواسطة: {order.requestedByName}</span>
                            {order.dispatchedByName && (
                              <span>صرفه: {order.dispatchedByName}</span>
                            )}
                            {order.receivedByName && (
                              <span>استلمه: {order.receivedByName}</span>
                            )}
                          </div>
                          {order.notes && (
                            <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 inline-block">
                              ملاحظات الفرع: {order.notes}
                            </div>
                          )}
                        </div>

                        {onDeleteBranchOrder && (
                          <button
                            type="button"
                            onClick={() => onDeleteBranchOrder(order.id)}
                            title="حذف الطلبية"
                            className="p-2 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-right border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                              <th className="py-2 px-3">الصنف</th>
                              <th className="py-2 px-3 text-left">كان بالفرع وقت الطلب</th>
                              <th className="py-2 px-3 text-left">طلبه الفرع</th>
                              <th className="py-2 px-3 text-left">المتوفر بالمصنع</th>
                              <th className="py-2 px-3 text-left">المصروف من المصنع</th>
                              <th className="py-2 px-3 text-left">المستلم بالفرع</th>
                              <th className="py-2 px-3 text-left">النواقص / الفائض</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {order.lines.map((line) => {
                              const item = itemsMap.get(line.itemId);
                              const fRow = factoryRowsMap.get(line.itemId);
                              const liveFactoryRem = fRow
                                ? fRow.record.actualEndingQty
                                : 0;
                              const draftDispNum = Number(
                                draft.qtyByItem[line.itemId] ?? line.dispatchedQty
                              );
                              const effectiveDisp = canDispatch
                                ? Number.isFinite(draftDispNum)
                                  ? draftDispNum
                                  : 0
                                : line.dispatchedQty;
                              const diffFromReq = isFinalized
                                ? line.receivedQty - line.requestedQty
                                : 0;
                              const diffFromDisp = isFinalized
                                ? line.receivedQty - line.dispatchedQty
                                : 0;

                              return (
                                <tr key={line.itemId}>
                                  <td className="py-2 px-3">
                                    <div className="font-semibold text-slate-900">
                                      {item?.name || line.itemId}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {item?.unit || 'وحدة'}
                                      {line.notes ? ` · ${line.notes}` : ''}
                                    </div>
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums text-slate-700"
                                    dir="ltr"
                                  >
                                    {formatNumber(line.branchOnHandQty)}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums font-bold text-slate-900"
                                    dir="ltr"
                                  >
                                    {formatNumber(line.requestedQty)}
                                  </td>
                                  <td className="py-2 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                                    <div className="font-semibold text-emerald-700">
                                      {formatNumber(liveFactoryRem)}
                                    </div>
                                    {canDispatch && !order.factorySynced && (
                                      <div
                                        className={`text-[10px] ${
                                          liveFactoryRem - effectiveDisp < 0
                                            ? 'text-red-600 font-semibold'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        بعد الصرف: {formatNumber(liveFactoryRem - effectiveDisp)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                                    {canDispatch ? (
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={draft.qtyByItem[line.itemId] ?? ''}
                                        onChange={(e) =>
                                          updateOrderLineDraft(
                                            order,
                                            line.itemId,
                                            e.target.value
                                          )
                                        }
                                        className="w-24 px-2 py-1 text-left text-xs font-mono-num border border-slate-300 rounded-md bg-white"
                                      />
                                    ) : (
                                      <span className="font-semibold text-slate-800">
                                        {formatNumber(line.dispatchedQty)}
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900"
                                    dir="ltr"
                                  >
                                    {isFinalized ? formatNumber(line.receivedQty) : '—'}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums"
                                    dir="ltr"
                                  >
                                    {!isFinalized ? (
                                      <span className="text-slate-400">بانتظار الاستلام</span>
                                    ) : diffFromReq === 0 && diffFromDisp === 0 ? (
                                      <span className="text-emerald-700 font-semibold">
                                        مطابق
                                      </span>
                                    ) : (
                                      <div className="space-y-0.5">
                                        {diffFromReq !== 0 && (
                                          <div
                                            className={`font-bold ${
                                              diffFromReq < 0
                                                ? 'text-red-600'
                                                : 'text-amber-700'
                                            }`}
                                          >
                                            عن الطلب: {diffFromReq > 0 ? '+' : ''}
                                            {formatNumber(diffFromReq)}
                                          </div>
                                        )}
                                        {diffFromDisp !== 0 && (
                                          <div
                                            className={`text-[11px] font-semibold ${
                                              diffFromDisp < 0
                                                ? 'text-red-600'
                                                : 'text-sky-700'
                                            }`}
                                          >
                                            عن المصروف: {diffFromDisp > 0 ? '+' : ''}
                                            {formatNumber(diffFromDisp)}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {canDispatch && onDispatchBranchOrder && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex-1 min-w-[240px] space-y-2">
                            <input
                              type="text"
                              maxLength={300}
                              value={draft.adminNotes}
                              onChange={(e) =>
                                updateOrderMetaDraft(order, {
                                  adminNotes: e.target.value,
                                })
                              }
                              placeholder="ملاحظات الإدارة أو المصنع للفرع (اختياري)..."
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.syncFactoryStock}
                                disabled={order.factorySynced}
                                onChange={(e) =>
                                  updateOrderMetaDraft(order, {
                                    syncFactoryStock: e.target.checked,
                                  })
                                }
                                className="rounded border-slate-300"
                              />
                              <span>
                                {order.factorySynced
                                  ? 'تم خصم الكمية من جرد المصنع وتسجيل إذن التحويل مسبقاً'
                                  : 'خصم الكمية المصروفة من جرد المصنع وتسجيل إذن تحويل تلقائياً للفرع'}
                              </span>
                            </label>
                          </div>

                          <button
                            type="button"
                            disabled={dispatchingOrderId === order.id}
                            onClick={() => handleDispatchOrder(order)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>
                              {dispatchingOrderId === order.id
                                ? 'جاري الصرف...'
                                : order.status === 'dispatched'
                                ? 'تحديث الكميات المصروفة'
                                : 'اعتماد الصرف والإرسال للفرع'}
                            </span>
                          </button>
                        </div>
                      )}

                      {order.adminNotes && isFinalized && (
                        <div className="text-xs text-slate-600">
                          ملاحظات المصنع: <span className="font-medium">{order.adminNotes}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: Branch External Purchases, Order Surpluses & New Items     */}
      {/* ================================================================= */}
      {section === 'additions' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                سجل مشتريات الفروع الخارجية والأصناف المضافة والزيادات
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                أي صنف يشتريه مدير الفرع من خارج المصنع، أو يستلمه زيادة عن الطلبية، أو يضيفه للجرد يظهر هنا للإدارة للمراجعة والاعتماد
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `الكل (${branchAdditions.length})` },
                  { id: 'external_purchase', label: 'شراء من برا' },
                  { id: 'order_surplus', label: 'زيادة من الطلبية' },
                  { id: 'stocktake_new_item', label: 'صنف جديد للجرد' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAdditionFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                    additionFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">الفرع / المطعم</th>
                  <th className="py-3 px-3">النوع</th>
                  <th className="py-3 px-3">الصنف</th>
                  <th className="py-3 px-3 text-left">الكمية المضافة</th>
                  <th className="py-3 px-3">البيان / المصدر</th>
                  <th className="py-3 px-3">التاريخ والمسؤول</th>
                  <th className="py-3 px-3 text-center">الحالة</th>
                  <th className="py-3 px-4 text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredAdditions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      لا توجد إضافات أو مشتريات خارجية مسجلة من الفروع حتى الآن
                    </td>
                  </tr>
                ) : (
                  filteredAdditions.map((add) => {
                    const item = itemsMap.get(add.itemId);
                    const meta = ADDITION_TYPE_META[add.type];
                    const branchName =
                      warehouseNamesMap[add.warehouseId] || add.warehouseId;
                    return (
                      <tr key={add.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {branchName}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900">
                            {item?.name || add.itemId}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span>{item?.unit || 'وحدة'}</span>
                            {item?.addedByName && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[10px]">
                                أضافه: {item.addedByName}
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className="py-3 px-3 text-left font-mono-num tabular-nums font-bold text-emerald-700"
                          dir="ltr"
                        >
                          +{formatNumber(add.quantity)} {item?.unit || ''}
                        </td>
                        <td className="py-3 px-3 max-w-xs">
                          <div className="font-medium text-slate-800">{add.sourceNote}</div>
                          {(add.invoiceNo || (add.invoiceAmount ?? 0) > 0) && (
                            <div className="text-[11px] text-amber-800 font-semibold font-mono-num mt-0.5 flex flex-wrap items-center gap-2">
                              {add.invoiceNo && <span>فاتورة: #{add.invoiceNo}</span>}
                              {(add.invoiceAmount ?? 0) > 0 && (
                                <span dir="ltr">{formatCurrency(add.invoiceAmount || 0, currency)}</span>
                              )}
                            </div>
                          )}
                          {add.invoiceImageData && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImg({
                                  src: add.invoiceImageData!,
                                  title: `${add.invoiceNo ? `فاتورة ${add.invoiceNo} — ` : ''}${
                                    item?.name || add.itemId
                                  }`,
                                })
                              }
                              className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold text-sky-700 bg-sky-50 border border-sky-200 rounded-md hover:bg-sky-100 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>عرض صورة الفاتورة</span>
                            </button>
                          )}
                          {add.notes && (
                            <div className="text-[11px] text-slate-500 mt-0.5">{add.notes}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          <div className="font-mono-num" dir="ltr">
                            {add.additionDate}
                          </div>
                          <div className="text-[11px]">{add.submittedByName}</div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              add.status === 'reviewed'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {add.status === 'reviewed'
                              ? 'تمت المراجعة'
                              : 'بانتظار المراجعة'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {onReviewBranchAddition && (
                              <button
                                type="button"
                                onClick={() => onReviewBranchAddition(add.id)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer whitespace-nowrap ${
                                  add.status === 'reviewed'
                                    ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                    : 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                                }`}
                              >
                                {add.status === 'reviewed' ? 'إلغاء الاعتماد' : 'اعتماد المراجعة'}
                              </button>
                            )}
                            {onDeleteBranchAddition && (
                              <button
                                type="button"
                                onClick={() => onDeleteBranchAddition(add.id)}
                                title="حذف السجل"
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: Existing Warehouses Grid & Internal Transfers Log          */}
      {/* ================================================================= */}
      {section === 'warehouses' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {warehouses.map((wh) => {
              const whRows = rows.filter((r) => r.record.warehouseId === wh.id);
              const totalEndValue = whRows.reduce((s, r) => s + r.actualEndingValue, 0);
              const totalShortage = whRows.reduce((s, r) => s + r.shortageValue, 0);

              return (
                <div
                  key={wh.id}
                  onClick={() => onOpenWarehouseStock(wh.id)}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 hover:border-amber-400 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="text-[11px] font-mono-num text-slate-500">
                        {wh.code} · {WAREHOUSE_TYPE_LABELS[wh.type]}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {wh.name}
                      </h3>
                    </div>
                    <Building2 className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                  </div>

                  <div className="text-xs text-slate-500">
                    {wh.location} · المسؤول: {wh.managerName}
                  </div>

                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500">قيمة آخر المدة</div>
                      <div
                        className="font-mono-num tabular-nums font-bold text-slate-900 mt-0.5"
                        dir="ltr"
                      >
                        {formatCurrency(totalEndValue, currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">صافي العجوزات</div>
                      <div
                        className={`font-mono-num tabular-nums font-bold mt-0.5 ${
                          totalShortage > 0 ? 'text-red-600' : 'text-emerald-600'
                        }`}
                        dir="ltr"
                      >
                        {formatCurrency(totalShortage, currency)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-slate-500" />
              <h3 className="text-base font-bold text-slate-900">
                سجل أذون التحويل والصرف بين المصنع والفروع
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">رقم الإذن والتاريخ</th>
                    <th className="py-3 px-3">من مخزن</th>
                    <th className="py-3 px-3">إلى مخزن</th>
                    <th className="py-3 px-3">الصنف</th>
                    <th className="py-3 px-3 text-left">الكمية</th>
                    <th className="py-3 px-3 text-left">القيمة</th>
                    <th className="py-3 px-4 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {transfers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        لا توجد تحويلات مسجلة
                      </td>
                    </tr>
                  ) : (
                    transfers.map((t) => {
                      const item = itemsMap.get(t.itemId);
                      const fromName = whMap.get(t.fromWarehouseId)?.name || t.fromWarehouseId;
                      const toName = whMap.get(t.toWarehouseId)?.name || t.toWarehouseId;
                      return (
                        <tr key={t.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-mono-num font-semibold text-slate-900 text-xs">
                              {t.referenceNo}
                            </div>
                            <div className="text-xs text-slate-500">{t.transferDate}</div>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-700">{fromName}</td>
                          <td className="py-3 px-3 text-xs font-medium text-slate-900">{toName}</td>
                          <td className="py-3 px-3 text-xs">
                            <div className="font-semibold text-slate-800">{item?.name || t.itemId}</div>
                            <div className="text-[11px] text-slate-500">{t.notes}</div>
                          </td>
                          <td
                            className="py-3 px-3 text-left font-mono-num tabular-nums text-xs font-semibold"
                            dir="ltr"
                          >
                            {formatNumber(t.quantity)} {item?.unit || ''}
                          </td>
                          <td
                            className="py-3 px-3 text-left font-mono-num tabular-nums text-xs font-semibold text-slate-900"
                            dir="ltr"
                          >
                            {formatCurrency(t.quantity * t.unitCost, currency)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {t.status === 'completed' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>مكتمل</span>
                              </span>
                            ) : (
                              <button
                                onClick={() => onCompleteTransfer(t.id)}
                                className="px-3 py-1 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 cursor-pointer whitespace-nowrap"
                              >
                                تأكيد الاستلام
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Warehouse */}
      {showWhModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">إضافة مخزن أو فرع جديد</h3>
              <button
                onClick={() => setShowWhModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateWarehouse} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">الكود</label>
                  <input
                    required
                    placeholder="WH-RES-03"
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">النوع</label>
                  <select
                    value={whType}
                    onChange={(e) => setWhType(e.target.value as WarehouseType)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="factory_raw">مخزن خامات المصنع</option>
                    <option value="factory_finished">مخزن إنتاج المصنع التام</option>
                    <option value="restaurant_branch">مخزن فرع مطعم</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم المخزن / الفرع
                </label>
                <input
                  required
                  placeholder="مخزن مطعم أبو فارس — فرع التجمع"
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">العنوان</label>
                <input
                  required
                  value={whLocation}
                  onChange={(e) => setWhLocation(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  أمين المخزن / المسؤول
                </label>
                <input
                  required
                  value={whManager}
                  onChange={(e) => setWhManager(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowWhModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingWh}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  {savingWh ? 'جاري الحفظ...' : 'حفظ المخزن'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create Transfer */}
      {showTrfModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">إذن تحويل مخزني جديد</h3>
              <button
                onClick={() => setShowTrfModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTransfer} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    من مخزن (المُرسل)
                  </label>
                  <select
                    required
                    value={fromWh}
                    onChange={(e) => setFromWh(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    إلى مخزن (المُستلم)
                  </label>
                  <select
                    required
                    value={toWh}
                    onChange={(e) => setToWh(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">الصنف</label>
                  <select
                    required
                    value={trfItemId}
                    onChange={(e) => setTrfItemId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الكمية المحولة
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={trfQty}
                    onChange={(e) => setTrfQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ملاحظات</label>
                <input
                  type="text"
                  maxLength={240}
                  value={trfNotes}
                  onChange={(e) => setTrfNotes(e.target.value)}
                  placeholder="تفاصيل الشحنة أو السيارة..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncCounts}
                  onChange={(e) => setSyncCounts(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  ترحيل الكمية تلقائياً إلى رصيد التحويلات الصادرة والواردة في شاشة الجرد
                </span>
              </label>

              {fromWh === toWh && (
                <div className="text-xs text-red-600">
                  يجب اختيار مخزن مختلف للتحويل إليه.
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTrfModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingTrf || fromWh === toWh}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {savingTrf ? 'جاري التنفيذ...' : 'اعتماد وتنفيذ التحويل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Photo Lightbox */}
      {previewImg && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="text-sm font-bold text-slate-900 truncate">{previewImg.title}</div>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[75vh] overflow-auto flex items-center justify-center bg-slate-100 rounded-lg p-2">
              <img
                src={previewImg.src}
                alt={previewImg.title}
                className="max-w-full max-h-[70vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
