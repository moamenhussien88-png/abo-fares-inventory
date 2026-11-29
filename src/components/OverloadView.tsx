import React, { useMemo, useState } from 'react';
import {
  ArrowUpLeft,
  CheckCircle2,
  Download,
  Gauge,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ActiveTab,
  ComputedInventoryRow,
  InventoryItem,
  OverloadCategory,
  OverloadEntry,
  ProductionBatch,
  Warehouse,
} from '../types';
import {
  downloadCsv,
  formatCurrency,
  formatNumber,
  VARIANCE_REASON_LABELS,
} from '../utils/costing';

interface OverloadViewProps {
  periodKey: string;
  rows: ComputedInventoryRow[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  batches: ProductionBatch[];
  overloadEntries: OverloadEntry[];
  currency: string;
  onNavigate: (tab: ActiveTab, warehouseId?: string) => void;
  onCreateOverload: (payload: {
    periodKey: string;
    title: string;
    category: OverloadCategory;
    warehouseId: string;
    itemId?: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    entryDate: string;
    notes: string;
  }) => Promise<void>;
  onToggleOverload: (id: string) => Promise<void>;
  onDeleteOverload: (id: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<OverloadCategory, string> = {
  material_excess: 'تحميل خامات زائد عن المعيار',
  labor_overtime: 'عمالة إضافية (أوفر تايم)',
  utilities_energy: 'طاقة ومرافق (كهرباء / غاز)',
  maintenance_emergency: 'صيانة وتشغيل طارئ',
  logistics_extra: 'نقل وشحن إضافي',
};

export const OverloadView: React.FC<OverloadViewProps> = ({
  periodKey,
  rows,
  warehouses,
  items,
  batches,
  overloadEntries: entries,
  currency,
  onNavigate,
  onCreateOverload,
  onToggleOverload,
  onDeleteOverload,
}) => {

  const [barFilter, setBarFilter] = useState<'all' | 'auto' | 'manual'>('all');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);

  // Form states
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<OverloadCategory>('material_excess');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [linkedItemId, setLinkedItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('كجم');
  const [unitPrice, setUnitPrice] = useState('0');
  const [entryDate, setEntryDate] = useState(`${periodKey}-25`);
  const [notes, setNotes] = useState('');

  // 1. Automatic Material Overload from Inventory Rows (where actual usage > theoretical OR cost variance > 0)
  const autoMaterialOverloads = useMemo(() => {
    return rows
      .filter((r) => r.usageVarianceQty > 0.001 || r.totalCostVariance > 1)
      .map((r) => {
        const excessQty = Math.max(0, r.usageVarianceQty);
        const overloadCost = Math.max(0, r.totalCostVariance);
        return {
          id: `auto_${r.record.id}`,
          row: r,
          name: r.item?.name || r.record.itemId,
          warehouseName: r.warehouse?.name || r.record.warehouseId,
          warehouseId: r.record.warehouseId,
          unit: r.item?.unit || 'وحدة',
          theoreticalQty: r.record.theoreticalUsageQty,
          actualQty: r.actualUsageQty,
          excessQty,
          unitPrice: r.record.unitCost,
          overloadCost,
          overloadPct: r.variancePct,
          reasonLabel: VARIANCE_REASON_LABELS[r.record.varianceReason],
        };
      })
      .sort((a, b) => b.overloadCost - a.overloadCost);
  }, [rows]);

  // 2. Automatic Batch Overload (where actual batch cost > standard batch cost)
  const autoBatchOverloads = useMemo(() => {
    return batches
      .map((b) => {
        const actualTotal = b.actualMaterialCost + b.actualLaborOverhead;
        const diff = actualTotal - b.standardBatchCost;
        return { batch: b, actualTotal, diff };
      })
      .filter((x) => x.diff > 1);
  }, [batches]);

  // 3. Period Manual Overload Entries
  const periodManualEntries = useMemo(() => {
    return entries.filter((e) => e.periodKey === periodKey);
  }, [entries, periodKey]);

  const filteredManualEntries = useMemo(() => {
    return periodManualEntries.filter((e) => {
      if (catFilter !== 'all' && e.category !== catFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        if (
          !e.title.toLowerCase().includes(q) &&
          !e.notes.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [periodManualEntries, catFilter, searchTerm]);

  // KPIs
  const kpis = useMemo(() => {
    const autoMaterialCost = autoMaterialOverloads.reduce(
      (s, x) => s + x.overloadCost,
      0
    );
    const autoBatchCost = autoBatchOverloads.reduce((s, x) => s + x.diff, 0);
    const manualCost = periodManualEntries.reduce((s, e) => s + e.totalCost, 0);
    const totalOverload = autoMaterialCost + manualCost;
    const totalActualUsageCost = rows.reduce((s, r) => s + r.actualUsageCost, 0);
    const overloadRatio =
      totalActualUsageCost > 0
        ? (totalOverload / totalActualUsageCost) * 100
        : 0;
    return {
      autoMaterialCost,
      autoBatchCost,
      manualCost,
      totalOverload,
      overloadRatio,
      overloadedItemsCount: autoMaterialOverloads.length,
      manualCount: periodManualEntries.length,
    };
  }, [autoMaterialOverloads, autoBatchOverloads, periodManualEntries, rows]);

  // Combined Overload Bars (each bar shows Count/Quantity & Price directly on it)
  const overloadBars = useMemo(() => {
    const whMap = new Map(warehouses.map((w) => [w.id, w.name]));
    const combined: {
      id: string;
      source: 'auto' | 'manual';
      title: string;
      subtitle: string;
      qty: number;
      unit: string;
      unitPrice: number;
      totalCost: number;
    }[] = [];

    if (barFilter === 'all' || barFilter === 'auto') {
      for (const a of autoMaterialOverloads) {
        combined.push({
          id: a.id,
          source: 'auto',
          title: a.name,
          subtitle: `${a.warehouseName} · ${a.reasonLabel}`,
          qty: a.excessQty > 0 ? a.excessQty : a.actualQty,
          unit: a.unit,
          unitPrice: a.unitPrice,
          totalCost: a.overloadCost,
        });
      }
    }

    if (barFilter === 'all' || barFilter === 'manual') {
      for (const m of periodManualEntries) {
        combined.push({
          id: m.id,
          source: 'manual',
          title: m.title,
          subtitle: `${whMap.get(m.warehouseId) || 'المصنع'} · ${CATEGORY_LABELS[m.category]}`,
          qty: m.quantity,
          unit: m.unit,
          unitPrice: m.unitPrice,
          totalCost: m.totalCost,
        });
      }
    }

    return combined.sort((a, b) => b.totalCost - a.totalCost);
  }, [autoMaterialOverloads, periodManualEntries, warehouses, barFilter]);

  const maxOverloadBarCost = useMemo(() => {
    return overloadBars.reduce((m, b) => Math.max(m, b.totalCost), 1);
  }, [overloadBars]);

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const qtyVal = Math.max(0, Number(quantity) || 0);
    const priceVal = Math.max(0, Number(unitPrice) || 0);
    await onCreateOverload({
      periodKey,
      title: title.trim().slice(0, 140),
      category,
      warehouseId: warehouseId || warehouses[0]?.id || '',
      itemId: linkedItemId || undefined,
      quantity: qtyVal,
      unit: unit.trim() || 'وحدة',
      unitPrice: priceVal,
      entryDate,
      notes: notes.trim().slice(0, 300),
    });
    setShowAddModal(false);
    setTitle('');
    setLinkedItemId('');
    setQuantity('1');
    setUnitPrice('0');
    setNotes('');
  };

  const toggleApprove = async (id: string) => {
    await onToggleOverload(id);
  };

  const deleteEntry = async (id: string) => {
    await onDeleteOverload(id);
  };

  const handleExportOverloadCsv = () => {
    const whMap = new Map(warehouses.map((w) => [w.id, w.name]));
    const headers = [
      'المصدر',
      'البند / الصنف',
      'المخزن / الفرع',
      'التصنيف',
      'الكمية / العدد',
      'الوحدة',
      'السعر للوحدة',
      'إجمالي تكلفة الأوفرلود',
    ];
    const csvRows: (string | number)[][] = [
      ...autoMaterialOverloads.map((a) => [
        'جرد تلقائي',
        a.name,
        a.warehouseName,
        a.reasonLabel,
        Number(a.excessQty.toFixed(2)),
        a.unit,
        a.unitPrice,
        Number(a.overloadCost.toFixed(2)),
      ]),
      ...periodManualEntries.map((m) => [
        'تسجيل أوفرلود',
        m.title,
        whMap.get(m.warehouseId) || 'المصنع',
        CATEGORY_LABELS[m.category],
        m.quantity,
        m.unit,
        m.unitPrice,
        Number(m.totalCost.toFixed(2)),
      ]),
    ];
    downloadCsv(`abufares_overload_${periodKey}.csv`, headers, csvRows);
  };

  return (
    <div className="space-y-6">
      {/* 4-Column Overload KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            إجمالي تكلفة الأوفرلود للفترة
          </div>
          <div
            className="text-2xl font-bold text-red-600 tabular-nums font-mono-num"
            dir="ltr"
          >
            {formatCurrency(kpis.totalOverload, currency)}
          </div>
          <div className="text-xs text-slate-500">
            خامات متجاوزة + تحميل تشغيلي مسجل
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            أوفرلود استهلاك الخامات (تلقائي)
          </div>
          <div
            className="text-2xl font-bold text-slate-900 tabular-nums font-mono-num"
            dir="ltr"
          >
            {formatCurrency(kpis.autoMaterialCost, currency)}
          </div>
          <div className="text-xs text-slate-500">
            عدد الأصناف المتجاوزة للمعيار:{' '}
            <strong className="text-slate-800 font-mono-num">
              {kpis.overloadedItemsCount}
            </strong>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            أوفرلود التشغيل والعمالة والمرافق
          </div>
          <div
            className="text-2xl font-bold text-amber-700 tabular-nums font-mono-num"
            dir="ltr"
          >
            {formatCurrency(kpis.manualCost, currency)}
          </div>
          <div className="text-xs text-slate-500">
            بنود مسجلة يدوياً:{' '}
            <strong className="text-slate-800 font-mono-num">
              {kpis.manualCount}
            </strong>{' '}
            بند
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            نسبة الأوفرلود من إجمالي التشغيل
          </div>
          <div
            className="text-2xl font-bold text-slate-900 tabular-nums font-mono-num"
            dir="ltr"
          >
            {formatNumber(kpis.overloadRatio, 2)}%
          </div>
          <div className="text-xs text-slate-500">
            فروق تشغيلات التصنيع:{' '}
            <strong className="font-mono-num text-slate-800" dir="ltr">
              {formatCurrency(kpis.autoBatchCost, currency)}
            </strong>
          </div>
        </div>
      </div>

      {/* Overload Visual Bars (Count & Price Directly on Each Bar) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-red-600 shrink-0" />
              <h3 className="text-base font-bold text-slate-900">
                بار بنود الأوفرلود والكميات الزائدة (بالعدد والسعر)
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              يوضح كل بار كمية التحميل الزائد وسعر الوحدة والتكلفة الإضافية لكل صنف أو بند
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'auto', label: 'خامات متجاوزة' },
                  { id: 'manual', label: 'تحميل تشغيلي' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBarFilter(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    barFilter === t.id
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {overloadBars.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            لا توجد بنود أوفرلود مسجلة في هذا التصنيف حالياً
          </div>
        ) : (
          <div className="space-y-3">
            {overloadBars.map((bar) => {
              const pct = Math.max(
                5,
                Math.min(100, (bar.totalCost / maxOverloadBarCost) * 100)
              );
              const fillBg =
                bar.source === 'auto' ? 'bg-red-200/80' : 'bg-amber-200/80';
              const accentLine =
                bar.source === 'auto' ? 'bg-red-600' : 'bg-amber-600';

              return (
                <div key={bar.id} className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900">{bar.title}</span>
                    <span className="text-slate-500">{bar.subtitle}</span>
                  </div>

                  <div className="relative min-h-11 w-full bg-slate-100 border border-slate-200 rounded-lg overflow-hidden flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
                    <div
                      className={`absolute inset-y-0 right-0 transition-all duration-200 ${fillBg}`}
                      style={{ width: `${pct}%` }}
                    >
                      <div
                        className={`absolute bottom-0 inset-x-0 h-1 ${accentLine}`}
                      />
                    </div>

                    <div className="relative z-10 flex items-center gap-2 text-xs sm:text-sm">
                      <span className="text-slate-700 font-medium">
                        العدد / الزيادة:
                      </span>
                      <span
                        className="font-mono-num tabular-nums font-bold text-slate-950"
                        dir="ltr"
                      >
                        +{formatNumber(bar.qty, bar.qty % 1 === 0 ? 0 : 2)}
                      </span>
                      <span className="text-xs font-semibold text-slate-800">
                        {bar.unit}
                      </span>
                    </div>

                    <div className="relative z-10 flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="text-slate-700">
                        السعر:{' '}
                        <strong
                          className="font-mono-num tabular-nums text-slate-950"
                          dir="ltr"
                        >
                          {formatCurrency(bar.unitPrice, currency)}
                        </strong>
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        |
                      </span>
                      <span className="text-slate-700">
                        تكلفة الأوفرلود:{' '}
                        <strong
                          className="font-mono-num tabular-nums text-sm text-red-900"
                          dir="ltr"
                        >
                          {formatCurrency(bar.totalCost, currency)}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Automatic Material Overload Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              الأصناف المتجاوزة للاستهلاك المعياري (تلقائي من الجرد)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              كل صنف سجل استهلاكاً فعلياً أو تكلفة أعلى من المعدل المعياري المخطط
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('stocktaking')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <span>فتح شاشة الجرد</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">الصنف والمخزن</th>
                <th className="py-3 px-3 text-left">الاستهلاك المعياري</th>
                <th className="py-3 px-3 text-left">الاستهلاك الفعلي</th>
                <th className="py-3 px-3 text-left">كمية الأوفرلود</th>
                <th className="py-3 px-3 text-left">سعر الوحدة</th>
                <th className="py-3 px-3 text-left">تكلفة الأوفرلود</th>
                <th className="py-3 px-4">السبب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {autoMaterialOverloads.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 text-sm">
                    لا توجد أصناف متجاوزة للمعيار في هذه الفترة
                  </td>
                </tr>
              ) : (
                autoMaterialOverloads.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onNavigate('stocktaking', item.warehouseId)}
                    className="hover:bg-slate-50/80 cursor-pointer"
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        {item.warehouseName} · {item.unit}
                      </div>
                    </td>
                    <td
                      className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-700"
                      dir="ltr"
                    >
                      {formatNumber(item.theoreticalQty)}
                    </td>
                    <td
                      className="py-2.5 px-3 text-left font-mono-num tabular-nums font-medium text-slate-900"
                      dir="ltr"
                    >
                      {formatNumber(item.actualQty)}
                    </td>
                    <td
                      className="py-2.5 px-3 text-left font-mono-num tabular-nums font-bold text-red-600"
                      dir="ltr"
                    >
                      +{formatNumber(item.excessQty)}
                    </td>
                    <td
                      className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-700"
                      dir="ltr"
                    >
                      {formatCurrency(item.unitPrice, currency)}
                    </td>
                    <td
                      className="py-2.5 px-3 text-left font-mono-num tabular-nums font-bold text-red-700"
                      dir="ltr"
                    >
                      +{formatCurrency(item.overloadCost, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {item.reasonLabel}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manual Overload & Extra Charges Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              سجل بنود الأوفرلود والتحميلات التشغيلية الإضافية
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              إضافة ومتابعة أوفر تايم العمالة، زيادة سحب الخامات، وأحمال الطاقة والصيانة
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportOverloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWarehouseId(warehouses[0]?.id || '');
                setEntryDate(`${periodKey}-25`);
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>تسجيل بند أوفرلود</span>
            </button>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث في بنود الأوفرلود..."
              className="pr-8 pl-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">جميع أنواع الأوفرلود</option>
            {(Object.keys(CATEGORY_LABELS) as OverloadCategory[]).map((k) => (
              <option key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">البند والبيان</th>
                <th className="py-3 px-3">التصنيف والفرع</th>
                <th className="py-3 px-3 text-left">العدد / الكمية</th>
                <th className="py-3 px-3 text-left">السعر للوحدة</th>
                <th className="py-3 px-3 text-left">الإجمالي</th>
                <th className="py-3 px-3">التاريخ</th>
                <th className="py-3 px-4 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredManualEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 text-sm">
                    لا توجد بنود أوفرلود مسجلة لهذه الفترة
                  </td>
                </tr>
              ) : (
                filteredManualEntries.map((entry) => {
                  const whName =
                    warehouses.find((w) => w.id === entry.warehouseId)?.name ||
                    'المصنع المركزي';
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {entry.title}
                        </div>
                        {entry.notes && (
                          <div className="text-xs text-slate-500 mt-0.5">
                            {entry.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        <div>{CATEGORY_LABELS[entry.category]}</div>
                        <div className="text-slate-500">{whName}</div>
                      </td>
                      <td
                        className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-900 font-semibold"
                        dir="ltr"
                      >
                        {formatNumber(
                          entry.quantity,
                          entry.quantity % 1 === 0 ? 0 : 2
                        )}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          {entry.unit}
                        </span>
                      </td>
                      <td
                        className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700"
                        dir="ltr"
                      >
                        {formatCurrency(entry.unitPrice, currency)}
                      </td>
                      <td
                        className="py-3 px-3 text-left font-mono-num tabular-nums font-bold text-red-700"
                        dir="ltr"
                      >
                        {formatCurrency(entry.totalCost, currency)}
                      </td>
                      <td
                        className="py-3 px-3 text-xs font-mono-num text-slate-600"
                        dir="ltr"
                      >
                        {entry.entryDate}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleApprove(entry.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                              entry.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-900 text-white hover:bg-slate-800'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>
                              {entry.status === 'approved' ? 'معتمد' : 'اعتماد'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteEntry(entry.id)}
                            title="حذف البند"
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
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

      {/* Add Overload Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                تسجيل بند أوفرلود جديد
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddEntry} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  وصف بند الأوفرلود
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: أوفر تايم تجهيز وردية المساء أو زيادة سحب لحوم"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    نوع الأوفرلود
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as OverloadCategory)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {(Object.keys(CATEGORY_LABELS) as OverloadCategory[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {CATEGORY_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    المخزن / الفرع
                  </label>
                  <select
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ربط بصنف من الكتالوج (اختياري)
                </label>
                <select
                  value={linkedItemId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setLinkedItemId(id);
                    const found = items.find((i) => i.id === id);
                    if (found) {
                      setUnit(found.unit);
                      setUnitPrice(String(found.actualAvgCost));
                      if (!title.trim()) {
                        setTitle(`أوفرلود ${found.name}`);
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">بند تشغيلي عام (غير مرتبط بصنف محدد)</option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.unit}) — {formatCurrency(it.actualAvgCost, currency)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    العدد / الكمية
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    السعر للوحدة ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center justify-between">
                    <span>الإجمالي المحسوب:</span>
                    <strong className="font-mono-num text-sm text-red-700" dir="ltr">
                      {formatCurrency(
                        (Number(quantity) || 0) * (Number(unitPrice) || 0),
                        currency
                      )}
                    </strong>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ملاحظات
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="سبب التحميل الزائد أو رقم الوردية..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  حفظ بند الأوفرلود
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
