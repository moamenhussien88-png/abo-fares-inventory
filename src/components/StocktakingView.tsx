import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BranchStocktakeFrequency,
  BranchStocktakeRecord,
  ComputedInventoryRow,
  InventoryCountRecord,
  InventoryItem,
  VarianceReason,
  Warehouse,
} from '../types';
import {
  downloadCsv,
  formatCurrency,
  formatNumber,
  VARIANCE_REASON_LABELS,
} from '../utils/costing';
import { exportBranchStocktakeExcel } from '../utils/excelExport';

interface StocktakingViewProps {
  periodKey: string;
  rows: ComputedInventoryRow[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  branchStocktakes: BranchStocktakeRecord[];
  currency: string;
  selectedWarehouseId: string;
  initialViewMode?: 'monthly_table' | 'branch_submissions';
  onSelectWarehouse: (id: string) => void;
  onUpdateCount: (
    id: string,
    patch: Partial<Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onCreateCount: (
    record: Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onDeleteCount: (id: string) => Promise<void>;
  onReviewBranchStocktake: (
    id: string,
    payload: { status?: 'submitted' | 'reviewed'; applyToMonthly?: boolean }
  ) => Promise<void>;
  onDeleteBranchStocktake: (id: string) => Promise<void>;
}

type StatusFilter = 'all' | 'shortage' | 'high_variance' | 'matched' | 'audited';

export const StocktakingView: React.FC<StocktakingViewProps> = ({
  periodKey,
  rows,
  warehouses,
  items,
  branchStocktakes,
  currency,
  selectedWarehouseId,
  initialViewMode = 'monthly_table',
  onSelectWarehouse,
  onUpdateCount,
  onCreateCount,
  onDeleteCount,
  onReviewBranchStocktake,
  onDeleteBranchStocktake,
}) => {
  const [viewMode, setViewMode] = useState<'monthly_table' | 'branch_submissions'>(
    initialViewMode
  );
  useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);
  const [branchFreqFilter, setBranchFreqFilter] = useState<
    'all' | BranchStocktakeFrequency
  >('all');
  const [expandedSubmissionId, setExpandedSubmissionId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const warehouseNames = useMemo(() => {
    const rec: Record<string, string> = {};
    warehouses.forEach((w) => {
      rec[w.id] = w.name;
    });
    return rec;
  }, [warehouses]);
  const itemsMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const pendingSubmissionsCount = useMemo(
    () => branchStocktakes.filter((s) => s.status === 'submitted').length,
    [branchStocktakes]
  );

  const filteredBranchStocktakes = useMemo(() => {
    return branchStocktakes.filter((s) => {
      if (selectedWarehouseId !== 'all' && s.warehouseId !== selectedWarehouseId) {
        return false;
      }
      if (branchFreqFilter !== 'all' && s.frequency !== branchFreqFilter) {
        return false;
      }
      return true;
    });
  }, [branchStocktakes, selectedWarehouseId, branchFreqFilter]);

  const [newWhId, setNewWhId] = useState<string>(warehouses[0]?.id || '');
  const [newItemId, setNewItemId] = useState<string>(items[0]?.id || '');
  const [newOpening, setNewOpening] = useState<string>('0');
  const [newPurchases, setNewPurchases] = useState<string>('0');
  const [newTransfersOut, setNewTransfersOut] = useState<string>('0');
  const [newTheoretical, setNewTheoretical] = useState<string>('0');
  const [newActualEnding, setNewActualEnding] = useState<string>('0');
  const [newUnitCost, setNewUnitCost] = useState<string>('');
  const [newReason, setNewReason] = useState<VarianceReason>('none');
  const [newNotes, setNewNotes] = useState<string>('');
  const [adding, setAdding] = useState(false);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (selectedWarehouseId !== 'all' && r.record.warehouseId !== selectedWarehouseId) {
        return false;
      }
      if (statusFilter === 'shortage' && r.shortageQty <= 0.001) return false;
      if (statusFilter === 'high_variance' && Math.abs(r.variancePct) <= 3) return false;
      if (statusFilter === 'matched' && Math.abs(r.shortageQty) > 0.001) return false;
      if (statusFilter === 'audited' && r.record.status !== 'audited') return false;

      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const itemName = (r.item?.name || '').toLowerCase();
        const itemSku = (r.item?.sku || '').toLowerCase();
        const whName = (r.warehouse?.name || '').toLowerCase();
        if (!itemName.includes(q) && !itemSku.includes(q) && !whName.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [rows, selectedWarehouseId, statusFilter, searchTerm]);

  const summary = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.openingVal += r.openingValue;
        acc.purchasesVal += r.purchasesInValue;
        acc.transfersOutVal += r.transfersOutValue;
        acc.actualEndVal += r.actualEndingValue;
        acc.shortageVal += r.shortageValue;
        acc.actualCost += r.actualUsageCost;
        acc.stdCost += r.theoreticalUsageCost;
        acc.varianceVal += r.totalCostVariance;
        return acc;
      },
      {
        openingVal: 0,
        purchasesVal: 0,
        transfersOutVal: 0,
        actualEndVal: 0,
        shortageVal: 0,
        actualCost: 0,
        stdCost: 0,
        varianceVal: 0,
      }
    );
  }, [filteredRows]);

  const handleFieldUpdate = async (
    row: ComputedInventoryRow,
    patch: Partial<Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => {
    if (row.record.status === 'audited') return;
    setSavingId(row.record.id);
    try {
      await onUpdateCount(row.record.id, patch);
    } finally {
      setSavingId(null);
    }
  };

  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWhId || !newItemId) return;
    setAdding(true);
    const selectedItem = items.find((i) => i.id === newItemId);
    const unitCostVal =
      newUnitCost.trim() !== ''
        ? Math.max(0, Number(newUnitCost) || 0)
        : selectedItem?.actualAvgCost || 0;
    try {
      await onCreateCount({
        periodKey,
        warehouseId: newWhId,
        itemId: newItemId,
        unitCost: unitCostVal,
        openingQty: Math.max(0, Number(newOpening) || 0),
        purchasesInQty: Math.max(0, Number(newPurchases) || 0),
        transfersOutQty: Math.max(0, Number(newTransfersOut) || 0),
        theoreticalUsageQty: Math.max(0, Number(newTheoretical) || 0),
        actualEndingQty: Math.max(0, Number(newActualEnding) || 0),
        varianceReason: newReason,
        notes: newNotes.slice(0, 300),
        status: 'open',
      });
      setShowAddModal(false);
      setNewOpening('0');
      setNewPurchases('0');
      setNewTransfersOut('0');
      setNewTheoretical('0');
      setNewActualEnding('0');
      setNewUnitCost('');
      setNewNotes('');
    } finally {
      setAdding(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'المعرف',
      'المخزن',
      'كود الصنف',
      'اسم الصنف',
      'الوحدة',
      'متوسط التكلفة',
      'أول المدة',
      'الوارد',
      'التحويلات الصادرة',
      'الاستهلاك المعياري',
      'الرصيد الدفتري',
      'جرد آخر المدة الفعلي',
      'العجز أو الفائض',
      'قيمة العجز',
      'الاستهلاك الفعلي',
      'التكلفة الفعلية',
      'انحراف التكلفة',
      'نسبة الانحراف %',
      'السبب',
      'الحالة',
    ];
    const dataRows = filteredRows.map((r) => [
      r.record.id,
      r.warehouse?.name || r.record.warehouseId,
      r.item?.sku || '',
      r.item?.name || r.record.itemId,
      r.item?.unit || '',
      r.record.unitCost,
      r.record.openingQty,
      r.record.purchasesInQty,
      r.record.transfersOutQty,
      r.record.theoreticalUsageQty,
      Number(r.bookEndingQty.toFixed(2)),
      r.record.actualEndingQty,
      Number(r.shortageQty.toFixed(2)),
      Number(r.shortageValue.toFixed(2)),
      Number(r.actualUsageQty.toFixed(2)),
      Number(r.actualUsageCost.toFixed(2)),
      Number(r.totalCostVariance.toFixed(2)),
      Number(r.variancePct.toFixed(2)),
      VARIANCE_REASON_LABELS[r.record.varianceReason],
      r.record.status === 'audited' ? 'معتمد' : 'مفتوح',
    ]);
    downloadCsv(`abufares_stocktaking_${periodKey}.csv`, headers, dataRows);
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFeedback(null);
    try {
      const text = await file.text();
      const lines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        setImportFeedback('الملف لا يحتوي على صفوف بيانات صالحة.');
        return;
      }

      let updatedCount = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        const recordId = cols[0];
        const target = rows.find((r) => r.record.id === recordId);
        if (!target || target.record.status === 'audited') continue;

        const openingQty = Math.max(0, Number(cols[6]) || target.record.openingQty);
        const purchasesInQty = Math.max(0, Number(cols[7]) || target.record.purchasesInQty);
        const transfersOutQty = Math.max(0, Number(cols[8]) || target.record.transfersOutQty);
        const theoreticalUsageQty = Math.max(
          0,
          Number(cols[9]) || target.record.theoreticalUsageQty
        );
        const actualEndingQty = Math.max(0, Number(cols[11]) || target.record.actualEndingQty);

        await onUpdateCount(recordId, {
          openingQty,
          purchasesInQty,
          transfersOutQty,
          theoreticalUsageQty,
          actualEndingQty,
        });
        updatedCount++;
      }
      setImportFeedback(`تم تحديث ${updatedCount} بند جرد من ملف المصنع بنجاح.`);
    } catch {
      setImportFeedback('تعذر قراءة الملف؛ يرجى استخدام ملف CSV المصدر من النظام.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-view Switcher: Monthly Costing Stocktaking vs Branch Manager Submissions */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('monthly_table')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'monthly_table'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            جدول الجرد والتكاليف الشهري ({filteredRows.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('branch_submissions')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'branch_submissions'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>
              كشوف جرد مديري الفروع ({branchStocktakes.length}
              {pendingSubmissionsCount > 0 ? ` · ${pendingSubmissionsCount} بانتظار المراجعة` : ''})
            </span>
          </button>
        </div>

        <select
          value={selectedWarehouseId}
          onChange={(e) => onSelectWarehouse(e.target.value)}
          aria-label="تصفية حسب الفرع أو المخزن"
          className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
        >
          <option value="all">جميع مخازن المصنع والمطاعم ({warehouses.length})</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </div>

      {viewMode === 'branch_submissions' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'daily', label: 'جرد يومي' },
                  { id: 'weekly', label: 'جرد أسبوعي' },
                  { id: 'monthly', label: 'جرد شهري' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBranchFreqFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    branchFreqFilter === f.id
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {filteredBranchStocktakes.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    exportBranchStocktakeExcel({
                      stocktakes: filteredBranchStocktakes,
                      items,
                      warehouseNames,
                      headerTitle:
                        'كشوف الجرد اليومي والأسبوعي والشهري المرفوعة من مديري الفروع',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>تحميل الكشوف Excel (.xlsx)</span>
                </button>
              )}
              <span className="text-xs text-slate-500">
                كشوف الجرد اليومي والأسبوعي والشهري المرسلة من مديري الفروع
              </span>
            </div>
          </div>

          {filteredBranchStocktakes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                لا توجد كشوف جرد مرسلة من مديري الفروع لهذا الفلتر بعد
              </div>
              <p className="text-xs text-slate-500">
                عند قيام مدير أي فرع بإرسال الجرد اليومي أو الأسبوعي أو الشهري من حسابه
                سيظهر هنا فوراً للمراجعة وتطبيق الكميات.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredBranchStocktakes.map((sheet) => {
                const whName = whMap.get(sheet.warehouseId)?.name || sheet.warehouseId;
                const isOpen = expandedSubmissionId === sheet.id;
                const freqText =
                  sheet.frequency === 'daily'
                    ? 'جرد يومي'
                    : sheet.frequency === 'weekly'
                    ? 'جرد أسبوعي'
                    : 'جرد شهري';

                return (
                  <div
                    key={sheet.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                            {freqText}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            {whName}
                          </span>
                          <span className="text-xs text-slate-500">·</span>
                          <span className="text-xs font-semibold text-slate-800">
                            {sheet.title}
                          </span>
                          {sheet.status === 'reviewed' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                              <Lock className="w-3 h-3" />
                              تمت المراجعة
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-700">
                              بانتظار المراجعة
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-mono-num" dir="ltr">
                            <Calendar className="w-3 h-3" />
                            {sheet.countDate}
                          </span>
                          <span>·</span>
                          <span>مدير الفرع: {sheet.submittedByName}</span>
                          <span>·</span>
                          <span>عدد الأصناف: {sheet.entries.length}</span>
                          {sheet.syncedToMonthly && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-700 font-medium">
                                تم تحديث الجرد الشهري
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            exportBranchStocktakeExcel({
                              stocktakes: [sheet],
                              items,
                              warehouseNames,
                              headerTitle: `${sheet.title} — ${whName}`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>Excel (.xlsx)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubmissionId(isOpen ? null : sheet.id)
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          {isOpen ? 'إخفاء الأصناف' : 'مراجعة الأصناف'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onReviewBranchStocktake(sheet.id, {
                              applyToMonthly: true,
                              status: 'reviewed',
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>تطبيق على الشهري واعتماد</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onReviewBranchStocktake(sheet.id, {
                              status:
                                sheet.status === 'reviewed' ? 'submitted' : 'reviewed',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                        >
                          {sheet.status === 'reviewed' ? 'إعادة للفتح' : 'تحديد كمراجع'}
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteBranchStocktake(sheet.id)}
                          title="حذف كشف الجرد"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="border-t border-slate-200 overflow-x-auto">
                        <table className="w-full text-right border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <th className="py-2.5 px-4">الصنف</th>
                              <th className="py-2.5 px-3 text-left">الكمية المجردة</th>
                              <th className="py-2.5 px-3 text-left">الوارد</th>
                              <th className="py-2.5 px-3 text-left">المنصرف / الهالك</th>
                              <th className="py-2.5 px-3">السبب</th>
                              <th className="py-2.5 px-4">ملاحظات الفرع</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sheet.entries.map((entry) => {
                              const it = itemsMap.get(entry.itemId);
                              return (
                                <tr key={entry.itemId}>
                                  <td className="py-2 px-4 font-semibold text-slate-900">
                                    {it?.name || entry.itemId}{' '}
                                    <span className="text-slate-400 font-normal">
                                      ({it?.unit || 'وحدة'})
                                    </span>
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums font-bold text-amber-800"
                                    dir="ltr"
                                  >
                                    {formatNumber(entry.countedQty)}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums"
                                    dir="ltr"
                                  >
                                    {formatNumber(entry.purchasesInQty)}
                                  </td>
                                  <td
                                    className="py-2 px-3 text-left font-mono-num tabular-nums"
                                    dir="ltr"
                                  >
                                    {formatNumber(entry.wasteOrOutQty)}
                                  </td>
                                  <td className="py-2 px-3 text-slate-600">
                                    {VARIANCE_REASON_LABELS[entry.varianceReason]}
                                  </td>
                                  <td className="py-2 px-4 text-slate-500">
                                    {entry.notes || '—'}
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
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedWarehouseId}
              onChange={(e) => onSelectWarehouse(e.target.value)}
              aria-label="تصفية حسب المخزن"
              className="px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="all">جميع مخازن المصنع والمطاعم ({warehouses.length})</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="بحث باسم الصنف أو الكود..."
                className="pr-9 pl-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 w-60 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={handleCsvImport}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>استيراد جرد CSV</span>
            </button>
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير CSV</span>
            </button>
            <button
              onClick={() => {
                setNewWhId(
                  selectedWarehouseId !== 'all'
                    ? selectedWarehouseId
                    : warehouses[0]?.id || ''
                );
                setNewItemId(items[0]?.id || '');
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة بند جرد</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'shortage', label: 'يوجد عجز' },
                { id: 'high_variance', label: 'انحراف > 3%' },
                { id: 'matched', label: 'مطابق تماماً' },
                { id: 'audited', label: 'معتمد ومغلق' },
              ] as { id: StatusFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500">
            إجمالي البنود المعروضة:{' '}
            <strong className="text-slate-900 font-mono-num">{filteredRows.length}</strong> ·
            تعديل أي رقم يحفظ تلقائياً في قاعدة بيانات المصنع
          </div>
        </div>

        {importFeedback && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center justify-between">
            <span>{importFeedback}</span>
            <button
              onClick={() => setImportFeedback(null)}
              className="text-amber-700 hover:text-amber-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse min-w-[1160px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-3">الصنف والمخزن</th>
                <th className="py-3 px-2 text-left">أول المدة</th>
                <th className="py-3 px-2 text-left">الوارد</th>
                <th className="py-3 px-2 text-left">صادر / تحويل</th>
                <th className="py-3 px-2 text-left">الاستهلاك المعياري</th>
                <th className="py-3 px-2 text-left">الرصيد الدفتري</th>
                <th className="py-3 px-2 text-left">جرد آخر المدة الفعلي</th>
                <th className="py-3 px-2 text-left">العجز / الفائض</th>
                <th className="py-3 px-2 text-left">التكلفة الفعلية</th>
                <th className="py-3 px-2 text-left">الانحراف</th>
                <th className="py-3 px-2">السبب</th>
                <th className="py-3 px-3 text-center">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-slate-500 text-sm">
                    لا توجد بنود جرد مطابقة لمعايير البحث الحالية.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const locked = row.record.status === 'audited';
                  const isSaving = savingId === row.record.id;
                  return (
                    <tr
                      key={row.record.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        locked ? 'bg-slate-50/40' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 max-w-[230px]">
                        <div className="font-semibold text-slate-900 truncate">
                          {row.item?.name || row.record.itemId}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {row.warehouse?.name || row.record.warehouseId} ·{' '}
                          {row.item?.unit || 'وحدة'} ·{' '}
                          <span className="font-mono-num">
                            {formatCurrency(row.record.unitCost, currency)}
                          </span>
                        </div>
                      </td>

                      {(
                        [
                          ['openingQty', row.record.openingQty],
                          ['purchasesInQty', row.record.purchasesInQty],
                          ['transfersOutQty', row.record.transfersOutQty],
                          ['theoreticalUsageQty', row.record.theoreticalUsageQty],
                        ] as const
                      ).map(([field, val]) => (
                        <td key={field} className="py-2 px-1.5 text-left">
                          <EditableCell
                            value={val}
                            disabled={locked || isSaving}
                            onCommit={(next) => handleFieldUpdate(row, { [field]: next })}
                          />
                        </td>
                      ))}

                      <td
                        className="py-2.5 px-2 text-left font-mono-num tabular-nums font-medium text-slate-700"
                        dir="ltr"
                      >
                        {formatNumber(row.bookEndingQty)}
                      </td>

                      <td className="py-2 px-1.5 text-left">
                        <EditableCell
                          value={row.record.actualEndingQty}
                          disabled={locked || isSaving}
                          highlight
                          onCommit={(next) =>
                            handleFieldUpdate(row, { actualEndingQty: next })
                          }
                        />
                      </td>

                      <td className="py-2.5 px-2 text-left" dir="ltr">
                        <div
                          className={`font-mono-num tabular-nums font-semibold ${
                            row.shortageQty > 0.001
                              ? 'text-red-600'
                              : row.shortageQty < -0.001
                              ? 'text-emerald-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {row.shortageQty > 0.001
                            ? `-${formatNumber(row.shortageQty)}`
                            : row.shortageQty < -0.001
                            ? `+${formatNumber(Math.abs(row.shortageQty))}`
                            : '0.00'}
                        </div>
                        <div className="text-[11px] font-mono-num tabular-nums text-slate-500">
                          {formatCurrency(Math.abs(row.shortageValue), currency)}
                        </div>
                      </td>

                      <td
                        className="py-2.5 px-2 text-left font-mono-num tabular-nums font-semibold text-slate-900"
                        dir="ltr"
                      >
                        {formatCurrency(row.actualUsageCost, currency)}
                      </td>

                      <td className="py-2.5 px-2 text-left" dir="ltr">
                        <div
                          className={`font-mono-num tabular-nums font-semibold ${
                            row.totalCostVariance > 0.5
                              ? 'text-amber-700'
                              : row.totalCostVariance < -0.5
                              ? 'text-emerald-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {row.totalCostVariance > 0 ? '+' : ''}
                          {formatCurrency(row.totalCostVariance, currency)}
                        </div>
                        <div className="text-[11px] font-mono-num tabular-nums text-slate-500">
                          {row.variancePct > 0 ? '+' : ''}
                          {formatNumber(row.variancePct, 1)}%
                        </div>
                      </td>

                      <td className="py-2 px-2">
                        <select
                          value={row.record.varianceReason}
                          disabled={locked || isSaving}
                          onChange={(e) =>
                            handleFieldUpdate(row, {
                              varianceReason: e.target.value as VarianceReason,
                            })
                          }
                          aria-label="سبب الانحراف"
                          className="w-32 px-2 py-1.5 text-[11px] bg-white border border-slate-200 rounded-md text-slate-700 disabled:bg-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        >
                          {(Object.keys(VARIANCE_REASON_LABELS) as VarianceReason[]).map(
                            (k) => (
                              <option key={k} value={k}>
                                {VARIANCE_REASON_LABELS[k]}
                              </option>
                            )
                          )}
                        </select>
                      </td>

                      <td className="py-2 px-3 text-center">
                        {locked ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <Lock className="w-3.5 h-3.5" />
                            <span>معتمد</span>
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => handleFieldUpdate(row, { status: 'audited' })}
                              title="اعتماد وإغلاق البند"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>اعتماد</span>
                            </button>
                            <button
                              onClick={() => onDeleteCount(row.record.id)}
                              title="حذف البند"
                              className="p-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="bg-slate-900 text-white text-xs font-semibold">
                  <td className="py-3 px-3">الإجمالي المالي للبنود المعروضة</td>
                  <td className="py-3 px-2 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(summary.openingVal, currency)}
                  </td>
                  <td className="py-3 px-2 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(summary.purchasesVal, currency)}
                  </td>
                  <td className="py-3 px-2 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(summary.transfersOutVal, currency)}
                  </td>
                  <td className="py-3 px-2 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(summary.stdCost, currency)}
                  </td>
                  <td className="py-3 px-2 text-left text-slate-300">—</td>
                  <td className="py-3 px-2 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(summary.actualEndVal, currency)}
                  </td>
                  <td
                    className={`py-3 px-2 text-left font-mono-num tabular-nums ${
                      summary.shortageVal > 0 ? 'text-red-300' : 'text-emerald-300'
                    }`}
                    dir="ltr"
                  >
                    {formatCurrency(summary.shortageVal, currency)}
                  </td>
                  <td className="py-3 px-2 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(summary.actualCost, currency)}
                  </td>
                  <td
                    className={`py-3 px-2 text-left font-mono-num tabular-nums ${
                      summary.varianceVal > 0 ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                    dir="ltr"
                  >
                    {summary.varianceVal > 0 ? '+' : ''}
                    {formatCurrency(summary.varianceVal, currency)}
                  </td>
                  <td colSpan={2} className="py-3 px-3 text-left text-slate-300 text-[11px]">
                    {filteredRows.some((r) => r.statusFlag === 'critical') ? (
                      <span className="inline-flex items-center gap-1 text-red-300">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        توجد بنود بعجز حرج
                      </span>
                    ) : (
                      'ضمن الرقابة'
                    )}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                إضافة بند جرد لفترة {periodKey}
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddRecord} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    المخزن
                  </label>
                  <select
                    required
                    value={newWhId}
                    onChange={(e) => setNewWhId(e.target.value)}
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
                    الصنف
                  </label>
                  <select
                    required
                    value={newItemId}
                    onChange={(e) => {
                      setNewItemId(e.target.value);
                      const found = items.find((i) => i.id === e.target.value);
                      if (found) setNewUnitCost(String(found.actualAvgCost));
                    }}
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
                    أول المدة
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newOpening}
                    onChange={(e) => setNewOpening(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الوارد / المشتريات
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newPurchases}
                    onChange={(e) => setNewPurchases(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    التحويلات الصادرة
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newTransfersOut}
                    onChange={(e) => setNewTransfersOut(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الاستهلاك المعياري
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newTheoretical}
                    onChange={(e) => setNewTheoretical(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    جرد آخر المدة الفعلي
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newActualEnding}
                    onChange={(e) => setNewActualEnding(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-amber-400 bg-amber-50/40 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    متوسط تكلفة الوحدة ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="تلقائي من الكتالوج"
                    value={newUnitCost}
                    onChange={(e) => setNewUnitCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  سبب الانحراف والملاحظات
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={newReason}
                    onChange={(e) => setNewReason(e.target.value as VarianceReason)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {(Object.keys(VARIANCE_REASON_LABELS) as VarianceReason[]).map((k) => (
                      <option key={k} value={k}>
                        {VARIANCE_REASON_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    maxLength={300}
                    placeholder="ملاحظات الجرد..."
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {adding ? 'جاري الحفظ...' : 'حفظ البند بالمخزن'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

const EditableCell: React.FC<{
  value: number;
  disabled?: boolean;
  highlight?: boolean;
  onCommit: (val: number) => void;
}> = ({ value, disabled, highlight, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  React.useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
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
        if (e.key === 'Enter') {
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`w-20 px-2 py-1 text-left font-mono-num tabular-nums text-xs rounded-md border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100 disabled:text-slate-500 ${
        highlight
          ? 'border-amber-300 bg-amber-50/60 font-semibold text-slate-900'
          : 'border-slate-200 bg-white text-slate-800'
      }`}
    />
  );
};
