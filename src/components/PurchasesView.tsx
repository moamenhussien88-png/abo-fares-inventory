import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  Plus,
  Printer,
  Receipt,
  Scale,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  InventoryItem,
  PurchaseInvoiceRecord,
  RecipeBOM,
  Warehouse,
} from '../types';
import { formatCurrency, formatNumber } from '../utils/costing';
import { exportPurchasesExcel } from '../utils/excelExport';
import { compressInvoiceImage } from '../utils/imageUpload';

interface PurchasesViewProps {
  periodKey: string;
  currency: string;
  warehouses: Warehouse[];
  items: InventoryItem[];
  recipes: RecipeBOM[];
  purchases: PurchaseInvoiceRecord[];
  onCreatePurchase: (payload: {
    invoiceNo?: string;
    periodKey: string;
    purchaseDate: string;
    warehouseId: string;
    itemId: string;
    supplierName: string;
    quantity: number;
    purchaseUnitPrice: number;
    extraExpenses: number;
    sellingUnitPrice: number;
    invoiceImageData?: string;
    invoiceImageName?: string;
    notes: string;
    syncToWarehouseCount: boolean;
  }) => Promise<unknown>;
  onUpdatePurchase: (
    id: string,
    patch: {
      invoiceNo?: string;
      supplierName?: string;
      quantity?: number;
      purchaseUnitPrice?: number;
      extraExpenses?: number;
      sellingUnitPrice?: number;
      invoiceImageData?: string;
      invoiceImageName?: string;
      notes?: string;
      status?: 'pending_review' | 'approved';
      syncToWarehouseCount?: boolean;
      updateItemCost?: boolean;
    }
  ) => Promise<void>;
  onDeletePurchase: (id: string) => Promise<void>;
}

function calcLiveMetrics(
  qty: number,
  purUnit: number,
  extra: number,
  sellUnit: number
) {
  const safeQty = Math.max(0, Number.isFinite(qty) ? qty : 0);
  const safePur = Math.max(0, Number.isFinite(purUnit) ? purUnit : 0);
  const safeExtra = Math.max(0, Number.isFinite(extra) ? extra : 0);
  const safeSell = Math.max(0, Number.isFinite(sellUnit) ? sellUnit : 0);

  const totalPurchaseCost = Number((safeQty * safePur + safeExtra).toFixed(2));
  const effectiveUnitCost =
    safeQty > 0 ? Number((totalPurchaseCost / safeQty).toFixed(2)) : 0;
  const totalSellingValue = Number((safeQty * safeSell).toFixed(2));
  const costPct =
    totalSellingValue > 0
      ? Number(((totalPurchaseCost / totalSellingValue) * 100).toFixed(2))
      : 0;
  const netMarginValue = Number(
    (totalSellingValue - totalPurchaseCost).toFixed(2)
  );
  return {
    totalPurchaseCost,
    effectiveUnitCost,
    totalSellingValue,
    costPct,
    netMarginValue,
  };
}

function downloadSafeInvoiceImage(
  dataUrl: string | undefined,
  fallbackName: string
): boolean {
  if (!dataUrl) return false;
  const trimmed = dataUrl.trim();
  const safeImageRe =
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
  if (!safeImageRe.test(trimmed)) return false;
  const extMatch = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,/i);
  const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  const safeName = (fallbackName || `invoice.${ext}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  const finalName = safeName.includes('.') ? safeName : `${safeName}.${ext}`;
  const a = document.createElement('a');
  a.href = trimmed;
  a.download = finalName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  periodKey,
  currency,
  warehouses,
  items,
  recipes,
  purchases,
  onCreatePurchase,
  onUpdatePurchase,
  onDeletePurchase,
}) => {
  const [subTab, setSubTab] = useState<'invoices' | 'by_item' | 'compare'>('invoices');
  const [filterMode, setFilterMode] = useState<
    'all' | 'branch_purchase' | 'admin_purchase' | 'pending_review'
  >('all');
  const [search, setSearch] = useState('');
  const [printState, setPrintState] = useState<
    null | { mode: 'voucher'; invoice: PurchaseInvoiceRecord } | { mode: 'register' }
  >(null);

  useEffect(() => {
    const handleAfterPrint = () => setPrintState(null);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const triggerPrintVoucher = (inv: PurchaseInvoiceRecord) => {
    setPrintState({ mode: 'voucher', invoice: inv });
    requestAnimationFrame(() => {
      setTimeout(() => window.print(), 80);
    });
  };

  const triggerPrintRegister = () => {
    setPrintState({ mode: 'register' });
    requestAnimationFrame(() => {
      setTimeout(() => window.print(), 80);
    });
  };

  // Form state
  const todayStr = new Date().toISOString().slice(0, 10);
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [itemId, setItemId] = useState(items[0]?.id || '');
  const [quantity, setQuantity] = useState('10');
  const [purchaseUnitPrice, setPurchaseUnitPrice] = useState(() =>
    items[0] ? String(items[0].actualAvgCost || 0) : ''
  );
  const [extraExpenses, setExtraExpenses] = useState('0');
  const [sellingUnitPrice, setSellingUnitPrice] = useState(() => {
    const firstId = items[0]?.id;
    const match = recipes.find((r) => r.outputItemId === firstId);
    return match && match.sellingPrice > 0 ? String(match.sellingPrice) : '';
  });
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayStr);
  const [notes, setNotes] = useState('');
  const [syncToWarehouseCount, setSyncToWarehouseCount] = useState(true);
  const [imageData, setImageData] = useState<string | undefined>(undefined);
  const [imageName, setImageName] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modals: Lightbox & Review/Edit Modal
  const [lightboxInvoice, setLightboxInvoice] =
    useState<PurchaseInvoiceRecord | null>(null);
  const [editingInvoice, setEditingInvoice] =
    useState<PurchaseInvoiceRecord | null>(null);
  const [editForm, setEditForm] = useState({
    invoiceNo: '',
    supplierName: '',
    quantity: '',
    purchaseUnitPrice: '',
    extraExpenses: '',
    sellingUnitPrice: '',
    notes: '',
    syncToWarehouseCount: false,
    updateItemCost: true,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const itemsMap = useMemo(
    () => new Map(items.map((i) => [i.id, i])),
    [items]
  );
  const whMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w])),
    [warehouses]
  );

  const handleSelectItem = (nextId: string) => {
    setItemId(nextId);
    const it = itemsMap.get(nextId);
    if (it) {
      setPurchaseUnitPrice(it.actualAvgCost > 0 ? String(it.actualAvgCost) : '');
    }
    const matchingRecipe = recipes.find((r) => r.outputItemId === nextId);
    if (matchingRecipe && matchingRecipe.sellingPrice > 0) {
      setSellingUnitPrice(String(matchingRecipe.sellingPrice));
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const { dataUrl, fileName } = await compressInvoiceImage(file);
      setImageData(dataUrl);
      setImageName(fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل الصورة');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const livePreview = useMemo(() => {
    return calcLiveMetrics(
      Number(quantity) || 0,
      Number(purchaseUnitPrice) || 0,
      Number(extraExpenses) || 0,
      Number(sellingUnitPrice) || 0
    );
  }, [quantity, purchaseUnitPrice, extraExpenses, sellingUnitPrice]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    const qtyNum = Number(quantity);
    if (!warehouseId || !itemId || !Number.isFinite(qtyNum) || qtyNum <= 0) {
      setErrorMsg('يرجى اختيار المخزن والصنف وإدخال كمية موجبة.');
      return;
    }

    setSaving(true);
    try {
      await onCreatePurchase({
        invoiceNo: invoiceNo.trim() || undefined,
        periodKey,
        purchaseDate,
        warehouseId,
        itemId,
        supplierName: supplierName.trim(),
        quantity: qtyNum,
        purchaseUnitPrice: Math.max(0, Number(purchaseUnitPrice) || 0),
        extraExpenses: Math.max(0, Number(extraExpenses) || 0),
        sellingUnitPrice: Math.max(0, Number(sellingUnitPrice) || 0),
        invoiceImageData: imageData,
        invoiceImageName: imageName,
        notes: notes.trim(),
        syncToWarehouseCount,
      });
      setInvoiceNo('');
      setSupplierName('');
      setNotes('');
      setExtraExpenses('0');
      setImageData(undefined);
      setImageName(undefined);
      setFeedback(
        'تم تسجيل فاتورة المشتريات وحساب تكلفة الشراء مقابل البيع بنجاح.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الفاتورة');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (inv: PurchaseInvoiceRecord) => {
    setEditingInvoice(inv);
    const matchingRecipe = recipes.find((r) => r.outputItemId === inv.itemId);
    const suggestedSell =
      inv.sellingUnitPrice > 0
        ? String(inv.sellingUnitPrice)
        : matchingRecipe && matchingRecipe.sellingPrice > 0
        ? String(matchingRecipe.sellingPrice)
        : '0';
    setEditForm({
      invoiceNo: inv.invoiceNo,
      supplierName: inv.supplierName,
      quantity: String(inv.quantity),
      purchaseUnitPrice: String(inv.purchaseUnitPrice),
      extraExpenses: String(inv.extraExpenses),
      sellingUnitPrice: suggestedSell,
      notes: inv.notes || '',
      syncToWarehouseCount: !inv.syncToWarehouseCount,
      updateItemCost: true,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice) return;
    setSavingEdit(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await onUpdatePurchase(editingInvoice.id, {
        invoiceNo: editForm.invoiceNo.trim(),
        supplierName: editForm.supplierName.trim(),
        quantity: Math.max(0.01, Number(editForm.quantity) || editingInvoice.quantity),
        purchaseUnitPrice: Math.max(0, Number(editForm.purchaseUnitPrice) || 0),
        extraExpenses: Math.max(0, Number(editForm.extraExpenses) || 0),
        sellingUnitPrice: Math.max(0, Number(editForm.sellingUnitPrice) || 0),
        notes: editForm.notes.trim(),
        status: 'approved',
        syncToWarehouseCount: editForm.syncToWarehouseCount,
        updateItemCost: editForm.updateItemCost,
      });
      setEditingInvoice(null);
      setFeedback('تم تحديث تسعير الفاتورة واعتمادها بنجاح.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث الفاتورة');
    } finally {
      setSavingEdit(false);
    }
  };

  const editPreview = useMemo(() => {
    return calcLiveMetrics(
      Number(editForm.quantity) || 0,
      Number(editForm.purchaseUnitPrice) || 0,
      Number(editForm.extraExpenses) || 0,
      Number(editForm.sellingUnitPrice) || 0
    );
  }, [editForm]);

  const kpis = useMemo(() => {
    const totalPurchase = purchases.reduce(
      (s, p) => s + p.totalPurchaseCost,
      0
    );
    const withSelling = purchases.filter((p) => p.totalSellingValue > 0);
    const totalSelling = withSelling.reduce(
      (s, p) => s + p.totalSellingValue,
      0
    );
    const purchaseCostOfSold = withSelling.reduce(
      (s, p) => s + p.totalPurchaseCost,
      0
    );
    const avgCostPct =
      totalSelling > 0 ? (purchaseCostOfSold / totalSelling) * 100 : 0;
    const netMargin = totalSelling - purchaseCostOfSold;
    const pendingCount = purchases.filter(
      (p) => p.status === 'pending_review'
    ).length;
    const branchCount = purchases.filter(
      (p) => p.sourceType === 'branch_purchase'
    ).length;
    return {
      totalPurchase,
      totalSelling,
      avgCostPct,
      netMargin,
      pendingCount,
      branchCount,
    };
  }, [purchases]);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (filterMode === 'branch_purchase' && p.sourceType !== 'branch_purchase')
        return false;
      if (filterMode === 'admin_purchase' && p.sourceType !== 'admin_purchase')
        return false;
      if (filterMode === 'pending_review' && p.status !== 'pending_review')
        return false;
      if (!q) return true;
      const itName = (itemsMap.get(p.itemId)?.name || '').toLowerCase();
      const whName = (whMap.get(p.warehouseId)?.name || '').toLowerCase();
      return (
        p.invoiceNo.toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q) ||
        p.submittedByName.toLowerCase().includes(q) ||
        itName.includes(q) ||
        whName.includes(q)
      );
    });
  }, [purchases, filterMode, search, itemsMap, whMap]);

  const groupedByItem = useMemo(() => {
    const map = new Map<
      string,
      {
        itemId: string;
        itemName: string;
        unit: string;
        invoiceCount: number;
        totalQty: number;
        totalPurchaseCost: number;
        totalSellingValue: number;
        soldQty: number;
      }
    >();

    for (const p of purchases) {
      const it = itemsMap.get(p.itemId);
      const prev = map.get(p.itemId) || {
        itemId: p.itemId,
        itemName: it?.name || p.itemId,
        unit: it?.unit || 'وحدة',
        invoiceCount: 0,
        totalQty: 0,
        totalPurchaseCost: 0,
        totalSellingValue: 0,
        soldQty: 0,
      };
      prev.invoiceCount += 1;
      prev.totalQty += p.quantity;
      prev.totalPurchaseCost += p.totalPurchaseCost;
      if (p.totalSellingValue > 0) {
        prev.totalSellingValue += p.totalSellingValue;
        prev.soldQty += p.quantity;
      }
      map.set(p.itemId, prev);
    }

    return Array.from(map.values())
      .map((g) => {
        const avgUnitCost =
          g.totalQty > 0 ? g.totalPurchaseCost / g.totalQty : 0;
        const avgSellPrice =
          g.soldQty > 0 ? g.totalSellingValue / g.soldQty : 0;
        const costPct =
          g.totalSellingValue > 0
            ? (g.totalPurchaseCost / g.totalSellingValue) * 100
            : 0;
        const netMargin = g.totalSellingValue - g.totalPurchaseCost;
        return {
          ...g,
          avgUnitCost,
          avgSellPrice,
          costPct,
          netMargin,
        };
      })
      .sort((a, b) => b.totalPurchaseCost - a.totalPurchaseCost);
  }, [purchases, itemsMap]);

  const comparisonByItem = useMemo(() => {
    const byItem = new Map<string, PurchaseInvoiceRecord[]>();
    for (const p of purchases) {
      const list = byItem.get(p.itemId) || [];
      list.push(p);
      byItem.set(p.itemId, list);
    }

    return Array.from(byItem.entries())
      .map(([id, list]) => {
        const it = itemsMap.get(id);
        const byPrice = [...list].sort(
          (a, b) => a.effectiveUnitCost - b.effectiveUnitCost
        );
        const byDate = [...list].sort((a, b) =>
          b.purchaseDate.localeCompare(a.purchaseDate)
        );
        const lowest = byPrice[0];
        const highest = byPrice[byPrice.length - 1];
        const latest = byDate[0];
        const avgUnitCost =
          list.reduce((s, x) => s + x.effectiveUnitCost, 0) /
          Math.max(1, list.length);
        const spreadValue = highest.effectiveUnitCost - lowest.effectiveUnitCost;
        const spreadPct =
          lowest.effectiveUnitCost > 0
            ? (spreadValue / lowest.effectiveUnitCost) * 100
            : 0;
        const priced = list.filter((x) => x.sellingUnitPrice > 0);
        const avgCostPct =
          priced.length > 0
            ? priced.reduce((s, x) => s + x.costPct, 0) / priced.length
            : 0;

        return {
          itemId: id,
          itemName: it?.name || id,
          unit: it?.unit || 'وحدة',
          invoices: byDate,
          invoiceCount: list.length,
          lowest,
          highest,
          latest,
          avgUnitCost,
          spreadValue,
          spreadPct,
          avgCostPct,
        };
      })
      .sort((a, b) => b.spreadPct - a.spreadPct || b.invoiceCount - a.invoiceCount);
  }, [purchases, itemsMap]);

  return (
    <>
    <div className="no-print space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            إجمالي تكلفة المشتريات المسجلة
          </div>
          <div
            className="text-2xl font-bold text-slate-900 font-mono-num tabular-nums"
            dir="ltr"
          >
            {formatCurrency(kpis.totalPurchase, currency)}
          </div>
          <div className="text-xs text-slate-500">
            إجمالي {purchases.length} فاتورة (منها {kpis.branchCount} فواتير فروع)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            قيمة البيع المقابلة للمشتريات المسعّرة
          </div>
          <div
            className="text-2xl font-bold text-sky-700 font-mono-num tabular-nums"
            dir="ltr"
          >
            {formatCurrency(kpis.totalSelling, currency)}
          </div>
          <div className="text-xs text-slate-500">
            بناءً على سعر البيع المدخل لكل منتج
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            متوسط التكلفة عليا % (الشراء ÷ البيع)
          </div>
          <div
            className={`text-2xl font-bold font-mono-num tabular-nums ${
              kpis.avgCostPct > 65
                ? 'text-red-600'
                : kpis.avgCostPct > 45
                ? 'text-amber-600'
                : 'text-emerald-600'
            }`}
            dir="ltr"
          >
            {formatNumber(kpis.avgCostPct, 1)}%
          </div>
          <div className="text-xs text-slate-500">
            صافي الهامش:{' '}
            <span className="font-mono-num font-semibold text-slate-800" dir="ltr">
              {formatCurrency(kpis.netMargin, currency)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            فواتير الفروع بانتظار المراجعة والتسعير
          </div>
          <div
            className={`text-2xl font-bold font-mono-num tabular-nums ${
              kpis.pendingCount > 0 ? 'text-amber-600' : 'text-emerald-600'
            }`}
            dir="ltr"
          >
            {kpis.pendingCount}
          </div>
          <div className="text-xs text-slate-500">
            فواتير مرفوعة من مديري الفروع بالصور
          </div>
        </div>
      </div>

      {/* Sub-Tabs & Export */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('invoices')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'invoices'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>فواتير المشتريات وحساب التكلفة ({purchases.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('by_item')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'by_item'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>ملخص التكلفة والربحية حسب الصنف ({groupedByItem.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('compare')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'compare'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>مقارنة الفواتير والأسعار ({comparisonByItem.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={purchases.length === 0}
            onClick={triggerPrintRegister}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة الكشف والمقارنة</span>
          </button>

          <button
            type="button"
            disabled={purchases.length === 0}
            onClick={() =>
              exportPurchasesExcel({
                periodKey,
                currency,
                warehouses,
                items,
                purchases:
                  filteredPurchases.length > 0 ? filteredPurchases : purchases,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>تحميل المشتريات Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 cursor-pointer"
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

      {subTab === 'invoices' ? (
        <div className="space-y-6">
          {/* New Purchase & Cost-vs-Selling Calculator Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                تسجيل فاتورة مشتريات وحساب التكلفة (اشتري بكام / بعناه بكام / التكلفة عليا كام)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                أدخل سعر شراء المنتج والمصاريف الإضافية وسعر البيع المتوقع أو الفعلي، وسيحسب النظام فوراً تكلفة الوحدة ونسبة التكلفة عليا وصافي الهامش، مع إمكانية إرفاق صورة الفاتورة.
              </p>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-8 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      المخزن / الفرع المستلم
                    </label>
                    <select
                      required
                      value={warehouseId}
                      onChange={(e) => setWarehouseId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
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
                      الصنف / المنتج
                    </label>
                    <select
                      required
                      value={itemId}
                      onChange={(e) => handleSelectItem(e.target.value)}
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
                      الكمية المشتراة
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      dir="ltr"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      اشتري المنتج بكام؟ (سعر شراء الوحدة)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      dir="ltr"
                      value={purchaseUnitPrice}
                      onChange={(e) => setPurchaseUnitPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-xs font-mono-num font-bold bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      مصاريف إضافية (نقل / عتالة / ضريبة)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={extraExpenses}
                      onChange={(e) => setExtraExpenses(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      بعناه بكام؟ (سعر بيع الوحدة)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={sellingUnitPrice}
                      onChange={(e) => setSellingUnitPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-xs font-mono-num font-bold bg-amber-50/50 border border-amber-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      المورد
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      placeholder="اسم المورد أو الشركة"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      رقم الفاتورة (اختياري)
                    </label>
                    <input
                      type="text"
                      maxLength={50}
                      dir="ltr"
                      value={invoiceNo}
                      onChange={(e) => setInvoiceNo(e.target.value)}
                      placeholder="توليد تلقائي إذا ترك فارغاً"
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تاريخ الفاتورة
                    </label>
                    <input
                      type="date"
                      required
                      dir="ltr"
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
                  <input
                    type="text"
                    maxLength={240}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظات على الفاتورة..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleImagePick}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-amber-600" />
                      <span>تصوير / رفع صورة الفاتورة</span>
                    </button>

                    {imageData && (
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-800">
                        <img
                          src={imageData}
                          alt="معاينة الفاتورة"
                          className="w-7 h-7 object-cover rounded border border-emerald-300"
                        />
                        <span className="truncate max-w-[110px]">
                          {imageName || 'صورة الفاتورة'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setImageData(undefined);
                            setImageName(undefined);
                          }}
                          className="text-red-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToWarehouseCount}
                      onChange={(e) => setSyncToWarehouseCount(e.target.checked)}
                      className="rounded border-slate-300 text-amber-600"
                    />
                    <span>
                      إضافة الكمية لرصيد الوارد بالمخزن وتحديث متوسط التكلفة بالكتالوج تلقائياً
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{saving ? 'جاري الحفظ...' : 'حفظ الفاتورة وحساب التكلفة'}</span>
                  </button>
                </div>
              </div>

              {/* Live Costing Summary Card */}
              <div className="xl:col-span-4 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-900">
                    معاينة التكلفة الفورية للفاتورة
                  </div>
                  <div className="text-[11px] text-slate-500">
                    حساب مباشر قبل الحفظ
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">إجمالي تكلفة الشراء والمصاريف:</span>
                    <span className="font-mono-num font-bold text-slate-900" dir="ltr">
                      {formatCurrency(livePreview.totalPurchaseCost, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">تكلفة الوحدة الفعلية عليا:</span>
                    <span className="font-mono-num font-bold text-slate-900" dir="ltr">
                      {formatCurrency(livePreview.effectiveUnitCost, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                    <span className="text-slate-600">إجمالي قيمة البيع المتوقعة:</span>
                    <span className="font-mono-num font-bold text-sky-700" dir="ltr">
                      {formatCurrency(livePreview.totalSellingValue, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-700 font-semibold">
                      نسبة التكلفة عليا (Cost %):
                    </span>
                    <span
                      className={`font-mono-num font-bold text-base ${
                        livePreview.costPct > 65
                          ? 'text-red-600'
                          : livePreview.costPct > 0
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                      dir="ltr"
                    >
                      {livePreview.totalSellingValue > 0
                        ? `${formatNumber(livePreview.costPct, 1)}%`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                    <span className="text-slate-700 font-semibold">صافي الربح / الهامش:</span>
                    <span
                      className={`font-mono-num font-bold text-base ${
                        livePreview.netMarginValue >= 0
                          ? 'text-emerald-700'
                          : 'text-red-600'
                      }`}
                      dir="ltr"
                    >
                      {livePreview.totalSellingValue > 0
                        ? formatCurrency(livePreview.netMarginValue, currency)
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </form>

          {/* Invoices Table + Filters */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `الكل (${purchases.length})` },
                    {
                      id: 'branch_purchase',
                      label: `فواتير الفروع (${kpis.branchCount})`,
                    },
                    {
                      id: 'admin_purchase',
                      label: `مشتريات الإدارة (${
                        purchases.length - kpis.branchCount
                      })`,
                    },
                    {
                      id: 'pending_review',
                      label: `بانتظار المراجعة (${kpis.pendingCount})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterMode(f.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                      filterMode === f.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[230px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم الفاتورة أو الصنف أو المورد..."
                  className="w-full pr-9 pl-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse min-w-[1060px] text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">الفاتورة والتاريخ</th>
                    <th className="py-3 px-3">الفرع / المخزن والمصدر</th>
                    <th className="py-3 px-3">الصنف والكمية</th>
                    <th className="py-3 px-3 text-left">اشترينا بكام (الشراء)</th>
                    <th className="py-3 px-3 text-left">بعناه بكام (البيع)</th>
                    <th className="py-3 px-3 text-left">التكلفة عليا والهامش</th>
                    <th className="py-3 px-3 text-center">صورة الفاتورة</th>
                    <th className="py-3 px-3 text-center">الحالة</th>
                    <th className="py-3 px-4 text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-500">
                        لا توجد فواتير مشتريات مطابقة حالياً.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchases.map((inv) => {
                      const item = itemsMap.get(inv.itemId);
                      const whName = whMap.get(inv.warehouseId)?.name || inv.warehouseId;
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-mono-num font-bold text-slate-900">
                              {inv.invoiceNo}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                              {inv.purchaseDate}
                            </div>
                            {inv.supplierName && (
                              <div className="text-[11px] text-slate-600">
                                {inv.supplierName}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-900">{whName}</div>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                  inv.sourceType === 'branch_purchase'
                                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {inv.sourceType === 'branch_purchase'
                                  ? 'مرفوعة من الفرع'
                                  : 'مشتريات الإدارة'}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {inv.submittedByName}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-900">
                              {item?.name || inv.itemId}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                              {formatNumber(inv.quantity)} {item?.unit || 'وحدة'}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                            <div className="font-bold text-slate-900">
                              {formatCurrency(inv.totalPurchaseCost, currency)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatCurrency(inv.purchaseUnitPrice, currency)} / وحدة
                              {inv.extraExpenses > 0
                                ? ` + ${formatNumber(inv.extraExpenses)} مصاريف`
                                : ''}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                            {inv.sellingUnitPrice > 0 ? (
                              <>
                                <div className="font-bold text-sky-700">
                                  {formatCurrency(inv.totalSellingValue, currency)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {formatCurrency(inv.sellingUnitPrice, currency)} / وحدة
                                </div>
                              </>
                            ) : (
                              <span className="text-amber-700 font-semibold">
                                غير مسعّر بعد
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                            <div className="font-semibold text-slate-800">
                              {formatCurrency(inv.effectiveUnitCost, currency)} / وحدة
                            </div>
                            {inv.sellingUnitPrice > 0 ? (
                              <div className="text-[11px] flex items-center justify-end gap-2">
                                <span
                                  className={`font-bold ${
                                    inv.costPct > 65
                                      ? 'text-red-600'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {formatNumber(inv.costPct, 1)}%
                                </span>
                                <span
                                  className={`font-semibold ${
                                    inv.netMarginValue >= 0
                                      ? 'text-emerald-700'
                                      : 'text-red-600'
                                  }`}
                                >
                                  ({inv.netMarginValue >= 0 ? '+' : ''}
                                  {formatCurrency(inv.netMarginValue, currency)})
                                </span>
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400">
                                أدخل سعر البيع
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center">
                            {inv.invoiceImageData ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setLightboxInvoice(inv)}
                                  title="معاينة صورة الفاتورة"
                                  className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md cursor-pointer"
                                >
                                  <img
                                    src={inv.invoiceImageData}
                                    alt={`صورة فاتورة ${inv.invoiceNo}`}
                                    className="w-6 h-6 rounded object-cover"
                                  />
                                  <Eye className="w-3.5 h-3.5 text-slate-700" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadSafeInvoiceImage(
                                      inv.invoiceImageData,
                                      inv.invoiceImageName || `${inv.invoiceNo}.jpg`
                                    )
                                  }
                                  title="تحميل صورة الفاتورة"
                                  className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                <ImageIcon className="w-3.5 h-3.5" />
                                <span>لا توجد</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center">
                            {inv.status === 'approved' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>معتمدة</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                                <Clock className="w-3 h-3" />
                                <span>بانتظار المراجعة</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => triggerPrintVoucher(inv)}
                                title="طباعة الفاتورة والورق"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 cursor-pointer whitespace-nowrap"
                              >
                                <Printer className="w-3 h-3" />
                                <span>طباعة</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(inv)}
                                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-slate-900 hover:bg-slate-800 text-white cursor-pointer whitespace-nowrap"
                              >
                                {inv.status === 'pending_review'
                                  ? 'مراجعة وتسعير'
                                  : 'تعديل'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeletePurchase(inv.id)}
                                title="حذف الفاتورة"
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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
        </div>
      ) : subTab === 'by_item' ? (
        /* Sub-tab 2: Item Cost-vs-Selling Summary */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              ملخص تكلفة الشراء مقابل سعر البيع حسب الصنف
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              متوسط سعر الشراء الفعلي والتكلفة عليا % وصافي الربحية الإجمالي لكل صنف
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3 px-4">الصنف والوحدة</th>
                  <th className="py-3 px-3 text-left">عدد الفواتير</th>
                  <th className="py-3 px-3 text-left">إجمالي الكمية</th>
                  <th className="py-3 px-3 text-left">متوسط تكلفة الشراء للوحدة</th>
                  <th className="py-3 px-3 text-left">إجمالي الشراء</th>
                  <th className="py-3 px-3 text-left">متوسط سعر البيع للوحدة</th>
                  <th className="py-3 px-3 text-left">إجمالي البيع</th>
                  <th className="py-3 px-3 text-left">التكلفة عليا %</th>
                  <th className="py-3 px-4 text-left">صافي الهامش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {groupedByItem.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      لا توجد فواتير مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  groupedByItem.map((g) => (
                    <tr key={g.itemId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {g.itemName}{' '}
                        <span className="text-slate-400 font-normal">({g.unit})</span>
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num" dir="ltr">
                        {g.invoiceCount}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num" dir="ltr">
                        {formatNumber(g.totalQty)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num font-semibold" dir="ltr">
                        {formatCurrency(g.avgUnitCost, currency)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num font-bold text-slate-900" dir="ltr">
                        {formatCurrency(g.totalPurchaseCost, currency)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num text-sky-700" dir="ltr">
                        {g.avgSellPrice > 0
                          ? formatCurrency(g.avgSellPrice, currency)
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num font-bold text-sky-700" dir="ltr">
                        {g.totalSellingValue > 0
                          ? formatCurrency(g.totalSellingValue, currency)
                          : '—'}
                      </td>
                      <td
                        className={`py-3 px-3 text-left font-mono-num font-bold ${
                          g.costPct > 65 ? 'text-red-600' : 'text-amber-700'
                        }`}
                        dir="ltr"
                      >
                        {g.totalSellingValue > 0
                          ? `${formatNumber(g.costPct, 1)}%`
                          : '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-left font-mono-num font-bold ${
                          g.netMargin >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                        dir="ltr"
                      >
                        {g.totalSellingValue > 0
                          ? formatCurrency(g.netMargin, currency)
                          : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Sub-tab 3: Invoice & Supplier Price Comparison (Owner & Accountant ONLY) */
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                مقارنة فواتير المشتريات وأسعار الموردين لكل صنف
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                كشف فروقات الأسعار بين الموردين والفروع لاختيار أقل سعر شراء وأفضل هامش ربح — متاح للأونر ومدير الحسابات فقط
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={comparisonByItem.length === 0}
                onClick={triggerPrintRegister}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة جدول المقارنة</span>
              </button>
              <button
                type="button"
                disabled={purchases.length === 0}
                onClick={() =>
                  exportPurchasesExcel({
                    periodKey,
                    currency,
                    warehouses,
                    items,
                    purchases,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>تصدير المقارنة Excel</span>
              </button>
            </div>
          </div>

          {comparisonByItem.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              لا توجد فواتير مشتريات كافية للمقارنة حالياً.
            </div>
          ) : (
            <div className="space-y-4">
              {comparisonByItem.map((comp) => (
                <div
                  key={comp.itemId}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {comp.itemName}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          ({comp.unit}) · {comp.invoiceCount} فاتورة
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-3">
                        <span>
                          أرخص مورد:{' '}
                          <strong className="text-emerald-700">
                            {comp.lowest.supplierName || 'غير محدد'} (
                            {formatCurrency(comp.lowest.effectiveUnitCost, currency)})
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          أعلى سعر:{' '}
                          <strong className="text-red-700">
                            {comp.highest.supplierName || 'غير محدد'} (
                            {formatCurrency(comp.highest.effectiveUnitCost, currency)})
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          متوسط الوحدة:{' '}
                          <strong className="font-mono-num" dir="ltr">
                            {formatCurrency(comp.avgUnitCost, currency)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`px-3 py-1 rounded-lg text-xs font-bold font-mono-num border ${
                          comp.spreadPct > 10
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : comp.spreadPct > 0
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                        dir="ltr"
                      >
                        تفاوت السعر: {formatNumber(comp.spreadPct, 1)}%
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs border-collapse">
                      <thead>
                        <tr className="bg-white border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-4">التاريخ ورقم الفاتورة</th>
                          <th className="py-2.5 px-3">المورد</th>
                          <th className="py-2.5 px-3">المخزن / الفرع</th>
                          <th className="py-2.5 px-3 text-left">الكمية</th>
                          <th className="py-2.5 px-3 text-left">التكلفة الفعلية / وحدة</th>
                          <th className="py-2.5 px-3 text-left">الفرق عن أقل سعر</th>
                          <th className="py-2.5 px-3 text-left">سعر البيع / تكلفة %</th>
                          <th className="py-2.5 px-4 text-center">إجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {comp.invoices.map((inv) => {
                          const diff =
                            inv.effectiveUnitCost - comp.lowest.effectiveUnitCost;
                          const diffPct =
                            comp.lowest.effectiveUnitCost > 0
                              ? (diff / comp.lowest.effectiveUnitCost) * 100
                              : 0;
                          const isCheapest =
                            Math.abs(diff) < 0.001 && comp.invoiceCount > 1;
                          return (
                            <tr key={inv.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4">
                                <span className="font-mono-num font-bold text-slate-900">
                                  {inv.invoiceNo}
                                </span>
                                <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                                  {inv.purchaseDate}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-800">
                                {inv.supplierName || 'غير محدد'}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {whMap.get(inv.warehouseId)?.name || inv.warehouseId}
                              </td>
                              <td className="py-2.5 px-3 text-left font-mono-num" dir="ltr">
                                {formatNumber(inv.quantity)} {comp.unit}
                              </td>
                              <td className="py-2.5 px-3 text-left font-mono-num font-bold text-slate-900" dir="ltr">
                                {formatCurrency(inv.effectiveUnitCost, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-left font-mono-num" dir="ltr">
                                {isCheapest ? (
                                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                                    أقل سعر
                                  </span>
                                ) : diff > 0 ? (
                                  <span className="text-red-600 font-semibold">
                                    +{formatCurrency(diff, currency)} (+
                                    {formatNumber(diffPct, 1)}%)
                                  </span>
                                ) : (
                                  <span className="text-slate-400">فاتورة وحيدة</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-left font-mono-num" dir="ltr">
                                {inv.sellingUnitPrice > 0
                                  ? `${formatCurrency(inv.sellingUnitPrice, currency)} (${formatNumber(inv.costPct, 1)}%)`
                                  : 'غير مسعّر'}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => triggerPrintVoucher(inv)}
                                    title="طباعة الفاتورة والورق"
                                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  {inv.invoiceImageData && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setLightboxInvoice(inv)}
                                        title="عرض الصورة"
                                        className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          downloadSafeInvoiceImage(
                                            inv.invoiceImageData,
                                            inv.invoiceImageName || `${inv.invoiceNo}.jpg`
                                          )
                                        }
                                        title="تحميل صورة الفاتورة"
                                        className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded cursor-pointer"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox Modal for Invoice Photo */}
      {lightboxInvoice && lightboxInvoice.invoiceImageData && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setLightboxInvoice(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  صورة الفاتورة: {lightboxInvoice.invoiceNo}
                </h3>
                <p className="text-xs text-slate-500">
                  {whMap.get(lightboxInvoice.warehouseId)?.name || ''} ·{' '}
                  {lightboxInvoice.purchaseDate} · {lightboxInvoice.submittedByName}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const inv = lightboxInvoice;
                    setLightboxInvoice(null);
                    triggerPrintVoucher(inv);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الفاتورة</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadSafeInvoiceImage(
                      lightboxInvoice.invoiceImageData,
                      lightboxInvoice.invoiceImageName ||
                        `${lightboxInvoice.invoiceNo}.jpg`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل الصورة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxInvoice(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="max-h-[75vh] overflow-auto flex items-center justify-center bg-slate-100 rounded-lg p-2">
              <img
                src={lightboxInvoice.invoiceImageData}
                alt={`صورة فاتورة ${lightboxInvoice.invoiceNo}`}
                className="max-w-full max-h-[70vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}

      {/* Review & Price Verification Modal */}
      {editingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-6 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  مراجعة وتسعير واعتماد الفاتورة ({editingInvoice.invoiceNo})
                </h3>
                <p className="text-xs text-slate-500">
                  {itemsMap.get(editingInvoice.itemId)?.name || editingInvoice.itemId} ·{' '}
                  {whMap.get(editingInvoice.warehouseId)?.name || ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingInvoice(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {editingInvoice.invoiceImageData && (
                <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col items-center justify-center gap-2.5">
                  <img
                    src={editingInvoice.invoiceImageData}
                    alt="صورة فاتورة الفرع"
                    className="max-h-72 w-full object-contain rounded"
                  />
                  <span className="text-[11px] text-slate-500">
                    صورة الفاتورة المرفوعة
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadSafeInvoiceImage(
                          editingInvoice.invoiceImageData,
                          editingInvoice.invoiceImageName ||
                            `${editingInvoice.invoiceNo}.jpg`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-700 text-white rounded hover:bg-emerald-800 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>تحميل الصورة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const inv = editingInvoice;
                        setEditingInvoice(null);
                        triggerPrintVoucher(inv);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" />
                      <span>طباعة الفاتورة</span>
                    </button>
                  </div>
                </div>
              )}

              <div
                className={`${
                  editingInvoice.invoiceImageData ? 'md:col-span-7' : 'md:col-span-12'
                } space-y-3`}
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      رقم الفاتورة
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editForm.invoiceNo}
                      onChange={(e) =>
                        setEditForm({ ...editForm, invoiceNo: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      المورد / المصدر
                    </label>
                    <input
                      type="text"
                      value={editForm.supplierName}
                      onChange={(e) =>
                        setEditForm({ ...editForm, supplierName: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      الكمية
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      dir="ltr"
                      value={editForm.quantity}
                      onChange={(e) =>
                        setEditForm({ ...editForm, quantity: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      سعر شراء الوحدة (اشترينا بكام)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={editForm.purchaseUnitPrice}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          purchaseUnitPrice: e.target.value,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono-num font-bold border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      مصاريف إضافية
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={editForm.extraExpenses}
                      onChange={(e) =>
                        setEditForm({ ...editForm, extraExpenses: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      سعر بيع الوحدة (بعناه بكام)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={editForm.sellingUnitPrice}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          sellingUnitPrice: e.target.value,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono-num font-bold border border-amber-300 bg-amber-50/40 rounded-lg"
                    />
                  </div>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">التكلفة عليا/وحدة</div>
                    <div className="font-mono-num font-bold text-slate-900" dir="ltr">
                      {formatCurrency(editPreview.effectiveUnitCost, currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">نسبة التكلفة عليا</div>
                    <div className="font-mono-num font-bold text-amber-700" dir="ltr">
                      {editPreview.totalSellingValue > 0
                        ? `${formatNumber(editPreview.costPct, 1)}%`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">صافي الهامش</div>
                    <div
                      className={`font-mono-num font-bold ${
                        editPreview.netMarginValue >= 0
                          ? 'text-emerald-700'
                          : 'text-red-600'
                      }`}
                      dir="ltr"
                    >
                      {editPreview.totalSellingValue > 0
                        ? formatCurrency(editPreview.netMarginValue, currency)
                        : '—'}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ملاحظات المراجعة
                  </label>
                  <input
                    type="text"
                    value={editForm.notes}
                    onChange={(e) =>
                      setEditForm({ ...editForm, notes: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="space-y-1.5 text-xs text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.updateItemCost}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          updateItemCost: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300"
                    />
                    <span>تحديث متوسط تكلفة الصنف في الكتالوج بهذا السعر</span>
                  </label>
                  {!editingInvoice.syncToWarehouseCount && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.syncToWarehouseCount}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            syncToWarehouseCount: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300"
                      />
                      <span>ترحيل الكمية لرصيد الوارد بالمخزن</span>
                    </label>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingInvoice(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-5 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    {savingEdit ? 'جاري الاعتماد...' : 'اعتماد وحفظ التسعير'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>

    {/* Dedicated Print-Only View for Voucher or Full Purchases & Comparison Register */}
    <div className="print-only bg-white text-black p-6 space-y-5" dir="rtl">
      <div className="flex items-center justify-between border-b-2 border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
            alt="شعار أبو فارس السوري"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-lg object-cover border border-slate-300"
          />
          <div>
            <h2 className="text-lg font-bold">
              {printState?.mode === 'voucher'
                ? `سند ومستند فاتورة مشتريات رقم ${printState.invoice.invoiceNo}`
                : `كشف فواتير المشتريات ومقارنة أسعار الموردين — ${periodKey}`}
            </h2>
            <p className="text-xs text-slate-600">
              مصنع ومطاعم أبو فارس السوري · مستند إداري خاص بالأونر ومدير الحسابات
            </p>
          </div>
        </div>
        <div className="text-xs text-left text-slate-600">
          <div>تاريخ الطباعة: {new Date().toLocaleDateString('ar-EG')}</div>
          <div>العملة: {currency}</div>
        </div>
      </div>

      {printState?.mode === 'voucher' ? (() => {
        const inv = printState.invoice;
        const it = itemsMap.get(inv.itemId);
        const wh = whMap.get(inv.warehouseId);
        return (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 text-xs border border-slate-300 rounded-lg p-4">
              <div><strong>رقم الفاتورة:</strong> {inv.invoiceNo}</div>
              <div><strong>تاريخ الشراء:</strong> {inv.purchaseDate}</div>
              <div><strong>المخزن / الفرع:</strong> {wh?.name || inv.warehouseId}</div>
              <div><strong>المورد:</strong> {inv.supplierName || 'غير محدد'}</div>
              <div><strong>الصنف:</strong> {it?.name || inv.itemId} ({it?.unit || 'وحدة'})</div>
              <div><strong>الكمية المشتراة:</strong> {formatNumber(inv.quantity)} {it?.unit || ''}</div>
              <div><strong>أُدخلت بواسطة:</strong> {inv.submittedByName}</div>
              <div><strong>الحالة:</strong> {inv.status === 'approved' ? 'معتمدة' : 'بانتظار المراجعة'}</div>
            </div>

            <table className="w-full text-right text-xs border-collapse border border-slate-400">
              <thead>
                <tr className="bg-slate-100">
                  <th className="p-2 border border-slate-400">سعر شراء الوحدة</th>
                  <th className="p-2 border border-slate-400">مصاريف إضافية</th>
                  <th className="p-2 border border-slate-400">إجمالي تكلفة الشراء</th>
                  <th className="p-2 border border-slate-400">تكلفة الوحدة الفعلية</th>
                  <th className="p-2 border border-slate-400">سعر البيع</th>
                  <th className="p-2 border border-slate-400">نسبة التكلفة %</th>
                  <th className="p-2 border border-slate-400">صافي الهامش</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-2 border border-slate-400 font-mono-num" dir="ltr">
                    {formatCurrency(inv.purchaseUnitPrice, currency)}
                  </td>
                  <td className="p-2 border border-slate-400 font-mono-num" dir="ltr">
                    {formatCurrency(inv.extraExpenses, currency)}
                  </td>
                  <td className="p-2 border border-slate-400 font-mono-num font-bold" dir="ltr">
                    {formatCurrency(inv.totalPurchaseCost, currency)}
                  </td>
                  <td className="p-2 border border-slate-400 font-mono-num font-bold" dir="ltr">
                    {formatCurrency(inv.effectiveUnitCost, currency)}
                  </td>
                  <td className="p-2 border border-slate-400 font-mono-num" dir="ltr">
                    {inv.sellingUnitPrice > 0
                      ? formatCurrency(inv.sellingUnitPrice, currency)
                      : 'غير مسعّر'}
                  </td>
                  <td className="p-2 border border-slate-400 font-mono-num font-bold" dir="ltr">
                    {inv.sellingUnitPrice > 0 ? `${formatNumber(inv.costPct, 1)}%` : '—'}
                  </td>
                  <td className="p-2 border border-slate-400 font-mono-num font-bold" dir="ltr">
                    {inv.sellingUnitPrice > 0
                      ? formatCurrency(inv.netMarginValue, currency)
                      : '—'}
                  </td>
                </tr>
              </tbody>
            </table>

            {inv.notes && (
              <div className="text-xs border border-slate-300 rounded p-3">
                <strong>ملاحظات الفاتورة:</strong> {inv.notes}
              </div>
            )}

            {inv.invoiceImageData && (
              <div className="space-y-2">
                <div className="text-xs font-bold">صورة الفاتورة المرفقة:</div>
                <div className="border border-slate-300 rounded-lg p-3 flex justify-center">
                  <img
                    src={inv.invoiceImageData}
                    alt={`صورة فاتورة ${inv.invoiceNo}`}
                    className="max-h-[460px] object-contain"
                  />
                </div>
              </div>
            )}
          </div>
        );
      })() : (
        <div className="space-y-6">
          <div className="grid grid-cols-4 gap-3 text-xs border border-slate-300 rounded-lg p-3">
            <div><strong>عدد الفواتير:</strong> {filteredPurchases.length}</div>
            <div><strong>إجمالي الشراء:</strong> {formatCurrency(kpis.totalPurchase, currency)}</div>
            <div><strong>إجمالي البيع المسعّر:</strong> {formatCurrency(kpis.totalSelling, currency)}</div>
            <div><strong>متوسط التكلفة %:</strong> {formatNumber(kpis.avgCostPct, 1)}%</div>
          </div>

          <table className="w-full text-right text-[11px] border-collapse border border-slate-400">
            <thead>
              <tr className="bg-slate-100">
                <th className="p-2 border border-slate-400">رقم الفاتورة</th>
                <th className="p-2 border border-slate-400">التاريخ</th>
                <th className="p-2 border border-slate-400">المخزن/الفرع</th>
                <th className="p-2 border border-slate-400">المورد</th>
                <th className="p-2 border border-slate-400">الصنف</th>
                <th className="p-2 border border-slate-400">الكمية</th>
                <th className="p-2 border border-slate-400">إجمالي الشراء</th>
                <th className="p-2 border border-slate-400">تكلفة الوحدة</th>
                <th className="p-2 border border-slate-400">التكلفة %</th>
              </tr>
            </thead>
            <tbody>
              {filteredPurchases.map((inv) => {
                const it = itemsMap.get(inv.itemId);
                return (
                  <tr key={inv.id}>
                    <td className="p-1.5 border border-slate-400 font-mono-num">{inv.invoiceNo}</td>
                    <td className="p-1.5 border border-slate-400 font-mono-num">{inv.purchaseDate}</td>
                    <td className="p-1.5 border border-slate-400">{whMap.get(inv.warehouseId)?.name || inv.warehouseId}</td>
                    <td className="p-1.5 border border-slate-400">{inv.supplierName || '—'}</td>
                    <td className="p-1.5 border border-slate-400">{it?.name || inv.itemId}</td>
                    <td className="p-1.5 border border-slate-400 font-mono-num" dir="ltr">
                      {formatNumber(inv.quantity)} {it?.unit || ''}
                    </td>
                    <td className="p-1.5 border border-slate-400 font-mono-num" dir="ltr">
                      {formatCurrency(inv.totalPurchaseCost, currency)}
                    </td>
                    <td className="p-1.5 border border-slate-400 font-mono-num" dir="ltr">
                      {formatCurrency(inv.effectiveUnitCost, currency)}
                    </td>
                    <td className="p-1.5 border border-slate-400 font-mono-num" dir="ltr">
                      {inv.sellingUnitPrice > 0 ? `${formatNumber(inv.costPct, 1)}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {comparisonByItem.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold">ملخص مقارنة أسعار الموردين لكل صنف</h3>
              <table className="w-full text-right text-[11px] border-collapse border border-slate-400">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="p-2 border border-slate-400">الصنف</th>
                    <th className="p-2 border border-slate-400">عدد الفواتير</th>
                    <th className="p-2 border border-slate-400">أرخص سعر ومورد</th>
                    <th className="p-2 border border-slate-400">أعلى سعر ومورد</th>
                    <th className="p-2 border border-slate-400">المتوسط</th>
                    <th className="p-2 border border-slate-400">التفاوت %</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonByItem.map((c) => (
                    <tr key={c.itemId}>
                      <td className="p-1.5 border border-slate-400">{c.itemName}</td>
                      <td className="p-1.5 border border-slate-400 font-mono-num">{c.invoiceCount}</td>
                      <td className="p-1.5 border border-slate-400">
                        {formatCurrency(c.lowest.effectiveUnitCost, currency)} ({c.lowest.supplierName || 'غير محدد'})
                      </td>
                      <td className="p-1.5 border border-slate-400">
                        {formatCurrency(c.highest.effectiveUnitCost, currency)} ({c.highest.supplierName || 'غير محدد'})
                      </td>
                      <td className="p-1.5 border border-slate-400 font-mono-num">
                        {formatCurrency(c.avgUnitCost, currency)}
                      </td>
                      <td className="p-1.5 border border-slate-400 font-mono-num">
                        {formatNumber(c.spreadPct, 1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
    </>
  );
};
