import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Lock,
  LogOut,
  Plus,
  Receipt,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { AuthUser, Warehouse } from '../types';
import { StaffSanitizedItem } from '../hooks/useFactoryServerStore';
import { formatCurrency, formatNumber, PERIOD_OPTIONS } from '../utils/costing';
import { compressInvoiceImage } from '../utils/imageUpload';
import { ThemeToggleButton } from './ThemeToggleButton';

interface AccountingClerkPortalProps {
  user: AuthUser;
  periodKey: string;
  onChangePeriod: (p: string) => void;
  warehouses: Warehouse[];
  items: StaffSanitizedItem[];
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
  }) => Promise<{ receipt?: UploadedReceipt }>;
  onLogout: () => void;
}

interface UploadedReceipt {
  id: string;
  invoiceNo: string;
  purchaseDate: string;
  warehouseId: string;
  itemId: string;
  supplierName: string;
  quantity: number;
  purchaseUnitPrice: number;
  extraExpenses: number;
  totalPurchaseCost: number;
  hadPhoto?: boolean;
}

export const AccountingClerkPortal: React.FC<AccountingClerkPortalProps> = ({
  user,
  periodKey,
  onChangePeriod,
  warehouses,
  items,
  onCreatePurchase,
  onLogout,
}) => {
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [itemId, setItemId] = useState(items[0]?.id || '');
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [quantity, setQuantity] = useState('');
  const [purchaseUnitPrice, setPurchaseUnitPrice] = useState('');
  const [extraExpenses, setExtraExpenses] = useState('0');
  const [notes, setNotes] = useState('');
  const [invoiceImageData, setInvoiceImageData] = useState<string | undefined>(
    undefined
  );
  const [invoiceImageName, setInvoiceImageName] = useState<string | undefined>(
    undefined
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [sessionReceipts, setSessionReceipts] = useState<UploadedReceipt[]>([]);

  const effectiveWarehouseId = warehouseId || warehouses[0]?.id || '';
  const effectiveItemId = itemId || items[0]?.id || '';

  const whMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w.name])),
    [warehouses]
  );
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const selectedItem = itemMap.get(effectiveItemId);

  const previewTotals = useMemo(() => {
    const qty = Math.max(0, Number(quantity) || 0);
    const unitP = Math.max(0, Number(purchaseUnitPrice) || 0);
    const extra = Math.max(0, Number(extraExpenses) || 0);
    const total = qty * unitP + extra;
    const effectiveUnit = qty > 0 ? total / qty : 0;
    return { total, effectiveUnit };
  }, [quantity, purchaseUnitPrice, extraExpenses]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressInvoiceImage(file);
      setInvoiceImageData(compressed.dataUrl);
      setInvoiceImageName(compressed.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل صورة الفاتورة');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('يرجى إدخال كمية مشتراة موجبة');
      return;
    }
    const unitP = Number(purchaseUnitPrice);
    if (!Number.isFinite(unitP) || unitP < 0) {
      setError('يرجى إدخال سعر شراء صحيح');
      return;
    }
    const extra = Number(extraExpenses) || 0;
    const hadPhoto = Boolean(invoiceImageData);

    setSaving(true);
    try {
      const res = await onCreatePurchase({
        invoiceNo: invoiceNo.trim() || undefined,
        periodKey,
        purchaseDate,
        warehouseId: effectiveWarehouseId,
        itemId: effectiveItemId,
        supplierName: supplierName.trim(),
        quantity: qty,
        purchaseUnitPrice: unitP,
        extraExpenses: Math.max(0, extra),
        sellingUnitPrice: 0,
        invoiceImageData,
        invoiceImageName,
        notes: notes.trim(),
        syncToWarehouseCount: false,
      });

      if (res?.receipt) {
        setSessionReceipts((prev) => [
          { ...res.receipt!, hadPhoto },
          ...prev,
        ]);
      }

      setSuccessMsg(
        'تم رفع الفاتورة وإرسال بيانات الشراء بنجاح لمدير الحسابات والأونر للمراجعة والاعتماد.'
      );
      setInvoiceNo('');
      setSupplierName('');
      setQuantity('');
      setPurchaseUnitPrice('');
      setExtraExpenses('0');
      setNotes('');
      setInvoiceImageData(undefined);
      setInvoiceImageName(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الفاتورة');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 flex flex-col"
      dir="rtl"
    >
      <header className="bg-slate-950 text-white border-b border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
              alt="شعار أبو فارس السوري"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border border-slate-700 shrink-0 bg-[#e9dcc4]"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                بوابة موظف الحسابات — إدخال المشتريات ورفع الفواتير
              </div>
              <div className="text-[11px] text-amber-300 truncate">
                {user.displayName} (@{user.username})
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={periodKey}
              onChange={(e) => onChangePeriod(e.target.value)}
              aria-label="الفترة المحاسبية"
              className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white border border-slate-700 rounded-lg"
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
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Strict Access Isolation Banner */}
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-950 leading-relaxed space-y-1">
            <div className="font-bold">
              صلاحية إرسال ورفع فواتير المشتريات فقط
            </div>
            <p>
              يمكنك هنا إدخال بيانات الشراء لكل صنف وتصوير أو إرفاق صورة الفاتورة
              وإرسالها فوراً. الاطلاع على سجل الفواتير، متابعتها، طباعتها، تحميل
              صورها أو شيتات الإكسل، أو مقارنة الأسعار والربحية مخصص للأونر
              ومدير الحسابات فقط.
            </p>
          </div>
        </div>

        {/* Purchase & Invoice Upload Form */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <Receipt className="w-5 h-5 text-amber-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                إدخال بيانات شراء صنف ورفع الفاتورة
              </h2>
              <p className="text-xs text-slate-500">
                تصل الفاتورة وصورتها فور الإرسال إلى مدير الحسابات والأونر
                للمراجعة والاعتماد
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  المخزن / الفرع المستلم
                </label>
                <select
                  required
                  value={effectiveWarehouseId}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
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
                  الصنف المشترى
                </label>
                <select
                  required
                  value={effectiveItemId}
                  onChange={(e) => setItemId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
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
                  اسم المورد / الجهة
                </label>
                <input
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="مثال: مزارع الخير / تاجر جملة"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  رقم الفاتورة (اختياري)
                </label>
                <input
                  dir="ltr"
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  placeholder="INV-2026-..."
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg"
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
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الكمية المشتراة ({selectedItem?.unit || 'وحدة'})
                </label>
                <input
                  type="number"
                  required
                  step="0.01"
                  min="0.01"
                  dir="ltr"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  سعر شراء الوحدة (ج.م)
                </label>
                <input
                  type="number"
                  required
                  step="0.01"
                  min="0"
                  dir="ltr"
                  value={purchaseUnitPrice}
                  onChange={(e) => setPurchaseUnitPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  مصاريف شحن / إضافية (ج.م)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  dir="ltr"
                  value={extraExpenses}
                  onChange={(e) => setExtraExpenses(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ملاحظات الفاتورة
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="أي تفاصيل خاصة بالتوريد أو الصنف"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {/* Invoice Photo Upload */}
            <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-800">
                    صورة الفاتورة (تصوير مباشر أو اختيار ملف)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    يتم إرفاق صورة الفاتورة مباشرة وإرسالها إلى الأونر ومدير
                    الحسابات
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer">
                    <Camera className="w-3.5 h-3.5 text-amber-400" />
                    <span>تصوير الفاتورة</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="environment"
                      onChange={handleImagePick}
                      className="hidden"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>اختيار صورة من الجهاز</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImagePick}
                      className="hidden"
                    />
                  </label>

                  {invoiceImageData && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvoiceImageData(undefined);
                        setInvoiceImageName(undefined);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>إزالة الصورة</span>
                    </button>
                  )}
                </div>
              </div>

              {invoiceImageData && (
                <div className="flex items-center gap-3 pt-2 border-t border-slate-200">
                  <img
                    src={invoiceImageData}
                    alt="معاينة الفاتورة قبل الإرسال"
                    className="w-24 h-24 object-cover rounded-lg border border-slate-300 bg-white"
                  />
                  <div className="text-xs text-slate-600 space-y-1">
                    <div className="font-semibold text-emerald-700">
                      تم تجهيز صورة الفاتورة للرفع
                    </div>
                    <div className="text-[11px] font-mono-num" dir="ltr">
                      {invoiceImageName || 'invoice.jpg'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Live Purchase Subtotal Only (No Selling Price or Margin) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <div>
                <span className="text-slate-500">إجمالي تكلفة الشراء: </span>
                <strong className="font-mono-num text-slate-900 text-sm" dir="ltr">
                  {formatCurrency(previewTotals.total)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">تكلفة الوحدة بعد المصاريف: </span>
                <strong className="font-mono-num text-amber-700 text-sm" dir="ltr">
                  {formatCurrency(previewTotals.effectiveUnit)}
                </strong>
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || warehouses.length === 0 || items.length === 0}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-amber-400" />
                <span>
                  {saving ? 'جاري الرفع والإرسال...' : 'رفع الفاتورة وإرسالها للإدارة'}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Session Upload Confirmations Only (No browsing, printing, downloading, or comparing) */}
        {sessionReceipts.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                إيصالات ما تم رفعه في هذه الجلسة فقط ({sessionReceipts.length})
              </h3>
              <span className="text-[11px] text-slate-500">
                محفوظة عند الإدارة للمراجعة — بدون متابعة أو تحميل
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {sessionReceipts.map((r) => {
                const it = itemMap.get(r.itemId);
                return (
                  <div
                    key={r.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900">
                        {it?.name || r.itemId} ·{' '}
                        <span className="font-mono-num" dir="ltr">
                          {formatNumber(r.quantity)} {it?.unit || ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        فاتورة: <span className="font-mono-num">{r.invoiceNo}</span> ·{' '}
                        {whMap.get(r.warehouseId) || r.warehouseId} ·{' '}
                        {r.purchaseDate}
                        {r.supplierName ? ` · ${r.supplierName}` : ''}
                        {r.hadPhoto ? ' · مرفق صورة' : ''}
                      </div>
                    </div>
                    <div className="font-mono-num font-bold text-slate-900" dir="ltr">
                      {formatCurrency(r.totalPurchaseCost)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
