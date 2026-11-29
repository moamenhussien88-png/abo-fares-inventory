import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Edit3,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { InventoryItem, ItemCategory, ItemKind, Warehouse } from '../types';
import { formatCurrency, formatNumber } from '../utils/costing';
import {
  exportItemsCatalogExcel,
  ParsedCatalogItemRow,
  parseItemsCatalogSpreadsheetFile,
} from '../utils/excelExport';
import { compressInvoiceImage } from '../utils/imageUpload';

export interface ExtractedImageItemRow extends ParsedCatalogItemRow {
  quantity: number;
}

interface ItemsCatalogViewProps {
  items: InventoryItem[];
  warehouses?: Warehouse[];
  periodKey?: string;
  currency: string;
  canManageCatalog?: boolean;
  onSaveItem: (
    itemPayload: Omit<InventoryItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    editingId?: string
  ) => Promise<InventoryItem | undefined>;
  onDeleteItem: (id: string) => Promise<void>;
  onBulkImportItems: (
    itemsPayload: Array<
      ParsedCatalogItemRow & { imageData?: string; imageName?: string }
    >,
    mode: 'merge' | 'replace',
    sharedImage?: { imageData?: string; imageName?: string }
  ) => Promise<{
    created: number;
    updated: number;
    total: number;
    savedItems?: Array<{ id: string; sku: string; name: string }>;
  }>;
  onExtractItemsFromImage?: (imageData: string) => Promise<{
    supplierName: string;
    invoiceNo: string;
    items: ExtractedImageItemRow[];
  }>;
  onCreatePurchase?: (payload: {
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
}

const CATEGORIES: ItemCategory[] = [
  'لحوم ودواجن',
  'حبوب وبقوليات',
  'زيوت وطحينة',
  'بهارات وإضافات',
  'منتجات مصنعة',
  'تغليف ومستهلكات',
];

const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  raw: 'خامة أولية',
  semi_finished: 'نصف مصنع (بالمصنع)',
  finished: 'منتج تام',
  packaging: 'مواد تغليف',
};

function createEmptyManualRow(index: number): ExtractedImageItemRow {
  return {
    sku: `INV-ITM-${String(index).padStart(3, '0')}`,
    name: '',
    category: 'تغليف ومستهلكات',
    unit: 'قطعة',
    standardCost: 0,
    actualAvgCost: 0,
    minStockLevel: 50,
    itemKind: 'packaging',
    quantity: 1,
  };
}

export const ItemsCatalogView: React.FC<ItemsCatalogViewProps> = ({
  items,
  warehouses = [],
  periodKey = '2026-11',
  currency,
  canManageCatalog = false,
  onSaveItem,
  onDeleteItem,
  onBulkImportItems,
  onExtractItemsFromImage,
  onCreatePurchase,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ItemCategory>('تغليف ومستهلكات');
  const [unit, setUnit] = useState('قطعة');
  const [stdCost, setStdCost] = useState('0');
  const [actCost, setActCost] = useState('0');
  const [minStock, setMinStock] = useState('50');
  const [kind, setKind] = useState<ItemKind>('packaging');
  const [itemImageData, setItemImageData] = useState<string | undefined>(undefined);
  const [itemImageName, setItemImageName] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const singleImageRef = useRef<HTMLInputElement | null>(null);

  // Lightbox for item photo
  const [previewItem, setPreviewItem] = useState<InventoryItem | null>(null);

  // Excel bulk import state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [parsedRows, setParsedRows] = useState<ParsedCatalogItemRow[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const [importSuccessMsg, setImportSuccessMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Photo / Invoice multi-item modal state
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [mediaImageData, setMediaImageData] = useState<string | undefined>(undefined);
  const [mediaImageName, setMediaImageName] = useState<string | undefined>(undefined);
  const [mediaRows, setMediaRows] = useState<ExtractedImageItemRow[]>([
    createEmptyManualRow(1),
  ]);
  const [mediaExtractLoading, setMediaExtractLoading] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [mediaInfo, setMediaInfo] = useState('');
  const [mediaSupplierName, setMediaSupplierName] = useState('');
  const [mediaInvoiceNo, setMediaInvoiceNo] = useState('');
  const [mediaWarehouseId, setMediaWarehouseId] = useState(
    warehouses[0]?.id || ''
  );
  const [attachImageToItems, setAttachImageToItems] = useState(true);
  const [alsoCreatePurchase, setAlsoCreatePurchase] = useState(false);
  const [mediaSaving, setMediaSaving] = useState(false);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  const existingSkuSet = useMemo(
    () => new Set(items.map((i) => i.sku.trim().toLowerCase())),
    [items]
  );
  const existingNameSet = useMemo(
    () => new Set(items.map((i) => i.name.trim().toLowerCase())),
    [items]
  );

  const filtered = useMemo(() => {
    return items.filter((it) => {
      if (catFilter !== 'all' && it.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (
          !it.name.toLowerCase().includes(q) &&
          !it.sku.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [items, search, catFilter]);

  const openNew = () => {
    if (!canManageCatalog) return;
    setEditingItem(null);
    setSku(`SKU-${items.length + 101}`);
    setName('');
    setCategory('تغليف ومستهلكات');
    setUnit('قطعة');
    setStdCost('0');
    setActCost('0');
    setMinStock('50');
    setKind('packaging');
    setItemImageData(undefined);
    setItemImageName(undefined);
    setShowModal(true);
  };

  const openEdit = (it: InventoryItem) => {
    if (!canManageCatalog) return;
    setEditingItem(it);
    setSku(it.sku);
    setName(it.name);
    setCategory(it.category);
    setUnit(it.unit);
    setStdCost(String(it.standardCost));
    setActCost(String(it.actualAvgCost));
    setMinStock(String(it.minStockLevel));
    setKind(it.itemKind);
    setItemImageData(it.imageData);
    setItemImageName(it.imageName);
    setShowModal(true);
  };

  const handleSingleImagePick = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { dataUrl, fileName } = await compressInvoiceImage(file);
      setItemImageData(dataUrl);
      setItemImageName(fileName);
    } catch (err: any) {
      setImportError(err?.message || 'تعذر تجهيز الصورة المختارة');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCatalog || !name.trim() || !sku.trim()) return;
    setSaving(true);
    try {
      await onSaveItem(
        {
          sku: sku.trim().slice(0, 40),
          name: name.trim().slice(0, 120),
          category,
          unit: unit.trim().slice(0, 20),
          standardCost: Math.max(0, Number(stdCost) || 0),
          actualAvgCost: Math.max(0, Number(actCost) || 0),
          minStockLevel: Math.max(0, Number(minStock) || 0),
          itemKind: kind,
          imageData: itemImageData ?? '',
          imageName: itemImageName ?? '',
        },
        editingItem?.id
      );
      setShowModal(false);
    } finally {
      setSaving(false);
    }
  };

  const openImportModal = () => {
    if (!canManageCatalog) return;
    setImportError('');
    setParsedRows([]);
    setImportFileName('');
    setImportMode('merge');
    setShowImportModal(true);
  };

  const handleSpreadsheetPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageCatalog) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setImportFileName(file.name);
    try {
      const rows = await parseItemsCatalogSpreadsheetFile(file);
      setParsedRows(rows);
    } catch (err: any) {
      setParsedRows([]);
      setImportError(
        err?.message || 'تعذر قراءة ملف الإكسل، تأكد من صيغته (.xlsx أو .csv)'
      );
    }
  };

  const handleConfirmImport = async () => {
    if (!canManageCatalog || parsedRows.length === 0) return;
    setImporting(true);
    setImportError('');
    try {
      const result = await onBulkImportItems(parsedRows, importMode);
      setShowImportModal(false);
      setImportSuccessMsg(
        importMode === 'replace'
          ? `تم اعتماد شيت الإكسل كقاعدة بيانات للكتالوج (${result.total} صنف، منها ${result.updated} محدث و ${result.created} جديد).`
          : `تم استيراد الشيت بنجاح: إضافة ${result.created} صنف جديد وتحديث ${result.updated} صنف (الإجمالي ${result.total} صنف).`
      );
    } catch (err: any) {
      setImportError(err?.message || 'حدث خطأ أثناء حفظ الأصناف في قاعدة البيانات');
    } finally {
      setImporting(false);
    }
  };

  // Photo / Invoice handlers
  const openMediaModal = () => {
    if (!canManageCatalog) return;
    setMediaImageData(undefined);
    setMediaImageName(undefined);
    setMediaRows([createEmptyManualRow(1)]);
    setMediaError('');
    setMediaInfo('');
    setMediaSupplierName('');
    setMediaInvoiceNo('');
    setMediaWarehouseId(warehouses[0]?.id || '');
    setAttachImageToItems(true);
    setAlsoCreatePurchase(false);
    setShowMediaModal(true);
  };

  const handleMediaImagePick = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (!canManageCatalog) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError('');
    setMediaInfo('');
    try {
      const { dataUrl, fileName } = await compressInvoiceImage(file);
      setMediaImageData(dataUrl);
      setMediaImageName(fileName);
    } catch (err: any) {
      setMediaError(err?.message || 'تعذر تجهيز الصورة المختارة');
    }
  };

  const handleExtractFromMediaImage = async () => {
    if (!canManageCatalog || !mediaImageData || !onExtractItemsFromImage) return;
    setMediaExtractLoading(true);
    setMediaError('');
    setMediaInfo('');
    try {
      const res = await onExtractItemsFromImage(mediaImageData);
      if (res.supplierName) setMediaSupplierName(res.supplierName);
      if (res.invoiceNo) setMediaInvoiceNo(res.invoiceNo);
      if (res.items.length > 0) {
        setMediaRows(res.items);
        setMediaInfo(
          `تم استخراج ${res.items.length} صنف من الصورة بنجاح — يمكنك مراجعة البيانات وتعديلها قبل الحفظ.`
        );
      } else {
        setMediaError(
          'لم يتم التعرف على صفوف واضحة داخل الصورة؛ يمكنك إضافة الأصناف يدوياً في الجدول بجانب الصورة.'
        );
      }
    } catch (err: any) {
      setMediaError(
        err?.message ||
          'تعذر استخراج الأصناف تلقائياً؛ يمكنك إدخال الأصناف يدوياً في الجدول بجانب الصورة.'
      );
    } finally {
      setMediaExtractLoading(false);
    }
  };

  const updateMediaRow = (
    idx: number,
    patch: Partial<ExtractedImageItemRow>
  ) => {
    setMediaRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    );
  };

  const removeMediaRow = (idx: number) => {
    setMediaRows((prev) =>
      prev.length <= 1 ? [createEmptyManualRow(1)] : prev.filter((_, i) => i !== idx)
    );
  };

  const handleSaveMediaItems = async () => {
    if (!canManageCatalog) return;
    const validRows = mediaRows.filter((r) => r.name.trim().length > 0);
    if (validRows.length === 0) {
      setMediaError('يرجى إدخال اسم صنف واحد على الأقل قبل الحفظ.');
      return;
    }

    setMediaSaving(true);
    setMediaError('');
    try {
      const payload = validRows.map((r, i) => ({
        sku: r.sku.trim() || `IMG-ITM-${String(items.length + i + 1).padStart(3, '0')}`,
        name: r.name.trim(),
        category: r.category,
        unit: r.unit.trim() || 'قطعة',
        standardCost: Math.max(0, Number(r.standardCost) || 0),
        actualAvgCost: Math.max(
          0,
          Number(r.actualAvgCost) || Number(r.standardCost) || 0
        ),
        minStockLevel: Math.max(0, Number(r.minStockLevel) || 50),
        itemKind: r.itemKind,
      }));

      const sharedImage =
        attachImageToItems && mediaImageData
          ? { imageData: mediaImageData, imageName: mediaImageName }
          : undefined;

      const result = await onBulkImportItems(payload, 'merge', sharedImage);

      if (alsoCreatePurchase && onCreatePurchase && mediaWarehouseId) {
        const today = new Date().toISOString().slice(0, 10);
        const savedList = result.savedItems || [];
        for (let i = 0; i < validRows.length; i++) {
          const r = validRows[i];
          const pSku = payload[i].sku.trim().toLowerCase();
          const pName = payload[i].name.trim().toLowerCase();
          const matchedSaved =
            savedList.find(
              (it) =>
                it.sku.trim().toLowerCase() === pSku ||
                it.name.trim().toLowerCase() === pName
            ) ||
            items.find(
              (it) =>
                it.sku.trim().toLowerCase() === pSku ||
                it.name.trim().toLowerCase() === pName
            );
          if (matchedSaved && r.quantity > 0) {
            await onCreatePurchase({
              invoiceNo: mediaInvoiceNo.trim() || undefined,
              periodKey,
              purchaseDate: today,
              warehouseId: mediaWarehouseId,
              itemId: matchedSaved.id,
              supplierName: mediaSupplierName.trim(),
              quantity: Math.max(0.01, Number(r.quantity) || 1),
              purchaseUnitPrice: Math.max(0, Number(r.actualAvgCost) || 0),
              extraExpenses: 0,
              sellingUnitPrice: 0,
              invoiceImageData: mediaImageData,
              invoiceImageName: mediaImageName,
              notes: 'مسجل من شاشة إضافة الأصناف بالصورة/الفاتورة',
              syncToWarehouseCount: true,
            });
          }
        }
      }

      setShowMediaModal(false);
      setImportSuccessMsg(
        `تم حفظ ${validRows.length} صنف من الصورة/الفاتورة بنجاح (جديد: ${result.created} · محدث: ${result.updated} · الإجمالي: ${result.total} صنف).`
      );
    } catch (err: any) {
      setMediaError(err?.message || 'حدث خطأ أثناء حفظ الأصناف في قاعدة البيانات');
    } finally {
      setMediaSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {importSuccessMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{importSuccessMsg}</span>
          </div>
          <button
            onClick={() => setImportSuccessMsg('')}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {canManageCatalog && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-bold text-slate-800">
                طرق إضافة الأصناف وتحديث الكتالوج (صلاحية الأونر ومدير الحسابات فقط)
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              يمكنك إضافة الأصناف من شيت إكسل أو من صورة/فاتورة مورد أو يدوياً بصورة للصنف
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={openMediaModal}
              className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>إضافة أصناف من صورة أو فاتورة</span>
            </button>

            <button
              type="button"
              onClick={openImportModal}
              className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-950 dark:text-slate-950 bg-amber-400 hover:bg-amber-500 rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>استيراد شيت أصناف Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={() => exportItemsCatalogExcel({ items, currency })}
              className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>تصدير / تحميل قالب Excel</span>
            </button>

            <button
              type="button"
              onClick={openNew}
              className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إضافة صنف يدوي (مع صورة)</span>
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في الأصناف أو الأكواد..."
              className="pr-9 pl-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg w-60 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
          >
            <option value="all">جميع التصنيفات ({items.length})</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="text-xs text-slate-500">
          عرض <strong className="text-slate-900">{filtered.length}</strong> من إجمالي{' '}
          <strong className="text-slate-900">{items.length}</strong> صنف
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">الكود</th>
                <th className="py-3 px-3">اسم الصنف والصورة</th>
                <th className="py-3 px-3">التصنيف والنوع</th>
                <th className="py-3 px-3">الوحدة</th>
                <th className="py-3 px-3 text-left">التكلفة المعيارية</th>
                <th className="py-3 px-3 text-left">التكلفة الفعلية</th>
                <th className="py-3 px-3 text-left">انحراف السعر</th>
                <th className="py-3 px-4 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((it) => {
                const diff = it.actualAvgCost - it.standardCost;
                const pct =
                  it.standardCost > 0 ? (diff / it.standardCost) * 100 : 0;
                return (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                      {it.sku}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        {it.imageData && (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(it)}
                            className="w-8 h-8 rounded-lg overflow-hidden border border-slate-300 shrink-0 hover:ring-2 hover:ring-amber-500 cursor-pointer"
                            title="عرض صورة الصنف / الفاتورة"
                          >
                            <img
                              src={it.imageData}
                              alt={it.name}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        )}
                        <span>{it.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      {it.category} · {ITEM_KIND_LABELS[it.itemKind]}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-700">{it.unit}</td>
                    <td
                      className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700"
                      dir="ltr"
                    >
                      {formatCurrency(it.standardCost, currency)}
                    </td>
                    <td
                      className="py-3 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900"
                      dir="ltr"
                    >
                      {formatCurrency(it.actualAvgCost, currency)}
                    </td>
                    <td
                      className={`py-3 px-3 text-left font-mono-num tabular-nums text-xs font-semibold ${
                        diff > 0.01
                          ? 'text-red-600'
                          : diff < -0.01
                          ? 'text-emerald-600'
                          : 'text-slate-500'
                      }`}
                      dir="ltr"
                    >
                      {pct > 0 ? '+' : ''}
                      {formatNumber(pct, 1)}%
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="inline-flex items-center gap-2">
                        {it.imageData && (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(it)}
                            className="p-1 text-sky-600 hover:text-sky-800 cursor-pointer"
                            title="عرض الصورة"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        {canManageCatalog && (
                          <>
                            <button
                              onClick={() => openEdit(it)}
                              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              title="تعديل الصنف"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => onDeleteItem(it.id)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              title="حذف الصنف"
                            >
                              <Trash2 className="w-4 h-4" />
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

      {/* Single Item Modal (with optional Photo) */}
      {showModal && canManageCatalog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingItem ? 'تعديل بيانات الصنف' : 'إضافة صنف جديد للكتالوج'}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الكود (SKU)
                  </label>
                  <input
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الوحدة
                  </label>
                  <input
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم الصنف
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    التصنيف
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ItemCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الطبيعة
                  </label>
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ItemKind)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="raw">خامة أولية</option>
                    <option value="semi_finished">نصف مصنع</option>
                    <option value="finished">منتج تام</option>
                    <option value="packaging">تغليف</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    التكلفة المعيارية
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={stdCost}
                    onChange={(e) => setStdCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    متوسط التكلفة الفعلي
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={actCost}
                    onChange={(e) => setActCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    حد إعادة الطلب
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div className="border border-dashed border-slate-300 rounded-xl p-3 space-y-2 bg-slate-50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-sky-600" />
                    <span>صورة الصنف أو الفاتورة المرفقة (اختياري)</span>
                  </span>
                  <input
                    ref={singleImageRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleSingleImagePick}
                    className="hidden"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => singleImageRef.current?.click()}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer"
                    >
                      {itemImageData ? 'تغيير الصورة' : 'رفع صورة'}
                    </button>
                    {itemImageData && (
                      <button
                        type="button"
                        onClick={() => {
                          setItemImageData(undefined);
                          setItemImageName(undefined);
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                      >
                        حذف الصورة
                      </button>
                    )}
                  </div>
                </div>
                {itemImageData && (
                  <div className="flex items-center gap-3 pt-1">
                    <img
                      src={itemImageData}
                      alt={itemImageName || 'صورة الصنف'}
                      className="w-16 h-16 rounded-lg object-cover border border-slate-300"
                    />
                    <span className="text-xs text-slate-500 truncate">
                      {itemImageName || 'صورة مرفقة'}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ الصنف'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Excel Bulk Import Modal */}
      {showImportModal && canManageCatalog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-amber-600" />
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    استيراد شيت أصناف Excel لقاعدة البيانات
                  </h3>
                  <p className="text-xs text-slate-500">
                    متاح للأونر ومدير الحسابات فقط · يدعم ملفات (.xlsx) أو (.csv UTF-8) ويكتشف الأعمدة تلقائياً
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 text-xs text-slate-600">
                  <div className="font-semibold text-slate-800">
                    الأعمدة المدعومة تلقائياً:
                  </div>
                  <div>
                    كود الصنف (SKU)، اسم الصنف، التصنيف، الطبيعة، الوحدة، التكلفة المعيارية، التكلفة الفعلية/السعر، حد إعادة الطلب
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.csv,.txt"
                    onChange={handleSpreadsheetPick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 dark:text-slate-950 bg-amber-400 hover:bg-amber-500 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {importFileName ? 'اختيار ملف آخر' : 'اختيار ملف Excel / CSV'}
                    </span>
                  </button>
                </div>
              </div>

              {importFileName && (
                <div className="text-xs text-slate-700 flex items-center justify-between bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2">
                  <span>
                    الملف المختار:{' '}
                    <strong className="text-slate-900">{importFileName}</strong>
                  </span>
                  {parsedRows.length > 0 && (
                    <span className="font-semibold text-amber-900">
                      تم قراءة {parsedRows.length} صنف جاهز للاستيراد
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label
                  className={`border rounded-xl p-3 cursor-pointer flex items-start gap-2.5 text-xs ${
                    importMode === 'merge'
                      ? 'border-amber-500 bg-amber-50/50 text-slate-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'merge'}
                    onChange={() => setImportMode('merge')}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-bold">دمج وتحديث الأصناف الحالية (موصى به)</div>
                    <div className="text-slate-500 mt-0.5">
                      يُحدّث الأصناف المتطابقة بالكود أو الاسم ويضيف الأصناف الجديدة دون حذف البيانات الحالية.
                    </div>
                  </div>
                </label>

                <label
                  className={`border rounded-xl p-3 cursor-pointer flex items-start gap-2.5 text-xs ${
                    importMode === 'replace'
                      ? 'border-red-500 bg-red-50/60 text-slate-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-bold text-red-900">
                      استبدال الكتالوج بالكامل بشيت الإكسل
                    </div>
                    <div className="text-red-700/90 mt-0.5">
                      يجعل أصناف شيت الإكسل فقط هي قاعدة بيانات الأصناف في الموقع (مع الحفاظ على ربط الأصناف المتطابقة).
                    </div>
                  </div>
                </label>
              </div>

              {importError && (
                <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {parsedRows.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-between">
                    <span>
                      معاينة الأصناف قبل الاعتماد ({parsedRows.length} صنف)
                    </span>
                    {parsedRows.length > 100 && (
                      <span className="text-slate-500 font-normal">
                        يتم عرض أول 100 صنف في المعاينة وسيتم حفظ الكل
                      </span>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-right border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">الحالة</th>
                          <th className="py-2 px-3">الكود</th>
                          <th className="py-2 px-3">اسم الصنف</th>
                          <th className="py-2 px-3">التصنيف</th>
                          <th className="py-2 px-3">الوحدة</th>
                          <th className="py-2 px-3 text-left">المعيارية</th>
                          <th className="py-2 px-3 text-left">الفعلية</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedRows.slice(0, 100).map((row, idx) => {
                          const isMatch =
                            existingSkuSet.has(row.sku.trim().toLowerCase()) ||
                            existingNameSet.has(row.name.trim().toLowerCase());
                          return (
                            <tr
                              key={`${row.sku}-${idx}`}
                              className="hover:bg-slate-50"
                            >
                              <td className="py-2 px-3">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded font-semibold ${
                                    isMatch
                                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
                                      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200'
                                  }`}
                                >
                                  {isMatch ? 'تحديث حالي' : 'صنف جديد'}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-mono-num text-slate-600">
                                {row.sku}
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-900">
                                {row.name}
                              </td>
                              <td className="py-2 px-3 text-slate-600">
                                {row.category}
                              </td>
                              <td className="py-2 px-3 text-slate-700">
                                {row.unit}
                              </td>
                              <td className="py-2 px-3 text-left font-mono-num" dir="ltr">
                                {formatCurrency(row.standardCost, currency)}
                              </td>
                              <td
                                className="py-2 px-3 text-left font-mono-num font-semibold"
                                dir="ltr"
                              >
                                {formatCurrency(row.actualAvgCost, currency)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={importing || parsedRows.length === 0}
                onClick={handleConfirmImport}
                className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {importing
                  ? 'جاري الاعتماد في قاعدة البيانات...'
                  : `اعتماد وحفظ ${parsedRows.length} صنف`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo / Invoice Multi-Item Import Modal */}
      {showMediaModal && canManageCatalog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <Receipt className="w-5 h-5 text-sky-600" />
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    إضافة أصناف من صورة أو فاتورة مورد
                  </h3>
                  <p className="text-xs text-slate-500">
                    صلاحية الأونر ومدير الحسابات فقط · ارفع صورة القائمة أو الفاتورة واستخرج الأصناف تلقائياً أو أدخلها مباشرة بجانب الصورة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMediaModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Right Column: Image Upload + Preview */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        ١. صورة الفاتورة أو كشف الأصناف
                      </span>
                      <input
                        ref={mediaInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleMediaImagePick}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => mediaInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>
                          {mediaImageData ? 'تغيير الصورة' : 'رفع أو تصوير الفاتورة'}
                        </span>
                      </button>
                    </div>

                    {mediaImageData ? (
                      <div className="space-y-2.5">
                        <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-950/5 max-h-64 flex items-center justify-center">
                          <img
                            src={mediaImageData}
                            alt={mediaImageName || 'صورة الفاتورة'}
                            className="max-h-64 w-auto object-contain"
                          />
                        </div>
                        {onExtractItemsFromImage && (
                          <button
                            type="button"
                            disabled={mediaExtractLoading}
                            onClick={handleExtractFromMediaImage}
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-slate-950 dark:text-slate-950 bg-amber-400 hover:bg-amber-500 disabled:opacity-60 rounded-lg cursor-pointer"
                          >
                            <Sparkles className="w-4 h-4" />
                            <span>
                              {mediaExtractLoading
                                ? 'جاري قراءة الأصناف من الصورة...'
                                : 'قراءة الأصناف تلقائياً من الصورة'}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="py-10 text-center text-xs text-slate-500 space-y-1">
                        <ImageIcon className="w-8 h-8 text-slate-400 mx-auto" />
                        <div>ارفع صورة فاتورة ورقية أو كشف أصناف (JPG / PNG / WebP)</div>
                      </div>
                    )}
                  </div>

                  {/* Optional Invoice / Image Linkage */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={attachImageToItems}
                        onChange={(e) => setAttachImageToItems(e.target.checked)}
                        disabled={!mediaImageData}
                      />
                      <span>حفظ الصورة المرفقة كصورة مرجعية على كل صنف</span>
                    </label>

                    {onCreatePurchase && warehouses.length > 0 && (
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                        <input
                          type="checkbox"
                          checked={alsoCreatePurchase}
                          onChange={(e) => setAlsoCreatePurchase(e.target.checked)}
                        />
                        <span>تسجيل فاتورة مشتريات بالصورة في سجل المشتريات</span>
                      </label>
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          اسم المورد (اختياري)
                        </label>
                        <input
                          value={mediaSupplierName}
                          onChange={(e) => setMediaSupplierName(e.target.value)}
                          placeholder="اسم المورد..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          رقم الفاتورة (اختياري)
                        </label>
                        <input
                          value={mediaInvoiceNo}
                          onChange={(e) => setMediaInvoiceNo(e.target.value)}
                          placeholder="INV-..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono-num"
                        />
                      </div>
                    </div>

                    {alsoCreatePurchase && warehouses.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          المخزن / الفرع المستلم للفاتورة
                        </label>
                        <select
                          value={mediaWarehouseId}
                          onChange={(e) => setMediaWarehouseId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          {warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* Left Column: Editable Multi-Row Items Table */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      ٢. جدول الأصناف المستخرجة / المضافة ({mediaRows.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setMediaRows((prev) => [
                          ...prev,
                          createEmptyManualRow(prev.length + 1),
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة صف صنف</span>
                    </button>
                  </div>

                  {mediaInfo && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg p-2.5 text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                      <span>{mediaInfo}</span>
                    </div>
                  )}

                  {mediaError && (
                    <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-2.5 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{mediaError}</span>
                    </div>
                  )}

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="max-h-96 overflow-y-auto overflow-x-auto">
                      <table className="w-full text-right border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-2">اسم الصنف *</th>
                            <th className="py-2 px-2">الكود</th>
                            <th className="py-2 px-2">التصنيف</th>
                            <th className="py-2 px-2">الوحدة</th>
                            <th className="py-2 px-2">السعر</th>
                            {alsoCreatePurchase && <th className="py-2 px-2">الكمية</th>}
                            <th className="py-2 px-2 text-center">حذف</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {mediaRows.map((row, idx) => (
                            <tr key={idx}>
                              <td className="p-1.5 min-w-[160px]">
                                <input
                                  value={row.name}
                                  onChange={(e) =>
                                    updateMediaRow(idx, { name: e.target.value })
                                  }
                                  placeholder="اسم الصنف..."
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                />
                              </td>
                              <td className="p-1.5 min-w-[95px]">
                                <input
                                  value={row.sku}
                                  onChange={(e) =>
                                    updateMediaRow(idx, { sku: e.target.value })
                                  }
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono-num"
                                />
                              </td>
                              <td className="p-1.5 min-w-[130px]">
                                <select
                                  value={row.category}
                                  onChange={(e) =>
                                    updateMediaRow(idx, {
                                      category: e.target.value as ItemCategory,
                                    })
                                  }
                                  className="w-full px-1.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                >
                                  {CATEGORIES.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-1.5 min-w-[75px]">
                                <input
                                  value={row.unit}
                                  onChange={(e) =>
                                    updateMediaRow(idx, { unit: e.target.value })
                                  }
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                />
                              </td>
                              <td className="p-1.5 min-w-[85px]">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  dir="ltr"
                                  value={row.actualAvgCost}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value) || 0);
                                    updateMediaRow(idx, {
                                      actualAvgCost: val,
                                      standardCost: val,
                                    });
                                  }}
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono-num"
                                />
                              </td>
                              {alsoCreatePurchase && (
                                <td className="p-1.5 min-w-[75px]">
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    dir="ltr"
                                    value={row.quantity}
                                    onChange={(e) =>
                                      updateMediaRow(idx, {
                                        quantity: Math.max(
                                          0,
                                          Number(e.target.value) || 0
                                        ),
                                      })
                                    }
                                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono-num"
                                  />
                                </td>
                              )}
                              <td className="p-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeMediaRow(idx)}
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                  title="حذف الصف"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowMediaModal(false)}
                className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={mediaSaving}
                onClick={handleSaveMediaItems}
                className="px-5 py-2 text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {mediaSaving
                  ? 'جاري الحفظ في الكتالوج...'
                  : 'اعتماد وحفظ الأصناف في الكتالوج'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Item Image Lightbox */}
      {previewItem && previewItem.imageData && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div>
                <h4 className="font-bold text-slate-900">{previewItem.name}</h4>
                <div className="text-xs text-slate-500 font-mono-num">
                  {previewItem.sku}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-[70vh] flex items-center justify-center overflow-hidden rounded-lg bg-slate-100">
              <img
                src={previewItem.imageData}
                alt={previewItem.name}
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
