import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Truck,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import {
  StaffSanitizedCount,
  StaffSanitizedItem,
  StaffSanitizedTransfer,
} from '../hooks/useFactoryServerStore';
import {
  AuthUser,
  BranchOrderRecord,
  BranchOrderStatus,
  VarianceReason,
  Warehouse,
} from '../types';
import {
  formatNumber,
  PERIOD_OPTIONS,
  VARIANCE_REASON_LABELS,
} from '../utils/costing';
import { exportBranchOrdersExcel } from '../utils/excelExport';
import { ThemeToggleButton } from './ThemeToggleButton';

interface WarehouseStaffPortalProps {
  user: AuthUser;
  periodKey: string;
  onChangePeriod: (p: string) => void;
  assignedWarehouse: Warehouse | null;
  warehouseNames: Record<string, string>;
  items: StaffSanitizedItem[];
  counts: StaffSanitizedCount[];
  transfers: StaffSanitizedTransfer[];
  branchOrders: BranchOrderRecord[];
  syncing: boolean;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  onUpdateCount: (
    id: string,
    patch: Partial<{
      purchasesInQty: number;
      transfersOutQty: number;
      actualEndingQty: number;
      varianceReason: VarianceReason;
      notes: string;
    }>
  ) => Promise<void>;
  onCompleteTransfer: (id: string) => Promise<void>;
  onCreateBranchOrder: (payload: {
    periodKey: string;
    orderDate: string;
    neededByDate: string;
    notes: string;
    lines: {
      itemId: string;
      branchOnHandQty: number;
      requestedQty: number;
      notes: string;
    }[];
  }) => Promise<void>;
  onReceiveBranchOrder: (
    id: string,
    payload: {
      lines: { itemId: string; receivedQty: number; notes?: string }[];
      extraItems?: { itemId: string; receivedQty: number; notes?: string }[];
      notes?: string;
    }
  ) => Promise<void>;
  onDeleteBranchOrder: (id: string) => Promise<void>;
}

const ORDER_STATUS_META: Record<
  BranchOrderStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'بانتظار صرف المصنع',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  dispatched: {
    label: 'تم الصرف — بانتظار استلامك',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  received: {
    label: 'تم تسجيل الاستلام وإرساله للإدارة',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  shortage_reported: {
    label: 'تم تسجيل الاستلام وإرساله للإدارة',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

export const WarehouseStaffPortal: React.FC<WarehouseStaffPortalProps> = ({
  user,
  periodKey,
  onChangePeriod,
  assignedWarehouse,
  warehouseNames,
  items,
  counts,
  transfers,
  branchOrders,
  syncing,
  onRefresh,
  onLogout,
  onUpdateCount,
  onCompleteTransfer,
  onCreateBranchOrder,
  onReceiveBranchOrder,
  onDeleteBranchOrder,
}) => {
  const [subTab, setSubTab] = useState<'counts' | 'orders' | 'transfers'>('counts');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'audited'>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const itemsMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const countsByItem = useMemo(
    () => new Map(counts.map((c) => [c.itemId, c])),
    [counts]
  );
  const categories = useMemo(
    () => Array.from(new Set(items.map((i) => i.category))),
    [items]
  );

  // Orders drafting & blind receipt state
  const todayStr = new Date().toISOString().slice(0, 10);
  const [orderDate, setOrderDate] = useState(todayStr);
  const [neededByDate, setNeededByDate] = useState(todayStr);
  const [orderNotes, setOrderNotes] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderCatFilter, setOrderCatFilter] = useState('all');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const [orderDrafts, setOrderDrafts] = useState<
    Record<string, { onHandQty: string; requestedQty: string; notes: string }>
  >(() => {
    const m: Record<string, { onHandQty: string; requestedQty: string; notes: string }> =
      {};
    for (const it of items) {
      const ex = countsByItem.get(it.id);
      m[it.id] = {
        onHandQty: ex ? String(ex.actualEndingQty) : '0',
        requestedQty: '',
        notes: '',
      };
    }
    return m;
  });

  React.useEffect(() => {
    setOrderDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const it of items) {
        if (!next[it.id]) {
          const ex = countsByItem.get(it.id);
          next[it.id] = {
            onHandQty: ex ? String(ex.actualEndingQty) : '0',
            requestedQty: '',
            notes: '',
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items, countsByItem]);

  const updateOrderDraft = (
    itemId: string,
    patch: Partial<{ onHandQty: string; requestedQty: string; notes: string }>
  ) => {
    setOrderDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...(prev[itemId] || { onHandQty: '0', requestedQty: '', notes: '' }),
        ...patch,
      },
    }));
  };

  const filteredOrderItems = useMemo(() => {
    return items.filter((it) => {
      if (orderCatFilter !== 'all' && it.category !== orderCatFilter) return false;
      if (orderSearch.trim()) {
        const q = orderSearch.trim().toLowerCase();
        if (
          !it.name.toLowerCase().includes(q) &&
          !it.sku.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [items, orderCatFilter, orderSearch]);

  const preparedOrderLines = useMemo(() => {
    return items
      .map((it) => {
        const d = orderDrafts[it.id];
        if (!d) return null;
        const reqQty = Number(d.requestedQty);
        if (!Number.isFinite(reqQty) || reqQty <= 0) return null;
        return {
          itemId: it.id,
          branchOnHandQty: Math.max(0, Number(d.onHandQty) || 0),
          requestedQty: reqQty,
          notes: d.notes.trim(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [items, orderDrafts]);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    if (preparedOrderLines.length === 0) {
      setErrorMsg('يرجى إدخال الكمية المطلوبة لصنف واحد على الأقل.');
      return;
    }
    setSubmittingOrder(true);
    try {
      await onCreateBranchOrder({
        periodKey,
        orderDate,
        neededByDate,
        notes: orderNotes.trim(),
        lines: preparedOrderLines,
      });
      setOrderNotes('');
      setOrderDrafts((prev) => {
        const cleared = { ...prev };
        for (const k of Object.keys(cleared)) {
          cleared[k] = { ...cleared[k], requestedQty: '', notes: '' };
        }
        return cleared;
      });
      setFeedback(
        `تم إرسال طلبية المخزن (${preparedOrderLines.length} صنف) إلى المصنع والإدارة بنجاح.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الطلبية');
    } finally {
      setSubmittingOrder(false);
    }
  };

  // Blind Receipt State (no dispatchedQty / no shortage diffs shown)
  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [receiveQtyDrafts, setReceiveQtyDrafts] = useState<
    Record<string, { receivedQty: string; notes: string }>
  >({});
  const [receiveExtraLines, setReceiveExtraLines] = useState<
    { itemId: string; receivedQty: string; notes: string }[]
  >([]);
  const [extraItemPickerId, setExtraItemPickerId] = useState<string>('');
  const [extraItemPickerQty, setExtraItemPickerQty] = useState<string>('');
  const [extraItemPickerNotes, setExtraItemPickerNotes] = useState<string>('');
  const [receiveOrderNotes, setReceiveOrderNotes] = useState<string>('');
  const [confirmingReceive, setConfirmingReceive] = useState(false);

  const openReceiveOrderPanel = (ord: BranchOrderRecord) => {
    setReceivingOrderId(ord.id);
    const map: Record<string, { receivedQty: string; notes: string }> = {};
    ord.lines.forEach((l) => {
      // Leave receivedQty empty for blind physical count
      map[l.itemId] = { receivedQty: '', notes: l.notes || '' };
    });
    setReceiveQtyDrafts(map);
    setReceiveExtraLines([]);
    setExtraItemPickerId(items[0]?.id || '');
    setExtraItemPickerQty('');
    setExtraItemPickerNotes('');
    setReceiveOrderNotes('');
  };

  const handleConfirmReceiveOrder = async (ord: BranchOrderRecord) => {
    setErrorMsg(null);
    setFeedback(null);
    setConfirmingReceive(true);
    try {
      await onReceiveBranchOrder(ord.id, {
        lines: ord.lines.map((l) => {
          const d = receiveQtyDrafts[l.itemId];
          return {
            itemId: l.itemId,
            receivedQty: Math.max(0, Number(d?.receivedQty) || 0),
            notes: d?.notes?.trim() || '',
          };
        }),
        extraItems: receiveExtraLines
          .filter((ex) => ex.itemId && Number(ex.receivedQty) > 0)
          .map((ex) => ({
            itemId: ex.itemId,
            receivedQty: Math.max(0, Number(ex.receivedQty) || 0),
            notes: ex.notes.trim(),
          })),
        notes: receiveOrderNotes.trim(),
      });
      setReceivingOrderId(null);
      setFeedback(
        `تم تسجيل الكميات المستلمة فعلياً للطلبية رقم ${ord.orderNo} وإرسالها للإدارة.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر اعتماد الاستلام');
    } finally {
      setConfirmingReceive(false);
    }
  };

  const dispatchedOrdersCount = useMemo(
    () => branchOrders.filter((o) => o.status === 'dispatched').length,
    [branchOrders]
  );

  const filteredCounts = useMemo(() => {
    return counts.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const it = itemsMap.get(c.itemId);
        if (
          !(it?.name || '').toLowerCase().includes(q) &&
          !(it?.sku || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [counts, statusFilter, search, itemsMap]);

  const handleFieldUpdate = async (
    row: StaffSanitizedCount,
    patch: Partial<{
      purchasesInQty: number;
      transfersOutQty: number;
      actualEndingQty: number;
      varianceReason: VarianceReason;
      notes: string;
    }>
  ) => {
    if (row.status === 'audited') return;
    setSavingId(row.id);
    setFeedback(null);
    try {
      await onUpdateCount(row.id, patch);
      setFeedback('تم حفظ الكمية وإرسالها للإدارة بنجاح');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'تعذر حفظ التعديل');
    } finally {
      setSavingId(null);
    }
  };

  const pendingIncomingCount = transfers.filter(
    (t) =>
      t.status === 'pending' &&
      assignedWarehouse &&
      t.toWarehouseId === assignedWarehouse.id
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 flex flex-col" dir="rtl">
      {/* Top Staff Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
              alt="شعار أبو فارس السوري"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-lg object-cover border border-slate-700 shrink-0 bg-[#e9dcc4]"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                بوابة أمين المخزن — أبو فارس السوري
              </div>
              <div className="text-xs text-slate-300 truncate flex items-center gap-2">
                <span>{user.displayName}</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-medium">
                  {assignedWarehouse?.name || 'مخزن مخصص'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={periodKey}
              onChange={(e) => onChangePeriod(e.target.value)}
              aria-label="الفترة"
              className="px-3 py-2 text-xs font-semibold bg-slate-900 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              {PERIOD_OPTIONS.map((p) => (
                <option key={p.key} value={p.key}>
                  فترة: {p.label}
                </option>
              ))}
            </select>

            <ThemeToggleButton variant="dark-header" />

            <button
              type="button"
              onClick={() => onRefresh()}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-5">
        {/* Warehouse Scope Summary Strip (No Financial Data) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-700 shrink-0">
              <WarehouseIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">
                {assignedWarehouse?.name || 'المخزن المخصص لك'}
              </h2>
              <p className="text-xs text-slate-500">
                {assignedWarehouse?.location || ''} · هذه الشاشة مخصصة لتسجيل الجرد
                الفعلي والكميات اليومية فقط؛ تُرسل الأرقام تلقائياً للإدارة للمراجعة
                والاعتماد.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('counts')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'counts'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>تسجيل الجرد والكميات ({counts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'orders'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>طلبيات المصنع والاستلام ({branchOrders.length})</span>
              {dispatchedOrdersCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-sky-600 text-white font-mono-num">
                  {dispatchedOrdersCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('transfers')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'transfers'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>
                التحويلات ({transfers.length}
                {pendingIncomingCount > 0 ? ` · ${pendingIncomingCount} قيد الاستلام` : ''})
              </span>
            </button>
          </div>
        </div>

        {feedback && (
          <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center justify-between">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700 flex items-center justify-between">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {subTab === 'counts' ? (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="بحث باسم الصنف أو الكود..."
                    className="pr-9 pl-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'open', label: 'مفتوح للتعديل' },
                      { id: 'audited', label: 'معتمد ومغلق' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatusFilter(st.id)}
                      className={`px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        statusFilter === st.id
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-xs text-slate-500">
                إضافة الأصناف وحذفها متاح للأونر ومدير الحسابات فقط
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">الصنف والوحدة</th>
                      <th className="py-3 px-3 text-left">الوارد المستلم بالمخزن</th>
                      <th className="py-3 px-3 text-left">المنصرف / التجهيز</th>
                      <th className="py-3 px-3 text-left">جرد آخر المدة الفعلي</th>
                      <th className="py-3 px-3">السبب التشغيلي</th>
                      <th className="py-3 px-3">ملاحظات أمين المخزن</th>
                      <th className="py-3 px-4 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredCounts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-12 text-center text-slate-500 text-sm"
                        >
                          لا توجد أصناف مضافة في مخزنك لهذه الفترة بعد؛ يتم إضافة الأصناف من
                          قبل الأونر أو مدير الحسابات.
                        </td>
                      </tr>
                    ) : (
                      filteredCounts.map((row) => {
                        const it = itemsMap.get(row.itemId);
                        const locked = row.status === 'audited';
                        const isSaving = savingId === row.id;
                        return (
                          <tr
                            key={row.id}
                            className={`hover:bg-slate-50/70 ${
                              locked ? 'bg-slate-50/50' : ''
                            }`}
                          >
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">
                                {it?.name || row.itemId}
                              </div>
                              <div className="text-xs text-slate-500">
                                {it?.sku || ''} · الوحدة: {it?.unit || 'وحدة'}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-left">
                              <StaffQtyInput
                                value={row.purchasesInQty}
                                disabled={locked || isSaving}
                                onCommit={(val) =>
                                  handleFieldUpdate(row, { purchasesInQty: val })
                                }
                              />
                            </td>

                            <td className="py-2.5 px-3 text-left">
                              <StaffQtyInput
                                value={row.transfersOutQty}
                                disabled={locked || isSaving}
                                onCommit={(val) =>
                                  handleFieldUpdate(row, { transfersOutQty: val })
                                }
                              />
                            </td>

                            <td className="py-2.5 px-3 text-left">
                              <StaffQtyInput
                                value={row.actualEndingQty}
                                disabled={locked || isSaving}
                                highlight
                                onCommit={(val) =>
                                  handleFieldUpdate(row, { actualEndingQty: val })
                                }
                              />
                            </td>

                            <td className="py-2.5 px-3">
                              <select
                                value={row.varianceReason}
                                disabled={locked || isSaving}
                                onChange={(e) =>
                                  handleFieldUpdate(row, {
                                    varianceReason: e.target.value as VarianceReason,
                                  })
                                }
                                className="w-36 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md disabled:bg-slate-100"
                              >
                                {(
                                  Object.keys(VARIANCE_REASON_LABELS) as VarianceReason[]
                                ).map((k) => (
                                  <option key={k} value={k}>
                                    {VARIANCE_REASON_LABELS[k]}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="py-2.5 px-3">
                              <StaffNotesInput
                                value={row.notes}
                                disabled={locked || isSaving}
                                onCommit={(val) => handleFieldUpdate(row, { notes: val })}
                              />
                            </td>

                            <td className="py-2.5 px-4 text-center">
                              {locked ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>معتمد ومغلق</span>
                                </span>
                              ) : (
                                <span className="text-xs font-medium text-amber-700">
                                  مفتوح للإدخال
                                </span>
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
        ) : subTab === 'orders' ? (
          <div className="space-y-6">
            {/* Create Order Form (Warehouse Staff) */}
            <form onSubmit={handleSubmitOrder} className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    طلبية احتياجات {assignedWarehouse?.name || 'المخزن'} من المصنع
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    سجّل المتوفر لديك حالياً والكمية المطلوبة من المصنع، لإرسالها للأونر ومدير الحسابات.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تاريخ الطلب
                    </label>
                    <input
                      type="date"
                      required
                      dir="ltr"
                      value={orderDate}
                      onChange={(e) => setOrderDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تاريخ التوريد المطلوب
                    </label>
                    <input
                      type="date"
                      required
                      dir="ltr"
                      value={neededByDate}
                      onChange={(e) => setNeededByDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ملاحظات الطلبية (اختياري)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="ملاحظة الطلبية..."
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="بحث في الأصناف..."
                        className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg w-52"
                      />
                    </div>
                    <select
                      value={orderCatFilter}
                      onChange={(e) => setOrderCatFilter(e.target.value)}
                      className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="all">كل التصنيفات ({items.length})</option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-500">
                      أصناف مطلوبة:{' '}
                      <strong className="text-slate-900 font-mono-num">
                        {preparedOrderLines.length}
                      </strong>
                    </span>
                    <button
                      type="submit"
                      disabled={submittingOrder || preparedOrderLines.length === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {submittingOrder ? 'جاري الإرسال...' : 'إرسال الطلبية للإدارة'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse min-w-[720px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">الصنف والوحدة</th>
                        <th className="py-3 px-3 text-left">الكمية الموجودة بالمخزن</th>
                        <th className="py-3 px-3 text-left">الكمية المطلوبة</th>
                        <th className="py-3 px-4">ملاحظة الصنف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredOrderItems.map((it) => {
                        const d = orderDrafts[it.id] || {
                          onHandQty: '0',
                          requestedQty: '',
                          notes: '',
                        };
                        const hasReq = Number(d.requestedQty) > 0;
                        return (
                          <tr
                            key={it.id}
                            className={`hover:bg-slate-50/70 ${
                              hasReq ? 'bg-amber-50/25' : ''
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">{it.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {it.sku} · {it.category} · {it.unit}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-left">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                dir="ltr"
                                value={d.onHandQty}
                                onChange={(e) =>
                                  updateOrderDraft(it.id, { onHandQty: e.target.value })
                                }
                                className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-slate-200 bg-white"
                              />
                            </td>
                            <td className="py-2 px-3 text-left">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                dir="ltr"
                                placeholder="0"
                                value={d.requestedQty}
                                onChange={(e) =>
                                  updateOrderDraft(it.id, { requestedQty: e.target.value })
                                }
                                className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-amber-300 bg-amber-50/50 font-bold text-slate-900"
                              />
                            </td>
                            <td className="py-2 px-4">
                              <input
                                type="text"
                                maxLength={200}
                                value={d.notes}
                                onChange={(e) =>
                                  updateOrderDraft(it.id, { notes: e.target.value })
                                }
                                placeholder="تفصيل الطلب..."
                                className="w-44 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </form>

            {/* Orders List & Blind Receipt */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    سجل طلبيات المخزن والاستلام ({branchOrders.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    عند وصول الطلبية اضغط «تسجيل الاستلام الفعلي» لإدخال الكمية المستلمة بالعدّ الفعلي.
                  </p>
                </div>
                {branchOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      exportBranchOrdersExcel({
                        orders: branchOrders,
                        items,
                        warehouseNames,
                        headerTitle: `طلبيات ${assignedWarehouse?.name || 'المخزن'} — أبو فارس السوري`,
                        includeReconciliation: false,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>تحميل الطلبيات Excel (.xlsx)</span>
                  </button>
                )}
              </div>

              {branchOrders.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  لا توجد طلبيات مسجلة لهذا المخزن بعد.
                </div>
              ) : (
                <div className="space-y-4">
                  {branchOrders.map((ord) => {
                    const meta = ORDER_STATUS_META[ord.status];
                    const isReceiving = receivingOrderId === ord.id;
                    const isFinished =
                      ord.status === 'received' || ord.status === 'shortage_reported';

                    return (
                      <div
                        key={ord.id}
                        className="border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="p-4 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-num text-xs font-bold text-slate-900">
                                {ord.orderNo}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md border ${meta.badgeClass}`}
                              >
                                {meta.label}
                              </span>
                              <span className="text-xs text-slate-500 font-mono-num" dir="ltr">
                                طلب: {ord.orderDate} · احتياج: {ord.neededByDate}
                              </span>
                            </div>
                            {ord.notes && (
                              <div className="text-xs text-slate-600">{ord.notes}</div>
                            )}
                            {ord.adminNotes && (
                              <div className="text-xs text-sky-700 font-medium">
                                ملاحظة الإدارة: {ord.adminNotes}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                exportBranchOrdersExcel({
                                  orders: [ord],
                                  items,
                                  warehouseNames,
                                  filename: `${ord.orderNo}.xlsx`,
                                  headerTitle: `طلبية ${ord.orderNo}`,
                                  includeReconciliation: false,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>Excel</span>
                            </button>

                            {ord.status === 'dispatched' && !isReceiving && (
                              <button
                                type="button"
                                onClick={() => openReceiveOrderPanel(ord)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>تسجيل الاستلام الفعلي</span>
                              </button>
                            )}

                            {ord.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => onDeleteBranchOrder(ord.id)}
                                title="حذف الطلبية"
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isReceiving ? (
                          <div className="p-4 space-y-4 bg-white border-t border-slate-200">
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                              <ClipboardCheck className="w-4 h-4 text-sky-600" />
                              <span>
                                أدخل الكمية المستلمة فعلياً لكل صنف بالعدّ الفعلي ليتم إرسالها للإدارة للمراجعة والاعتماد:
                              </span>
                            </div>

                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                              <table className="w-full text-right border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                    <th className="py-2.5 px-3">الصنف</th>
                                    <th className="py-2.5 px-3 text-left">الكمية المطلوبة</th>
                                    <th className="py-2.5 px-3 text-left">المستلم فعلياً</th>
                                    <th className="py-2.5 px-3">ملاحظة</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {ord.lines.map((l) => {
                                    const it = itemsMap.get(l.itemId);
                                    const d = receiveQtyDrafts[l.itemId] || {
                                      receivedQty: '',
                                      notes: '',
                                    };
                                    return (
                                      <tr key={l.itemId}>
                                        <td className="py-2 px-3 font-semibold text-slate-900">
                                          {it?.name || l.itemId}{' '}
                                          <span className="text-slate-400 font-normal">
                                            ({it?.unit || 'وحدة'})
                                          </span>
                                        </td>
                                        <td className="py-2 px-3 text-left font-mono-num" dir="ltr">
                                          {formatNumber(l.requestedQty)}
                                        </td>
                                        <td className="py-2 px-3 text-left">
                                          <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            required
                                            dir="ltr"
                                            placeholder="0"
                                            value={d.receivedQty}
                                            onChange={(e) =>
                                              setReceiveQtyDrafts((prev) => ({
                                                ...prev,
                                                [l.itemId]: {
                                                  ...d,
                                                  receivedQty: e.target.value,
                                                },
                                              }))
                                            }
                                            className="w-24 px-2 py-1 text-left font-mono-num font-bold border border-sky-300 bg-sky-50/50 rounded"
                                          />
                                        </td>
                                        <td className="py-2 px-3">
                                          <input
                                            type="text"
                                            maxLength={200}
                                            value={d.notes}
                                            onChange={(e) =>
                                              setReceiveQtyDrafts((prev) => ({
                                                ...prev,
                                                [l.itemId]: {
                                                  ...d,
                                                  notes: e.target.value,
                                                },
                                              }))
                                            }
                                            placeholder="ملاحظة حول الصنف المستلم..."
                                            className="w-48 px-2 py-1 border border-slate-200 rounded"
                                          />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>

                            {/* Optional extra received items */}
                            <div className="p-3 bg-amber-50/50 border border-amber-200 rounded-lg space-y-2.5">
                              <div className="text-xs font-bold text-amber-900">
                                هل وصلت أصناف إضافية غير مدرجة بالطلبية؟ (اختياري)
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={extraItemPickerId}
                                  onChange={(e) => setExtraItemPickerId(e.target.value)}
                                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg min-w-[200px]"
                                >
                                  {items.map((it) => (
                                    <option key={it.id} value={it.id}>
                                      {it.name} ({it.unit})
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  dir="ltr"
                                  placeholder="الكمية"
                                  value={extraItemPickerQty}
                                  onChange={(e) => setExtraItemPickerQty(e.target.value)}
                                  className="w-24 px-2.5 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
                                />
                                <input
                                  type="text"
                                  placeholder="ملاحظة..."
                                  value={extraItemPickerNotes}
                                  onChange={(e) => setExtraItemPickerNotes(e.target.value)}
                                  className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!extraItemPickerId || Number(extraItemPickerQty) <= 0) {
                                      return;
                                    }
                                    setReceiveExtraLines((prev) => [
                                      ...prev,
                                      {
                                        itemId: extraItemPickerId,
                                        receivedQty: extraItemPickerQty,
                                        notes: extraItemPickerNotes,
                                      },
                                    ]);
                                    setExtraItemPickerQty('');
                                    setExtraItemPickerNotes('');
                                  }}
                                  className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-200 hover:bg-amber-300 rounded-lg cursor-pointer"
                                >
                                  + إضافة صنف مستلم
                                </button>
                              </div>
                              {receiveExtraLines.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {receiveExtraLines.map((ex, i) => (
                                    <span
                                      key={`${ex.itemId}-${i}`}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-white border border-amber-300 rounded-md"
                                    >
                                      {itemsMap.get(ex.itemId)?.name || ex.itemId}: +
                                      {ex.receivedQty}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setReceiveExtraLines((prev) =>
                                            prev.filter((_, idx) => idx !== i)
                                          )
                                        }
                                        className="text-red-600 cursor-pointer"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <input
                                type="text"
                                value={receiveOrderNotes}
                                onChange={(e) => setReceiveOrderNotes(e.target.value)}
                                placeholder="ملاحظة عامة عن حالة الاستلام..."
                                className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setReceivingOrderId(null)}
                                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="button"
                                  disabled={confirmingReceive}
                                  onClick={() => handleConfirmReceiveOrder(ord)}
                                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                                >
                                  {confirmingReceive
                                    ? 'جاري الحفظ...'
                                    : 'اعتماد الاستلام وإرساله للإدارة'}
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="overflow-x-auto border-t border-slate-200">
                            <table className="w-full text-right border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-100 text-slate-600">
                                  <th className="py-2 px-4">الصنف</th>
                                  <th className="py-2 px-3 text-left">كان بالمخزن</th>
                                  <th className="py-2 px-3 text-left">المطلوب</th>
                                  <th className="py-2 px-4 text-left">المستلم فعلياً</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {ord.lines.map((l) => {
                                  const it = itemsMap.get(l.itemId);
                                  return (
                                    <tr key={l.itemId}>
                                      <td className="py-2 px-4 font-semibold text-slate-900">
                                        {it?.name || l.itemId}{' '}
                                        <span className="text-slate-400 font-normal">
                                          ({it?.unit || 'وحدة'})
                                        </span>
                                      </td>
                                      <td className="py-2 px-3 text-left font-mono-num" dir="ltr">
                                        {formatNumber(l.branchOnHandQty)}
                                      </td>
                                      <td className="py-2 px-3 text-left font-mono-num font-semibold" dir="ltr">
                                        {formatNumber(l.requestedQty)}
                                      </td>
                                      <td className="py-2 px-4 text-left font-mono-num font-bold" dir="ltr">
                                        {isFinished ? formatNumber(l.receivedQty) : '—'}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">رقم الإذن</th>
                    <th className="py-3 px-3">من مخزن</th>
                    <th className="py-3 px-3">إلى مخزن</th>
                    <th className="py-3 px-3">الصنف</th>
                    <th className="py-3 px-3 text-left">الكمية</th>
                    <th className="py-3 px-3">التاريخ</th>
                    <th className="py-3 px-4 text-center">الحالة / الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {transfers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        لا توجد تحويلات مسجلة لمخزنك في هذه الفترة
                      </td>
                    </tr>
                  ) : (
                    transfers.map((trf) => {
                      const it = itemsMap.get(trf.itemId);
                      const isIncoming =
                        assignedWarehouse && trf.toWarehouseId === assignedWarehouse.id;
                      return (
                        <tr key={trf.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono-num text-xs font-semibold text-slate-700">
                            {trf.referenceNo}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-700">
                            {warehouseNames[trf.fromWarehouseId] || trf.fromWarehouseId}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-700">
                            {warehouseNames[trf.toWarehouseId] || trf.toWarehouseId}
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900">
                            {it?.name || trf.itemId}
                          </td>
                          <td
                            className="py-3 px-3 text-left font-mono-num tabular-nums font-bold text-slate-900"
                            dir="ltr"
                          >
                            {formatNumber(trf.quantity)} {it?.unit || ''}
                          </td>
                          <td
                            className="py-3 px-3 text-xs font-mono-num text-slate-600"
                            dir="ltr"
                          >
                            {trf.transferDate}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {trf.status === 'pending' && isIncoming ? (
                              <button
                                type="button"
                                onClick={() => onCompleteTransfer(trf.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                <span>تأكيد استلام الكمية</span>
                              </button>
                            ) : trf.status === 'completed' ? (
                              <span className="text-xs font-semibold text-emerald-700">
                                تم الاستلام
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-amber-700">
                                قيد التوصيل
                              </span>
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
        )}
      </main>
    </div>
  );
};

const StaffQtyInput: React.FC<{
  value: number;
  disabled?: boolean;
  highlight?: boolean;
  onCommit: (val: number) => void;
}> = ({ value, disabled, highlight, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  React.useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    const parsed = Math.max(0, Number(draft));
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    if (Math.abs(parsed - value) > 0.0001) {
      onCommit(parsed);
    }
  };

  return (
    <input
      type="number"
      step="0.01"
      min="0"
      dir="ltr"
      disabled={disabled}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      className={`w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100 disabled:text-slate-500 ${
        highlight
          ? 'border-amber-300 bg-amber-50/60 font-bold text-slate-900'
          : 'border-slate-200 bg-white text-slate-800'
      }`}
    />
  );
};

const StaffNotesInput: React.FC<{
  value: string;
  disabled?: boolean;
  onCommit: (val: string) => void;
}> = ({ value, disabled, onCommit }) => {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  React.useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    if (draft.trim() !== value.trim()) {
      onCommit(draft.trim().slice(0, 300));
    }
  };

  return (
    <input
      type="text"
      maxLength={300}
      disabled={disabled}
      value={draft}
      placeholder="اكتب ملاحظة..."
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      className="w-44 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100 disabled:text-slate-500"
    />
  );
};
