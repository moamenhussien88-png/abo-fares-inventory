import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  Lock,
  LogOut,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  StaffSanitizedCount,
  StaffSanitizedItem,
  StaffSanitizedTransfer,
} from '../hooks/useFactoryServerStore';
import {
  AuthUser,
  BranchAdditionType,
  BranchOrderRecord,
  BranchOrderStatus,
  BranchStockAddition,
  BranchStocktakeFrequency,
  BranchStocktakeLine,
  BranchStocktakeRecord,
  ItemCategory,
  ItemKind,
  VarianceReason,
  Warehouse,
} from '../types';
import {
  downloadCsv,
  formatNumber,
  ITEM_CATEGORIES,
  PERIOD_OPTIONS,
  VARIANCE_REASON_LABELS,
} from '../utils/costing';
import {
  exportBranchOrdersExcel,
  exportBranchStocktakeExcel,
  exportBranchStocktakeTemplateXlsx,
  parseStocktakeSpreadsheetFile,
} from '../utils/excelExport';
import { compressInvoiceImage } from '../utils/imageUpload';
import { ThemeToggleButton } from './ThemeToggleButton';

interface BranchManagerPortalProps {
  user: AuthUser;
  periodKey: string;
  onChangePeriod: (p: string) => void;
  assignedWarehouse: Warehouse | null;
  warehouseNames: Record<string, string>;
  items: StaffSanitizedItem[];
  counts: StaffSanitizedCount[];
  transfers: StaffSanitizedTransfer[];
  branchStocktakes: BranchStocktakeRecord[];
  branchOrders: BranchOrderRecord[];
  branchAdditions: BranchStockAddition[];
  syncing: boolean;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  onCreateStocktake: (payload: {
    periodKey: string;
    frequency: BranchStocktakeFrequency;
    countDate: string;
    title: string;
    notes: string;
    syncToMonthly: boolean;
    entries: BranchStocktakeLine[];
  }) => Promise<void>;
  onDeleteStocktake: (id: string) => Promise<void>;
  onCreateBranchItem: (payload: {
    name: string;
    sku?: string;
    category: ItemCategory;
    unit: string;
    itemKind: ItemKind;
    initialQty?: number;
    additionType?: BranchAdditionType;
    sourceNote?: string;
    notes?: string;
    periodKey?: string;
    additionDate?: string;
    invoiceNo?: string;
    invoiceAmount?: number;
    invoiceImageData?: string;
    invoiceImageName?: string;
  }) => Promise<StaffSanitizedItem>;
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
  onCreateBranchAddition: (payload: {
    periodKey: string;
    additionDate: string;
    type: BranchAdditionType;
    itemId: string;
    quantity: number;
    sourceNote: string;
    notes: string;
    relatedOrderId?: string;
    syncToBranchCount?: boolean;
    invoiceNo?: string;
    invoiceAmount?: number;
    invoiceImageData?: string;
    invoiceImageName?: string;
  }) => Promise<void>;
  onDeleteBranchAddition: (id: string) => Promise<void>;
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
}

const FREQUENCY_LABELS: Record<BranchStocktakeFrequency, string> = {
  daily: 'جرد يومي',
  weekly: 'جرد أسبوعي',
  monthly: 'جرد شهري',
};

const FREQUENCY_BADGE_CLASSES: Record<BranchStocktakeFrequency, string> = {
  daily: 'bg-sky-50 text-sky-800 border-sky-200',
  weekly: 'bg-amber-50 text-amber-800 border-amber-200',
  monthly: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const ORDER_STATUS_META: Record<
  BranchOrderStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'بانتظار صرف المصنع',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  dispatched: {
    label: 'تم الصرف من المصنع — بانتظار استلامك',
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

const ADDITION_TYPE_META: Record<
  BranchAdditionType,
  { label: string; badgeClass: string }
> = {
  external_purchase: {
    label: 'شراء من برا للمطعم',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  order_surplus: {
    label: 'زيادة من الطلبية احتاجها الفرع',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  stocktake_new_item: {
    label: 'صنف جديد مضاف للجرد',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

interface DraftLineState {
  included: boolean;
  countedQty: string;
  purchasesInQty: string;
  wasteOrOutQty: string;
  varianceReason: VarianceReason;
  notes: string;
}

interface OrderDraftLine {
  onHandQty: string;
  requestedQty: string;
  notes: string;
}

export const BranchManagerPortal: React.FC<BranchManagerPortalProps> = ({
  user,
  periodKey,
  onChangePeriod,
  assignedWarehouse,
  warehouseNames,
  items,
  counts,
  transfers,
  branchStocktakes,
  branchOrders,
  branchAdditions,
  syncing,
  onRefresh,
  onLogout,
  onCreateStocktake,
  onDeleteStocktake,
  onCreateBranchItem,
  onCreateBranchOrder,
  onReceiveBranchOrder,
  onDeleteBranchOrder,
  onCreateBranchAddition,
  onDeleteBranchAddition,
  onUpdateCount,
  onCompleteTransfer,
}) => {
  const [subTab, setSubTab] = useState<
    'new' | 'orders' | 'additions' | 'history' | 'monthly'
  >('new');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New Stocktake Form State
  const [frequency, setFrequency] = useState<BranchStocktakeFrequency>('daily');
  const [countDate, setCountDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [title, setTitle] = useState<string>('');
  const [sheetNotes, setSheetNotes] = useState<string>('');
  const [syncToMonthly, setSyncToMonthly] = useState<boolean>(false);
  const [itemSearch, setItemSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const itemsMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const countsByItem = useMemo(
    () => new Map(counts.map((c) => [c.itemId, c])),
    [counts]
  );

  const categories = useMemo(
    () => Array.from(new Set(items.map((i) => i.category))),
    [items]
  );

  // Build initial drafts from branch's existing items
  const buildInitialDrafts = (prefillFromBranch: boolean): Record<string, DraftLineState> => {
    const map: Record<string, DraftLineState> = {};
    for (const it of items) {
      const existing = countsByItem.get(it.id);
      map[it.id] = {
        included: Boolean(existing),
        countedQty:
          prefillFromBranch && existing ? String(existing.actualEndingQty) : '',
        purchasesInQty:
          prefillFromBranch && existing ? String(existing.purchasesInQty) : '',
        wasteOrOutQty:
          prefillFromBranch && existing ? String(existing.transfersOutQty) : '',
        varianceReason: existing?.varianceReason || 'none',
        notes: '',
      };
    }
    return map;
  };

  const [drafts, setDrafts] = useState<Record<string, DraftLineState>>(() =>
    buildInitialDrafts(true)
  );

  // Keep newly added catalog items present in drafts without overwriting manager inputs
  React.useEffect(() => {
    setDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const it of items) {
        if (!next[it.id]) {
          const existing = countsByItem.get(it.id);
          next[it.id] = {
            included: Boolean(existing),
            countedQty: existing ? String(existing.actualEndingQty) : '',
            purchasesInQty: existing ? String(existing.purchasesInQty) : '',
            wasteOrOutQty: existing ? String(existing.transfersOutQty) : '',
            varianceReason: existing?.varianceReason || 'none',
            notes: '',
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items, countsByItem]);

  const updateDraft = (itemId: string, patch: Partial<DraftLineState>) => {
    setDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...(prev[itemId] || {
          included: true,
          countedQty: '',
          purchasesInQty: '',
          wasteOrOutQty: '',
          varianceReason: 'none',
          notes: '',
        }),
        ...patch,
      },
    }));
  };

  const filteredFormItems = useMemo(() => {
    return items.filter((it) => {
      if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
      if (itemSearch.trim()) {
        const q = itemSearch.trim().toLowerCase();
        if (
          !it.name.toLowerCase().includes(q) &&
          !it.sku.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [items, categoryFilter, itemSearch]);

  const preparedLines = useMemo<BranchStocktakeLine[]>(() => {
    const lines: BranchStocktakeLine[] = [];
    for (const it of items) {
      const d = drafts[it.id];
      if (!d) continue;
      const hasAnyValue =
        d.countedQty.trim() !== '' ||
        d.purchasesInQty.trim() !== '' ||
        d.wasteOrOutQty.trim() !== '';
      if (!d.included && !hasAnyValue) continue;
      if (!hasAnyValue) continue;
      lines.push({
        itemId: it.id,
        countedQty: Math.max(0, Number(d.countedQty) || 0),
        purchasesInQty: Math.max(0, Number(d.purchasesInQty) || 0),
        wasteOrOutQty: Math.max(0, Number(d.wasteOrOutQty) || 0),
        varianceReason: d.varianceReason,
        notes: d.notes.trim(),
      });
    }
    return lines;
  }, [items, drafts]);

  const handleSubmitStocktake = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    if (preparedLines.length === 0) {
      setErrorMsg('يرجى إدخال كمية صنف واحد على الأقل قبل حفظ وإرسال الجرد.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateStocktake({
        periodKey,
        frequency,
        countDate,
        title: title.trim(),
        notes: sheetNotes.trim(),
        syncToMonthly,
        entries: preparedLines,
      });
      setTitle('');
      setSheetNotes('');
      setFeedback(
        `تم حفظ ورفع ${FREQUENCY_LABELS[frequency]} لفرع ${
          assignedWarehouse?.name || ''
        } (${preparedLines.length} صنف) للموقع وظهوره للإدارة بنجاح.`
      );
      setSubTab('history');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ كشف الجرد');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadSpreadsheet = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const parsedRows = await parseStocktakeSpreadsheetFile(file);
      if (parsedRows.length === 0) {
        setErrorMsg('الملف لا يحتوي على صفوف أصناف صالحة.');
        return;
      }

      const bySku = new Map(
        items.map((it) => [it.sku.trim().toLowerCase(), it])
      );
      const byName = new Map(
        items.map((it) => [it.name.trim().toLowerCase(), it])
      );

      let matchedCount = 0;
      setDrafts((prev) => {
        const next = { ...prev };
        for (const r of parsedRows) {
          const item =
            (r.sku ? bySku.get(r.sku.toLowerCase()) : undefined) ||
            (r.name ? byName.get(r.name.toLowerCase()) : undefined);
          if (!item) continue;
          const cur = next[item.id] || {
            included: true,
            countedQty: '',
            purchasesInQty: '',
            wasteOrOutQty: '',
            varianceReason: 'none' as VarianceReason,
            notes: '',
          };
          next[item.id] = {
            ...cur,
            included: true,
            countedQty:
              r.countedQty !== undefined ? String(r.countedQty) : cur.countedQty,
            purchasesInQty:
              r.purchasesInQty !== undefined
                ? String(r.purchasesInQty)
                : cur.purchasesInQty,
            wasteOrOutQty:
              r.wasteOrOutQty !== undefined
                ? String(r.wasteOrOutQty)
                : cur.wasteOrOutQty,
            notes: r.notes || cur.notes,
          };
          matchedCount++;
        }
        return next;
      });

      if (matchedCount === 0) {
        setErrorMsg(
          'لم تتم مطابقة أي صنف من الملف؛ يرجى استخدام نموذج Excel المحمّل من الموقع.'
        );
      } else {
        setFeedback(
          `تم استيراد كميات ${matchedCount} صنف من الملف بنجاح. راجع الأرقام ثم اضغط «حفظ ورفع الجرد للموقع».`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر قراءة الملف؛ يرجى التأكد من صيغة .xlsx أو .csv'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadTemplateXlsx = () => {
    const prefill = new Map<
      string,
      { countedQty: number; purchasesInQty: number; wasteOrOutQty: number }
    >();
    counts.forEach((c) => {
      prefill.set(c.itemId, {
        countedQty: c.actualEndingQty,
        purchasesInQty: c.purchasesInQty,
        wasteOrOutQty: c.transfersOutQty,
      });
    });
    exportBranchStocktakeTemplateXlsx({
      branchName: assignedWarehouse?.name || 'branch',
      items,
      prefillQuantities: prefill,
    });
  };

  const handleDownloadBranchHistoryXlsx = (list: BranchStocktakeRecord[]) => {
    exportBranchStocktakeExcel({
      stocktakes: list,
      items,
      warehouseNames,
      headerTitle: `سجل جرد ${assignedWarehouse?.name || 'الفرع'} — أبو فارس السوري`,
    });
  };

  // History Sub-tab state
  const [historyFreqFilter, setHistoryFreqFilter] = useState<
    'all' | BranchStocktakeFrequency
  >('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    return branchStocktakes.filter((s) =>
      historyFreqFilter === 'all' ? true : s.frequency === historyFreqFilter
    );
  }, [branchStocktakes, historyFreqFilter]);

  const handleExportBranchSheetCsv = (sheet: BranchStocktakeRecord) => {
    const headers = [
      'الصنف',
      'الوحدة',
      'الكمية الفعلية المجردة',
      'الوارد المستلم',
      'المنصرف / الهالك',
      'السبب',
      'ملاحظات',
    ];
    const data = sheet.entries.map((entry) => {
      const it = itemsMap.get(entry.itemId);
      return [
        it?.name || entry.itemId,
        it?.unit || 'وحدة',
        entry.countedQty,
        entry.purchasesInQty,
        entry.wasteOrOutQty,
        VARIANCE_REASON_LABELS[entry.varianceReason],
        entry.notes || '',
      ];
    });
    downloadCsv(
      `branch_stocktake_${sheet.frequency}_${sheet.countDate}.csv`,
      headers,
      data
    );
  };

  // Monthly open counts & transfers sub-tab state
  const [monthlySearch, setMonthlySearch] = useState('');
  const [savingMonthlyId, setSavingMonthlyId] = useState<string | null>(null);

  const filteredMonthlyCounts = useMemo(() => {
    return counts.filter((c) => {
      if (!monthlySearch.trim()) return true;
      const q = monthlySearch.trim().toLowerCase();
      const it = itemsMap.get(c.itemId);
      return (
        (it?.name || '').toLowerCase().includes(q) ||
        (it?.sku || '').toLowerCase().includes(q)
      );
    });
  }, [counts, monthlySearch, itemsMap]);

  const pendingIncomingCount = transfers.filter(
    (t) =>
      t.status === 'pending' &&
      assignedWarehouse &&
      t.toWarehouseId === assignedWarehouse.id
  ).length;

  const dispatchedOrdersCount = useMemo(
    () => branchOrders.filter((o) => o.status === 'dispatched').length,
    [branchOrders]
  );

  // ------------------------------------------------------------------
  // TAB: Branch Factory Order State (What Branch Has vs Needs)
  // ------------------------------------------------------------------
  const todayStr = new Date().toISOString().slice(0, 10);
  const [orderDate, setOrderDate] = useState(todayStr);
  const [neededByDate, setNeededByDate] = useState(todayStr);
  const [orderNotes, setOrderNotes] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderCategoryFilter, setOrderCategoryFilter] = useState('all');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const [orderDrafts, setOrderDrafts] = useState<Record<string, OrderDraftLine>>(
    () => {
      const m: Record<string, OrderDraftLine> = {};
      for (const it of items) {
        const existing = countsByItem.get(it.id);
        m[it.id] = {
          onHandQty: existing ? String(existing.actualEndingQty) : '0',
          requestedQty: '',
          notes: '',
        };
      }
      return m;
    }
  );

  React.useEffect(() => {
    setOrderDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const it of items) {
        if (!next[it.id]) {
          const existing = countsByItem.get(it.id);
          next[it.id] = {
            onHandQty: existing ? String(existing.actualEndingQty) : '0',
            requestedQty: '',
            notes: '',
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items, countsByItem]);

  const updateOrderDraft = (itemId: string, patch: Partial<OrderDraftLine>) => {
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
      if (orderCategoryFilter !== 'all' && it.category !== orderCategoryFilter) {
        return false;
      }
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
  }, [items, orderCategoryFilter, orderSearch]);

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
      setErrorMsg('يرجى إدخال الكمية المطلوبة من المصنع لصنف واحد على الأقل.');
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
        `تم إرسال طلبية الفرع (${preparedOrderLines.length} صنف) إلى المصنع والإدارة بنجاح.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الطلبية');
    } finally {
      setSubmittingOrder(false);
    }
  };

  // Order Receipt & Shortage/Surplus Verification State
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
      // Leave receivedQty empty so branch staff enter actual blind physical count
      map[l.itemId] = {
        receivedQty: '',
        notes: l.notes || '',
      };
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
        `تم تسجيل الكميات المستلمة فعلياً للطلبية رقم ${ord.orderNo} وإرسالها للإدارة للمراجعة والاعتماد.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر اعتماد الاستلام');
    } finally {
      setConfirmingReceive(false);
    }
  };

  // ------------------------------------------------------------------
  // TAB: Branch Item Creation & External Purchases / Order Surplus + Invoice Photos
  // ------------------------------------------------------------------
  const [showNewItemModal, setShowNewItemModal] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemSku, setNewItemSku] = useState('');
  const [newItemCategory, setNewItemCategory] =
    useState<ItemCategory>('منتجات مصنعة');
  const [newItemUnit, setNewItemUnit] = useState('كجم');
  const [newItemKind, setNewItemKind] = useState<ItemKind>('finished');
  const [newItemPurpose, setNewItemPurpose] =
    useState<BranchAdditionType>('stocktake_new_item');
  const [newItemQty, setNewItemQty] = useState('');
  const [newItemSource, setNewItemSource] = useState('');
  const [newItemNotes, setNewItemNotes] = useState('');
  const [newItemInvoiceNo, setNewItemInvoiceNo] = useState('');
  const [newItemInvoiceAmount, setNewItemInvoiceAmount] = useState('');
  const [newItemInvoiceImgData, setNewItemInvoiceImgData] = useState<string | undefined>(
    undefined
  );
  const [newItemInvoiceImgName, setNewItemInvoiceImgName] = useState<string | undefined>(
    undefined
  );
  const newItemInvoiceInputRef = useRef<HTMLInputElement | null>(null);
  const [savingNewItem, setSavingNewItem] = useState(false);

  const handlePickNewItemInvoice = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const { dataUrl, fileName } = await compressInvoiceImage(file);
      setNewItemInvoiceImgData(dataUrl);
      setNewItemInvoiceImgName(fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل صورة الفاتورة');
    } finally {
      if (newItemInvoiceInputRef.current) newItemInvoiceInputRef.current.value = '';
    }
  };

  const handleCreateNewBranchItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    if (!newItemName.trim()) {
      setErrorMsg('يرجى إدخال اسم الصنف أو المنتج');
      return;
    }
    setSavingNewItem(true);
    try {
      const parsedAmount = Number(newItemInvoiceAmount);
      const created = await onCreateBranchItem({
        name: newItemName.trim(),
        sku: newItemSku.trim() || undefined,
        category: newItemCategory,
        unit: newItemUnit.trim() || 'كجم',
        itemKind: newItemKind,
        initialQty: Math.max(0, Number(newItemQty) || 0),
        additionType: newItemPurpose,
        sourceNote: newItemSource.trim(),
        notes: newItemNotes.trim(),
        periodKey,
        additionDate: todayStr,
        invoiceNo: newItemInvoiceNo.trim() || undefined,
        invoiceAmount:
          newItemInvoiceAmount.trim() !== '' &&
          Number.isFinite(parsedAmount) &&
          parsedAmount >= 0
            ? parsedAmount
            : undefined,
        invoiceImageData: newItemInvoiceImgData,
        invoiceImageName: newItemInvoiceImgName,
      });
      setShowNewItemModal(false);
      setNewItemName('');
      setNewItemSku('');
      setNewItemQty('');
      setNewItemSource('');
      setNewItemNotes('');
      setNewItemInvoiceNo('');
      setNewItemInvoiceAmount('');
      setNewItemInvoiceImgData(undefined);
      setNewItemInvoiceImgName(undefined);
      setFeedback(
        `تم إضافة الصنف «${created.name}» بنجاح لفرعك وإظهاره للإدارة (${ADDITION_TYPE_META[newItemPurpose].label}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إضافة الصنف');
    } finally {
      setSavingNewItem(false);
    }
  };

  // Existing-item external purchase / order surplus quick form + invoice image
  const [addItemId, setAddItemId] = useState(items[0]?.id || '');
  const [addType, setAddType] = useState<BranchAdditionType>('external_purchase');
  const [addQty, setAddQty] = useState('');
  const [addDate, setAddDate] = useState(todayStr);
  const [addSource, setAddSource] = useState('');
  const [addNotes, setAddNotes] = useState('');
  const [addInvoiceNo, setAddInvoiceNo] = useState('');
  const [addInvoiceAmount, setAddInvoiceAmount] = useState('');
  const [addInvoiceImgData, setAddInvoiceImgData] = useState<string | undefined>(
    undefined
  );
  const [addInvoiceImgName, setAddInvoiceImgName] = useState<string | undefined>(
    undefined
  );
  const addInvoiceInputRef = useRef<HTMLInputElement | null>(null);
  const [savingAddition, setSavingAddition] = useState(false);
  const [previewAdditionImage, setPreviewAdditionImage] = useState<{
    title: string;
    dataUrl: string;
    fileName?: string;
  } | null>(null);

  React.useEffect(() => {
    if (!addItemId && items.length > 0) {
      setAddItemId(items[0].id);
    }
  }, [items, addItemId]);

  const handlePickAddInvoice = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const { dataUrl, fileName } = await compressInvoiceImage(file);
      setAddInvoiceImgData(dataUrl);
      setAddInvoiceImgName(fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل صورة الفاتورة');
    } finally {
      if (addInvoiceInputRef.current) addInvoiceInputRef.current.value = '';
    }
  };

  const handleCreateExistingAddition = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    const qty = Number(addQty);
    if (!addItemId || !Number.isFinite(qty) || qty <= 0) {
      setErrorMsg('يرجى اختيار الصنف وإدخال كمية موجبة صالحة.');
      return;
    }
    setSavingAddition(true);
    try {
      const parsedAmount = Number(addInvoiceAmount);
      await onCreateBranchAddition({
        periodKey,
        additionDate: addDate,
        type: addType,
        itemId: addItemId,
        quantity: qty,
        sourceNote: addSource.trim(),
        notes: addNotes.trim(),
        syncToBranchCount: true,
        invoiceNo: addInvoiceNo.trim() || undefined,
        invoiceAmount:
          addInvoiceAmount.trim() !== '' &&
          Number.isFinite(parsedAmount) &&
          parsedAmount >= 0
            ? parsedAmount
            : undefined,
        invoiceImageData: addInvoiceImgData,
        invoiceImageName: addInvoiceImgName,
      });
      setAddQty('');
      setAddSource('');
      setAddNotes('');
      setAddInvoiceNo('');
      setAddInvoiceAmount('');
      setAddInvoiceImgData(undefined);
      setAddInvoiceImgName(undefined);
      setFeedback(
        `تم تسجيل ${ADDITION_TYPE_META[addType].label} وإرفاق بيانات الفاتورة وإرسالها للإدارة بنجاح.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الإضافة');
    } finally {
      setSavingAddition(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 flex flex-col"
      dir="rtl"
    >
      {/* Top Branch Manager Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
              alt="شعار أبو فارس السوري"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-lg object-cover border border-slate-700 shrink-0 bg-[#e9dcc4]"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                بوابة مدير الفرع — أبو فارس السوري
              </div>
              <div className="text-xs text-slate-300 truncate flex items-center gap-2">
                <span>{user.displayName}</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-semibold">
                  {assignedWarehouse?.name || 'فرع مخصص'}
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

      <main className="flex-1 max-w-[1320px] w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-5">
        {/* Branch Scope Card (Strictly Single Branch, No Prices/Other Branches) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-700 shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">
                {assignedWarehouse?.name || 'الفرع المخصص لك'}
              </h2>
              <p className="text-xs text-slate-500">
                {assignedWarehouse?.location || ''} · صلاحية مخصصة لفرعك فقط لإضافة ومتابعة
                الجرد اليومي والأسبوعي والشهري وإرساله مباشرة للأونر ومدير الحسابات.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('new')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'new'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>جرد جديد</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'orders'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>طلبية المصنع والاستلام</span>
              {dispatchedOrdersCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-sky-600 text-white font-mono-num">
                  {dispatchedOrdersCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSubTab('additions')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'additions'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>شراء خارجي وزيادة أصناف ({branchAdditions.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('history')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'history'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>سجل الجرد ({branchStocktakes.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('monthly')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>
                الأرصدة المفتوحة (
                {pendingIncomingCount > 0 ? `${pendingIncomingCount} وارد` : counts.length})
              </span>
            </button>
          </div>
        </div>

        {feedback && (
          <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center justify-between">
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
          <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700 flex items-center justify-between">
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

        {/* TAB 1: New Daily / Weekly / Monthly Stocktake Submission */}
        {subTab === 'new' && (
          <form onSubmit={handleSubmitStocktake} className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    إعداد كشف جرد جديد لفرع {assignedWarehouse?.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    اختر نوع الجرد (يومي أو أسبوعي أو شهري) وأدخل الكميات الفعلية الموجودة
                    بالمطعم لإرسالها للإدارة.
                  </p>
                </div>

                {/* Frequency Selector */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['daily', 'weekly', 'monthly'] as BranchStocktakeFrequency[]).map(
                    (freq) => (
                      <button
                        key={freq}
                        type="button"
                        onClick={() => {
                          setFrequency(freq);
                          if (freq === 'monthly') setSyncToMonthly(true);
                        }}
                        className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          frequency === freq
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {FREQUENCY_LABELS[freq]}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    تاريخ الجرد
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      required
                      dir="ltr"
                      value={countDate}
                      onChange={(e) => setCountDate(e.target.value)}
                      className="w-full pr-9 pl-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    عنوان أو رقم الوردية / الأسبوع (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={`مثال: ${FREQUENCY_LABELS[frequency]} - الوردية المسائية`}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ملاحظات عامة للفرع (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={sheetNotes}
                    onChange={(e) => setSheetNotes(e.target.value)}
                    placeholder="أي ملاحظات حول التشغيل أو الوردية..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToMonthly}
                    onChange={(e) => setSyncToMonthly(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>
                    تحديث أرصدة الجرد الشهري المفتوحة للفرع تلقائياً بهذه الكميات
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.csv"
                    onChange={handleUploadSpreadsheet}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={handleDownloadTemplateXlsx}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>تحميل نموذج Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع شيت Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrafts(buildInitialDrafts(true))}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    تعبئة من رصيد الفرع الحالي
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrafts(buildInitialDrafts(false))}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    تصفير الخانات لجرد جديد
                  </button>
                </div>
              </div>
            </div>

            {/* Filter & Submit Bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="بحث باسم الصنف أو الكود..."
                    className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="تصفية حسب التصنيف"
                  className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="all">كل التصنيفات ({items.length})</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs text-slate-500">
                  أصناف مدخلة:{' '}
                  <strong className="text-slate-900 font-mono-num">
                    {preparedLines.length}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setNewItemPurpose('stocktake_new_item');
                    setShowNewItemModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  <span>إضافة صنف جديد</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting || preparedLines.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {submitting
                      ? 'جاري الرفع...'
                      : `حفظ ورفع للموقع (${FREQUENCY_LABELS[frequency]})`}
                  </span>
                </button>
              </div>
            </div>

            {/* Items Entry Table (Quantities Only - ZERO Prices/Costs) */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">الصنف والتصنيف</th>
                      <th className="py-3 px-3 text-left">الكمية الفعلية الموجودة</th>
                      <th className="py-3 px-3 text-left">الوارد المستلم</th>
                      <th className="py-3 px-3 text-left">المنصرف / الهالك</th>
                      <th className="py-3 px-3">السبب التشغيلي</th>
                      <th className="py-3 px-4">ملاحظة الصنف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredFormItems.map((it) => {
                      const d = drafts[it.id] || {
                        included: false,
                        countedQty: '',
                        purchasesInQty: '',
                        wasteOrOutQty: '',
                        varianceReason: 'none' as VarianceReason,
                        notes: '',
                      };
                      const isEntered =
                        d.countedQty.trim() !== '' ||
                        d.purchasesInQty.trim() !== '' ||
                        d.wasteOrOutQty.trim() !== '';

                      return (
                        <tr
                          key={it.id}
                          className={`hover:bg-slate-50/70 ${
                            isEntered ? 'bg-amber-50/20' : ''
                          }`}
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900">
                              {it.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {it.sku} · {it.category} · الوحدة: {it.unit}
                            </div>
                          </td>

                          <td className="py-2 px-3 text-left">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              dir="ltr"
                              placeholder="0"
                              value={d.countedQty}
                              onChange={(e) =>
                                updateDraft(it.id, {
                                  included: true,
                                  countedQty: e.target.value,
                                })
                              }
                              className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-amber-300 bg-amber-50/50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                            />
                          </td>

                          <td className="py-2 px-3 text-left">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              dir="ltr"
                              placeholder="0"
                              value={d.purchasesInQty}
                              onChange={(e) =>
                                updateDraft(it.id, {
                                  included: true,
                                  purchasesInQty: e.target.value,
                                })
                              }
                              className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                            />
                          </td>

                          <td className="py-2 px-3 text-left">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              dir="ltr"
                              placeholder="0"
                              value={d.wasteOrOutQty}
                              onChange={(e) =>
                                updateDraft(it.id, {
                                  included: true,
                                  wasteOrOutQty: e.target.value,
                                })
                              }
                              className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                            />
                          </td>

                          <td className="py-2 px-3">
                            <select
                              value={d.varianceReason}
                              onChange={(e) =>
                                updateDraft(it.id, {
                                  varianceReason: e.target.value as VarianceReason,
                                })
                              }
                              className="w-36 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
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

                          <td className="py-2 px-4">
                            <input
                              type="text"
                              maxLength={200}
                              value={d.notes}
                              onChange={(e) =>
                                updateDraft(it.id, { notes: e.target.value })
                              }
                              placeholder="ملاحظة..."
                              className="w-40 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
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
        )}

        {/* TAB 2: Branch Stocktake History (Daily / Weekly / Monthly) */}
        {subTab === 'history' && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: `الكل (${branchStocktakes.length})` },
                    {
                      id: 'daily',
                      label: `يومي (${
                        branchStocktakes.filter((s) => s.frequency === 'daily').length
                      })`,
                    },
                    {
                      id: 'weekly',
                      label: `أسبوعي (${
                        branchStocktakes.filter((s) => s.frequency === 'weekly').length
                      })`,
                    },
                    {
                      id: 'monthly',
                      label: `شهري (${
                        branchStocktakes.filter((s) => s.frequency === 'monthly').length
                      })`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFreqFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      historyFreqFilter === f.id
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {filteredHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadBranchHistoryXlsx(filteredHistory)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>تحميل السجل Excel (.xlsx)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSubTab('new')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة جرد جديد</span>
                </button>
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
                <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-sm font-semibold text-slate-800">
                  لا توجد كشوف جرد مسجلة لفرعك بعد
                </div>
                <p className="text-xs text-slate-500">
                  يمكنك البدء بإضافة الجرد اليومي أو الأسبوعي أو الشهري من تبويب «جرد جديد».
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredHistory.map((sheet) => {
                  const isOpen = expandedId === sheet.id;
                  const totalUnits = sheet.entries.reduce(
                    (s, e) => s + e.countedQty,
                    0
                  );
                  return (
                    <div
                      key={sheet.id}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md border ${
                                FREQUENCY_BADGE_CLASSES[sheet.frequency]
                              }`}
                            >
                              {FREQUENCY_LABELS[sheet.frequency]}
                            </span>
                            <h4 className="text-sm font-bold text-slate-900">
                              {sheet.title}
                            </h4>
                            {sheet.status === 'reviewed' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <Lock className="w-3 h-3" />
                                تمت المراجعة من الإدارة
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-700">
                                مرفوع للأونر ومدير الحسابات
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                            <span className="font-mono-num" dir="ltr">
                              {sheet.countDate}
                            </span>
                            <span>·</span>
                            <span>عدد الأصناف: {sheet.entries.length}</span>
                            <span>·</span>
                            <span>
                              إجمالي الوحدات المجردة:{' '}
                              <strong className="font-mono-num text-slate-800">
                                {formatNumber(totalUnits)}
                              </strong>
                            </span>
                            {sheet.notes && (
                              <>
                                <span>·</span>
                                <span>{sheet.notes}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDownloadBranchHistoryXlsx([sheet])}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span>Excel (.xlsx)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportBranchSheetCsv(sheet)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>CSV</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId(isOpen ? null : sheet.id)
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            {isOpen ? 'إخفاء التفاصيل' : 'عرض الأصناف'}
                          </button>
                          {sheet.status !== 'reviewed' && (
                            <button
                              type="button"
                              onClick={() => onDeleteStocktake(sheet.id)}
                              title="حذف الكشف"
                              className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isOpen && (
                        <div className="border-t border-slate-200 overflow-x-auto">
                          <table className="w-full text-right border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                <th className="py-2.5 px-4">الصنف</th>
                                <th className="py-2.5 px-3 text-left">
                                  الكمية المجردة
                                </th>
                                <th className="py-2.5 px-3 text-left">الوارد</th>
                                <th className="py-2.5 px-3 text-left">
                                  المنصرف / الهالك
                                </th>
                                <th className="py-2.5 px-3">السبب</th>
                                <th className="py-2.5 px-4">ملاحظات</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {sheet.entries.map((line) => {
                                const it = itemsMap.get(line.itemId);
                                return (
                                  <tr key={line.itemId}>
                                    <td className="py-2 px-4 font-semibold text-slate-900">
                                      {it?.name || line.itemId}{' '}
                                      <span className="text-slate-400 font-normal">
                                        ({it?.unit || 'وحدة'})
                                      </span>
                                    </td>
                                    <td
                                      className="py-2 px-3 text-left font-mono-num tabular-nums font-bold text-amber-800"
                                      dir="ltr"
                                    >
                                      {formatNumber(line.countedQty)}
                                    </td>
                                    <td
                                      className="py-2 px-3 text-left font-mono-num tabular-nums"
                                      dir="ltr"
                                    >
                                      {formatNumber(line.purchasesInQty)}
                                    </td>
                                    <td
                                      className="py-2 px-3 text-left font-mono-num tabular-nums"
                                      dir="ltr"
                                    >
                                      {formatNumber(line.wasteOrOutQty)}
                                    </td>
                                    <td className="py-2 px-3 text-slate-600">
                                      {VARIANCE_REASON_LABELS[line.varianceReason]}
                                    </td>
                                    <td className="py-2 px-4 text-slate-500">
                                      {line.notes || '—'}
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
        )}

        {/* TAB 3: Open Monthly Counts & Incoming Transfers (Branch Only) */}
        {subTab === 'monthly' && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={monthlySearch}
                  onChange={(e) => setMonthlySearch(e.target.value)}
                  placeholder="بحث في أصناف الفرع..."
                  className="pr-9 pl-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg w-60"
                />
              </div>
              <div className="text-xs text-slate-500">
                أرصدة الجرد المفتوحة لفرعك ({counts.length} صنف) — بدون عرض الأسعار
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse min-w-[780px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">الصنف والوحدة</th>
                      <th className="py-3 px-3 text-left">الوارد المستلم</th>
                      <th className="py-3 px-3 text-left">المنصرف / التجهيز</th>
                      <th className="py-3 px-3 text-left">الجرد الشهري الفعلي</th>
                      <th className="py-3 px-3">السبب</th>
                      <th className="py-3 px-4 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredMonthlyCounts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          لا توجد بنود جرد شهري مفتوحة لهذا الفرع في الفترة الحالية
                        </td>
                      </tr>
                    ) : (
                      filteredMonthlyCounts.map((row) => {
                        const it = itemsMap.get(row.itemId);
                        const locked = row.status === 'audited';
                        const isSaving = savingMonthlyId === row.id;
                        return (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">
                                {it?.name || row.itemId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {it?.sku || ''} · {it?.unit || 'وحدة'}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-left">
                              <BranchQtyInput
                                value={row.purchasesInQty}
                                disabled={locked || isSaving}
                                onCommit={async (val) => {
                                  setSavingMonthlyId(row.id);
                                  try {
                                    await onUpdateCount(row.id, { purchasesInQty: val });
                                  } finally {
                                    setSavingMonthlyId(null);
                                  }
                                }}
                              />
                            </td>
                            <td className="py-2 px-3 text-left">
                              <BranchQtyInput
                                value={row.transfersOutQty}
                                disabled={locked || isSaving}
                                onCommit={async (val) => {
                                  setSavingMonthlyId(row.id);
                                  try {
                                    await onUpdateCount(row.id, { transfersOutQty: val });
                                  } finally {
                                    setSavingMonthlyId(null);
                                  }
                                }}
                              />
                            </td>
                            <td className="py-2 px-3 text-left">
                              <BranchQtyInput
                                value={row.actualEndingQty}
                                disabled={locked || isSaving}
                                highlight
                                onCommit={async (val) => {
                                  setSavingMonthlyId(row.id);
                                  try {
                                    await onUpdateCount(row.id, { actualEndingQty: val });
                                  } finally {
                                    setSavingMonthlyId(null);
                                  }
                                }}
                              />
                            </td>
                            <td className="py-2 px-3">
                              <select
                                value={row.varianceReason}
                                disabled={locked || isSaving}
                                onChange={async (e) => {
                                  setSavingMonthlyId(row.id);
                                  try {
                                    await onUpdateCount(row.id, {
                                      varianceReason: e.target.value as VarianceReason,
                                    });
                                  } finally {
                                    setSavingMonthlyId(null);
                                  }
                                }}
                                className="w-32 px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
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
                            <td className="py-2 px-4 text-center">
                              {locked ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                  <Lock className="w-3.5 h-3.5" />
                                  معتمد
                                </span>
                              ) : (
                                <span className="text-amber-700 font-medium">
                                  مفتوح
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

            {/* Branch Incoming/Outgoing Transfers */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-slate-800 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-amber-600" />
                <span>تحويلات الفرع بالكميات ({transfers.length})</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-4">رقم الإذن</th>
                      <th className="py-2.5 px-3">من</th>
                      <th className="py-2.5 px-3">إلى</th>
                      <th className="py-2.5 px-3">الصنف</th>
                      <th className="py-2.5 px-3 text-left">الكمية</th>
                      <th className="py-2.5 px-4 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transfers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          لا توجد تحويلات مسجلة لفرعك في هذه الفترة
                        </td>
                      </tr>
                    ) : (
                      transfers.map((trf) => {
                        const it = itemsMap.get(trf.itemId);
                        const isIncoming =
                          assignedWarehouse &&
                          trf.toWarehouseId === assignedWarehouse.id;
                        return (
                          <tr key={trf.id}>
                            <td className="py-2.5 px-4 font-mono-num font-semibold">
                              {trf.referenceNo}
                            </td>
                            <td className="py-2.5 px-3">
                              {warehouseNames[trf.fromWarehouseId] || trf.fromWarehouseId}
                            </td>
                            <td className="py-2.5 px-3">
                              {warehouseNames[trf.toWarehouseId] || trf.toWarehouseId}
                            </td>
                            <td className="py-2.5 px-3 font-semibold">
                              {it?.name || trf.itemId}
                            </td>
                            <td
                              className="py-2.5 px-3 text-left font-mono-num tabular-nums font-bold"
                              dir="ltr"
                            >
                              {formatNumber(trf.quantity)} {it?.unit || ''}
                            </td>
                            <td className="py-2.5 px-4 text-center">
                              {trf.status === 'pending' && isIncoming ? (
                                <button
                                  type="button"
                                  onClick={() => onCompleteTransfer(trf.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                  <span>تأكيد الاستلام</span>
                                </button>
                              ) : trf.status === 'completed' ? (
                                <span className="text-emerald-700 font-semibold">
                                  تم الاستلام
                                </span>
                              ) : (
                                <span className="text-amber-700">قيد التوصيل</span>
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
        {/* TAB 4: Factory Requisition Orders & Delivery Shortage/Surplus Verification */}
        {subTab === 'orders' && (
          <div className="space-y-6">
            {/* Create Factory Order Form */}
            <form onSubmit={handleSubmitOrder} className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      طلبية احتياجات فرع {assignedWarehouse?.name} من مصنع أبو فارس
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      سجّل المتوفر عندك حالياً في المطعم والكمية التي تحتاجها من المصنع، لتصل الطلبية مباشرة للمصنع والأونر ومدير الحسابات.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewItemPurpose('stocktake_new_item');
                      setShowNewItemModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    <span>إضافة صنف غير موجود</span>
                  </button>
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
                      placeholder="مثال: توريد صباحي قبل الساعة 11..."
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
                      value={orderCategoryFilter}
                      onChange={(e) => setOrderCategoryFilter(e.target.value)}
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
                        {submittingOrder
                          ? 'جاري الإرسال...'
                          : 'إرسال الطلبية للمصنع والإدارة'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse min-w-[740px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">الصنف والوحدة</th>
                        <th className="py-3 px-3 text-left">
                          الكمية الموجودة بالفرع الآن
                        </th>
                        <th className="py-3 px-3 text-left">
                          الكمية المطلوبة من المصنع
                        </th>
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
                              <div className="font-semibold text-slate-900">
                                {it.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {it.sku} · {it.category} · الوحدة: {it.unit}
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
                                className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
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
                                className="w-24 px-2.5 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border border-amber-300 bg-amber-50/50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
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

            {/* Orders List & Blind Physical Receipt Verification */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    سجل طلبيات الفرع والاستلام ({branchOrders.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    عند وصول الطلبية من المصنع، اضغط «تسجيل الاستلام الفعلي» لتسجيل الكميات المستلمة بالعدّ الفعلي وإرسالها للإدارة.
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
                        headerTitle: `طلبيات ${assignedWarehouse?.name || 'الفرع'} — أبو فارس السوري`,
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
                <div className="py-10 text-center text-xs text-slate-500">
                  لم يتم إرسال أي طلبيات للمصنع بعد.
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
                                ملاحظة المصنع/الإدارة: {ord.adminNotes}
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
                                  headerTitle: `طلبية ${ord.orderNo} — ${assignedWarehouse?.name || ''}`,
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

                        {/* Items summary or blind physical receipt form */}
                        {isReceiving ? (
                          <div className="p-4 space-y-4 bg-white border-t border-slate-200">
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                              <ClipboardCheck className="w-4 h-4 text-sky-600" />
                              <span>
                                أدخل الكمية الفعلية التي استلمتها لكل صنف بالعدّ الفعلي ليتم إرسالها للإدارة للمراجعة والاعتماد:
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

                            {/* Extra unrequested items that arrived with the order */}
                            <div className="p-3 bg-amber-50/50 border border-amber-200 rounded-lg space-y-2.5">
                              <div className="text-xs font-bold text-amber-900">
                                هل وصل مع الطلبية صنف إضافي غير مطلوب واحتجته بالمطعم؟ (اختياري)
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
                                  placeholder="الكمية الإضافية"
                                  value={extraItemPickerQty}
                                  onChange={(e) => setExtraItemPickerQty(e.target.value)}
                                  className="w-28 px-2.5 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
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
                                  <th className="py-2 px-3 text-left">كان بالفرع</th>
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
        )}

        {/* TAB 5: Add Branch Items / External Purchases / Order Surplus */}
        {subTab === 'additions' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Card 1: Create Brand-New Item from Branch */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                    <PackagePlus className="w-4 h-4 text-amber-600" />
                    <span>إضافة صنف أو منتج جديد غير مسجل بالنظام</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    استخدم هذا الخيار إذا كان هناك صنف أو منتج جديد في فرعك سواء للجرد، أو اشتريته من برا للمطعم، أو جاء زيادة مع الطلبية واحتجته.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewItemPurpose('external_purchase');
                    setShowNewItemModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة صنف / منتج جديد الآن</span>
                </button>
              </div>

              {/* Card 2: Quick External Purchase or Surplus Entry for Existing Item */}
              <form
                onSubmit={handleCreateExistingAddition}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
              >
                <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                  <ShoppingBag className="w-4 h-4 text-sky-600" />
                  <span>تسجيل شراء خارجي أو زيادة طلبية لصنف حالي</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      نوع الإضافة
                    </label>
                    <select
                      value={addType}
                      onChange={(e) =>
                        setAddType(e.target.value as BranchAdditionType)
                      }
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="external_purchase">شراء من برا للمطعم</option>
                      <option value="order_surplus">زيادة من الطلبية احتاجها الفرع</option>
                      <option value="stocktake_new_item">إضافة كمية لجرد الفرع</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      الصنف
                    </label>
                    <select
                      value={addItemId}
                      onChange={(e) => setAddItemId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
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
                      الكمية
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      dir="ltr"
                      value={addQty}
                      onChange={(e) => setAddQty(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      التاريخ
                    </label>
                    <input
                      type="date"
                      required
                      dir="ltr"
                      value={addDate}
                      onChange={(e) => setAddDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    maxLength={140}
                    value={addSource}
                    onChange={(e) => setAddSource(e.target.value)}
                    placeholder="المصدر (مثل: سوق الجملة / فاتورة كاش / رقم الطلبية)"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    maxLength={240}
                    value={addNotes}
                    onChange={(e) => setAddNotes(e.target.value)}
                    placeholder="ملاحظات إضافية..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>

                {/* Invoice Photo Capture & Receipt Details */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-amber-600" />
                    <span>بيانات وصورة الفاتورة (تظهر فوراً في قسم المشتريات والفواتير للإدارة)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      maxLength={50}
                      dir="ltr"
                      value={addInvoiceNo}
                      onChange={(e) => setAddInvoiceNo(e.target.value)}
                      placeholder="رقم الفاتورة (اختياري)"
                      className="w-full px-3 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={addInvoiceAmount}
                      onChange={(e) => setAddInvoiceAmount(e.target.value)}
                      placeholder="إجمالي مبلغ الفاتورة المدفوع (اختياري)"
                      className="w-full px-3 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={addInvoiceInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePickAddInvoice}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => addInvoiceInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-amber-600" />
                      <span>تصوير الفاتورة / رفع صورة</span>
                    </button>

                    {addInvoiceImgData && (
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-800">
                        <img
                          src={addInvoiceImgData}
                          alt="معاينة الفاتورة"
                          className="w-7 h-7 object-cover rounded border border-emerald-300"
                        />
                        <span className="truncate max-w-[120px]">
                          {addInvoiceImgName || 'صورة الفاتورة'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAddInvoiceImgData(undefined);
                            setAddInvoiceImgName(undefined);
                          }}
                          className="text-red-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingAddition}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    {savingAddition ? 'جاري التسجيل...' : 'تسجيل ورفع الفاتورة للإدارة'}
                  </button>
                </div>
              </form>
            </div>

            {/* Branch Additions Log */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-bold text-slate-900">
                سجل الأصناف والمشتريات الخارجية والفواتير المرفوعة من الفرع ({branchAdditions.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-4">التاريخ</th>
                      <th className="py-2.5 px-3">النوع</th>
                      <th className="py-2.5 px-3">الصنف</th>
                      <th className="py-2.5 px-3 text-left">الكمية</th>
                      <th className="py-2.5 px-3">المصدر / الملاحظات</th>
                      <th className="py-2.5 px-3 text-center">الفاتورة</th>
                      <th className="py-2.5 px-3">الحالة</th>
                      <th className="py-2.5 px-4 text-left">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {branchAdditions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-500">
                          لا توجد مشتريات خارجية أو أصناف مضافة مسجلة حتى الآن.
                        </td>
                      </tr>
                    ) : (
                      branchAdditions.map((add) => {
                        const it = itemsMap.get(add.itemId);
                        const tMeta = ADDITION_TYPE_META[add.type];
                        return (
                          <tr key={add.id}>
                            <td className="py-2.5 px-4 font-mono-num" dir="ltr">
                              {add.additionDate}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded border ${tMeta.badgeClass}`}
                              >
                                {tMeta.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900">
                              {it?.name || add.itemId}{' '}
                              <span className="text-slate-400 font-normal">
                                ({it?.unit || 'وحدة'})
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-left font-mono-num font-bold" dir="ltr">
                              +{formatNumber(add.quantity)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">
                              <div>
                                {add.sourceNote || '—'}{' '}
                                {add.notes ? `· ${add.notes}` : ''}
                              </div>
                              {(add.invoiceNo || add.invoiceAmount !== undefined) && (
                                <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                                  {add.invoiceNo ? `#${add.invoiceNo}` : ''}
                                  {add.invoiceAmount !== undefined
                                    ? ` · ${formatNumber(add.invoiceAmount)}`
                                    : ''}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {add.invoiceImageData ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewAdditionImage({
                                      title: `${it?.name || add.itemId}${
                                        add.invoiceNo ? ` (${add.invoiceNo})` : ''
                                      }`,
                                      dataUrl: add.invoiceImageData!,
                                      fileName: add.invoiceImageName,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded cursor-pointer"
                                >
                                  <img
                                    src={add.invoiceImageData}
                                    alt="فاتورة"
                                    className="w-5 h-5 rounded object-cover"
                                  />
                                  <Eye className="w-3 h-3 text-slate-700" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                  <ImageIcon className="w-3 h-3" />
                                  <span>—</span>
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {add.status === 'reviewed' ? (
                                <span className="text-emerald-700 font-semibold">
                                  تمت المراجعة
                                </span>
                              ) : (
                                <span className="text-amber-700 font-medium">
                                  مرفوع للإدارة
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-left">
                              {add.status !== 'reviewed' && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteBranchAddition(add.id)}
                                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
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
      </main>

      {/* Lightbox Modal for Branch Invoice Preview */}
      {previewAdditionImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewAdditionImage(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="text-sm font-bold text-slate-900">
                صورة الفاتورة: {previewAdditionImage.title}
              </div>
              <button
                type="button"
                onClick={() => setPreviewAdditionImage(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-100 rounded-lg p-2">
              <img
                src={previewAdditionImage.dataUrl}
                alt="صورة فاتورة الفرع"
                className="max-w-full max-h-[65vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Brand-New Item from Branch Manager (Zero Catalog Prices) */}
      {showNewItemModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                إضافة صنف أو منتج جديد من الفرع
              </h3>
              <button
                type="button"
                onClick={() => setShowNewItemModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateNewBranchItem} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم الصنف / المنتج
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="مثال: مخلل شامي مشكل / خبز برجر إضافي..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الغرض من الإضافة
                  </label>
                  <select
                    value={newItemPurpose}
                    onChange={(e) =>
                      setNewItemPurpose(e.target.value as BranchAdditionType)
                    }
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  >
                    <option value="stocktake_new_item">صنف جديد للجرد</option>
                    <option value="external_purchase">شراء خارجي من برا للمطعم</option>
                    <option value="order_surplus">زيادة وصلت مع الطلبية واحتجتها</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    التصنيف
                  </label>
                  <select
                    value={newItemCategory}
                    onChange={(e) =>
                      setNewItemCategory(e.target.value as ItemCategory)
                    }
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  >
                    {ITEM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الوحدة
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={newItemUnit}
                    onChange={(e) => setNewItemUnit(e.target.value)}
                    placeholder="كجم / عبوة / ربطة / لتر"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الكمية الحالية / المضافة
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={newItemQty}
                    onChange={(e) => setNewItemQty(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    النوع
                  </label>
                  <select
                    value={newItemKind}
                    onChange={(e) => setNewItemKind(e.target.value as ItemKind)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  >
                    <option value="raw">مادة خام</option>
                    <option value="semi_finished">نصف مصنع</option>
                    <option value="finished">منتج تام</option>
                    <option value="packaging">تغليف ومستهلكات</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    كود الصنف (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    dir="ltr"
                    value={newItemSku}
                    onChange={(e) => setNewItemSku(e.target.value)}
                    placeholder="توليد تلقائي إن تُرك فارغاً"
                    className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={140}
                  value={newItemSource}
                  onChange={(e) => setNewItemSource(e.target.value)}
                  placeholder="المصدر / المورد / رقم الطلبية..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={240}
                  value={newItemNotes}
                  onChange={(e) => setNewItemNotes(e.target.value)}
                  placeholder="ملاحظات..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              {/* Optional invoice photo & receipt details */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-amber-600" />
                  <span>إرفاق فاتورة شراء (اختياري — ترفع لقسم الفواتير بالإدارة)</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    maxLength={50}
                    dir="ltr"
                    value={newItemInvoiceNo}
                    onChange={(e) => setNewItemInvoiceNo(e.target.value)}
                    placeholder="رقم الفاتورة"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={newItemInvoiceAmount}
                    onChange={(e) => setNewItemInvoiceAmount(e.target.value)}
                    placeholder="مبلغ الفاتورة"
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={newItemInvoiceInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePickNewItemInvoice}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => newItemInvoiceInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-amber-600" />
                    <span>تصوير / رفع صورة الفاتورة</span>
                  </button>
                  {newItemInvoiceImgData && (
                    <div className="inline-flex items-center gap-2 px-2 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-800">
                      <img
                        src={newItemInvoiceImgData}
                        alt="معاينة"
                        className="w-6 h-6 object-cover rounded"
                      />
                      <span className="truncate max-w-[100px]">
                        {newItemInvoiceImgName || 'فاتورة'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNewItemInvoiceImgData(undefined);
                          setNewItemInvoiceImgName(undefined);
                        }}
                        className="text-red-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewItemModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingNewItem}
                  className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  {savingNewItem ? 'جاري الإضافة...' : 'حفظ وإضافة الصنف للفرع'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const BranchQtyInput: React.FC<{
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
      className={`w-24 px-2 py-1.5 text-left font-mono-num tabular-nums text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100 disabled:text-slate-500 ${
        highlight
          ? 'border-amber-300 bg-amber-50/60 font-bold text-slate-900'
          : 'border-slate-200 bg-white text-slate-800'
      }`}
    />
  );
};
