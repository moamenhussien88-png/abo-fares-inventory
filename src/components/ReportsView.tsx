import React, { useMemo, useState } from 'react';
import { Database, Download, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import {
  BranchOrderRecord,
  BranchStockAddition,
  BranchStocktakeRecord,
  ComputedInventoryRow,
  InventoryItem,
  OverloadEntry,
  ProductOfferRecord,
  ProductionBatch,
  PurchaseInvoiceRecord,
  RecipeBOM,
  Warehouse,
  WarehouseTransfer,
} from '../types';
import {
  computeRecipeCost,
  downloadCsv,
  formatCurrency,
  formatNumber,
  PERIOD_OPTIONS,
} from '../utils/costing';
import { exportFactoryExcelReport } from '../utils/excelExport';

interface ReportsViewProps {
  periodKey: string;
  currency: string;
  onChangeCurrency: (cur: string) => void;
  warehouses: Warehouse[];
  items: InventoryItem[];
  rows: ComputedInventoryRow[];
  recipes: RecipeBOM[];
  transfers: WarehouseTransfer[];
  batches: ProductionBatch[];
  overloadEntries: OverloadEntry[];
  branchStocktakes?: BranchStocktakeRecord[];
  branchOrders?: BranchOrderRecord[];
  branchAdditions?: BranchStockAddition[];
  purchases?: PurchaseInvoiceRecord[];
  productOffers?: ProductOfferRecord[];
  onReseedFactoryData: () => Promise<void>;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  periodKey,
  currency,
  onChangeCurrency,
  warehouses,
  items,
  rows,
  recipes,
  transfers,
  batches,
  overloadEntries,
  branchStocktakes = [],
  branchOrders = [],
  branchAdditions = [],
  purchases = [],
  productOffers = [],
  onReseedFactoryData,
}) => {
  const [seeding, setSeeding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const periodLabel =
    PERIOD_OPTIONS.find((p) => p.key === periodKey)?.label || periodKey;

  const itemsMap = useMemo(() => {
    const m = new Map<string, InventoryItem>();
    items.forEach((i) => m.set(i.id, i));
    return m;
  }, [items]);

  const recipeSummaries = useMemo(
    () => recipes.map((r) => computeRecipeCost(r, itemsMap)),
    [recipes, itemsMap]
  );

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        acc.opening += r.openingValue;
        acc.purchases += r.purchasesInValue;
        acc.transfersOut += r.transfersOutValue;
        acc.ending += r.actualEndingValue;
        acc.shortage += r.shortageValue;
        acc.actualCost += r.actualUsageCost;
        acc.stdCost += r.theoreticalUsageCost;
        acc.variance += r.totalCostVariance;
        return acc;
      },
      {
        opening: 0,
        purchases: 0,
        transfersOut: 0,
        ending: 0,
        shortage: 0,
        actualCost: 0,
        stdCost: 0,
        variance: 0,
      }
    );
  }, [rows]);

  const handleExportExcel = () => {
    exportFactoryExcelReport({
      periodKey,
      currency,
      warehouses,
      items,
      rows,
      recipes,
      transfers,
      batches,
      overloadEntries,
      branchStocktakes,
      branchOrders,
      branchAdditions,
      purchases,
      productOffers,
    });
    setMessage(
      `تم تحميل تقرير مايكروسوفت إكسل الكامل للفترة (${periodLabel}) بصيغة xlsx وبجميع أوراق العمل بنجاح.`
    );
  };

  const handleJsonBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      organization: 'مصنع ومطاعم أبو فارس السوري',
      periodKey,
      currency,
      warehouses,
      items,
      inventoryCounts: rows.map((r) => r.record),
      recipes,
      transfers,
      productionBatches: batches,
      overloadEntries,
      branchStocktakes,
      branchOrders,
      branchAdditions,
      purchases,
      productOffers,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `abufares_factory_backup_${periodKey}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCostSheetCsv = () => {
    const headers = [
      'كود الوصفة',
      'المنتج / الطبق',
      'النطاق',
      'كمية الناتج',
      'الوحدة',
      'تكلفة الخامات',
      'العمالة والتشغيل',
      'إجمالي التكلفة',
      'تكلفة الوحدة',
      'سعر البيع',
      'نسبة التكلفة %',
    ];
    const data = recipeSummaries.map((c) => [
      c.recipe.code,
      c.recipe.name,
      c.recipe.scope === 'factory_bom' ? 'تصنيع مصنع' : 'وجبة مطعم',
      c.recipe.batchYieldQty,
      c.recipe.yieldUnit,
      Number(c.ingredientsCost.toFixed(2)),
      Number((c.recipe.directLaborCost + c.recipe.overheadCost).toFixed(2)),
      Number(c.totalBatchCost.toFixed(2)),
      Number(c.unitCost.toFixed(2)),
      c.recipe.sellingPrice,
      Number(c.foodCostPct.toFixed(2)),
    ]);
    downloadCsv(`abufares_recipes_cost_${periodKey}.csv`, headers, data);
  };

  const handleSeed = async () => {
    setSeeding(true);
    setMessage(null);
    try {
      await onReseedFactoryData();
      setMessage('تم تحميل وتحديث البيانات الافتراضية لمصنع ومطاعم أبو فارس بنجاح.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Control Bar (Hidden on Print) */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900">
            إعدادات التقرير والنسخ الاحتياطي لقاعدة بيانات المصنع
          </h3>
          <p className="text-xs text-slate-500">
            تحميل تقرير مايكروسوفت إكسل شامل (.xlsx) أو طباعة التقرير الشهري أو تصدير نسخة JSON
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={currency}
            onChange={(e) => onChangeCurrency(e.target.value)}
            aria-label="العملة"
            className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg"
          >
            <option value="ج.م">العملة: ج.م (جنيه مصري)</option>
            <option value="ر.س">العملة: ر.س (ريال سعودي)</option>
            <option value="د.إ">العملة: د.إ (درهم إماراتي)</option>
            <option value="$">العملة: $ (دولار)</option>
          </select>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>تحميل تقرير مايكروسوفت إكسل (.xlsx)</span>
          </button>

          <button
            onClick={handleExportCostSheetCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير تكلفة الوصفات CSV</span>
          </button>

          <button
            onClick={handleJsonBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            <span>نسخة احتياطية JSON</span>
          </button>

          <button
            onClick={handleSeed}
            disabled={seeding}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
            <span>{seeding ? 'جاري التحميل...' : 'إعادة تحميل بيانات المصنع النموذجية'}</span>
          </button>

          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة التقرير المعتمد</span>
          </button>
        </div>
      </div>

      {message && (
        <div className="no-print p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium">
          {message}
        </div>
      )}

      {/* Printable Executive Costing Statement */}
      <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
          <div className="flex items-center gap-4">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
              alt="شعار أبو فارس السوري"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-[#e9dcc4]"
            />
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                تقرير التكاليف والمخازن — مصنع ومطاعم أبو فارس السوري
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                الفترة المحاسبية: {periodLabel} · عدد المخازن المرتبطة: {warehouses.length} · عدد الأصناف المجردة: {rows.length}
              </p>
            </div>
          </div>

          <div className="text-left text-xs text-slate-500">
            <div>تاريخ الاستخراج: {new Date().toLocaleDateString('ar-EG')}</div>
            <div>وحدة النقد: {currency}</div>
          </div>
        </div>

        {/* Costing Equation Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-slate-200 pb-6">
          <div>
            <div className="text-xs text-slate-500">إجمالي رصيد أول المدة</div>
            <div className="text-lg font-bold font-mono-num tabular-nums text-slate-900 mt-1" dir="ltr">
              {formatCurrency(totals.opening, currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">إجمالي المشتريات والوارد</div>
            <div className="text-lg font-bold font-mono-num tabular-nums text-slate-900 mt-1" dir="ltr">
              {formatCurrency(totals.purchases, currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">إجمالي جرد آخر المدة الفعلي</div>
            <div className="text-lg font-bold font-mono-num tabular-nums text-slate-900 mt-1" dir="ltr">
              {formatCurrency(totals.ending, currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">التكلفة الفعلية للمبيعات والتصنيع</div>
            <div className="text-lg font-bold font-mono-num tabular-nums text-amber-700 mt-1" dir="ltr">
              {formatCurrency(totals.actualCost, currency)}
            </div>
          </div>
        </div>

        {/* Variance & Shortage Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-slate-200 pb-6">
          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
            <div className="text-xs text-slate-600">التكلفة المعيارية المحسوبة</div>
            <div className="text-base font-bold font-mono-num tabular-nums text-slate-900 mt-1" dir="ltr">
              {formatCurrency(totals.stdCost, currency)}
            </div>
          </div>
          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
            <div className="text-xs text-slate-600">صافي العجوزات المخزنية</div>
            <div
              className={`text-base font-bold font-mono-num tabular-nums mt-1 ${
                totals.shortage > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
              dir="ltr"
            >
              {formatCurrency(totals.shortage, currency)}
            </div>
          </div>
          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
            <div className="text-xs text-slate-600">إجمالي الانحراف (الفعلي - المعياري)</div>
            <div
              className={`text-base font-bold font-mono-num tabular-nums mt-1 ${
                totals.variance > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
              dir="ltr"
            >
              {totals.variance > 0 ? '+' : ''}
              {formatCurrency(totals.variance, currency)}
            </div>
          </div>
        </div>

        {/* Recipe Unit Cost Statement */}
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            بيان تكلفة التصنيع بالمصنع وأطباق المطاعم
          </h3>
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3">الكود</th>
                <th className="py-2.5 px-3">المنتج / الوجبة</th>
                <th className="py-2.5 px-3">النطاق</th>
                <th className="py-2.5 px-3 text-left">تكلفة الخامات</th>
                <th className="py-2.5 px-3 text-left">هدر وباكدينج</th>
                <th className="py-2.5 px-3 text-left">العمالة والتشغيل</th>
                <th className="py-2.5 px-3 text-left">تكلفة الوحدة</th>
                <th className="py-2.5 px-3 text-left">نسبة التكلفة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recipeSummaries.map((c) => (
                <tr key={c.recipe.id}>
                  <td className="py-2.5 px-3 font-mono-num text-slate-500">{c.recipe.code}</td>
                  <td className="py-2.5 px-3 font-semibold text-slate-900">{c.recipe.name}</td>
                  <td className="py-2.5 px-3 text-slate-600">
                    {c.recipe.scope === 'factory_bom' ? 'تصنيع مصنع' : 'منيو مطعم'}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(c.ingredientsCost, currency)}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(c.wasteCost + c.packagingCost, currency)}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                    {formatCurrency(c.recipe.directLaborCost + c.recipe.overheadCost, currency)}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono-num tabular-nums font-bold text-slate-900" dir="ltr">
                    {formatCurrency(c.unitCost, currency)} / {c.recipe.yieldUnit}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                    {c.recipe.sellingPrice > 0 ? `${formatNumber(c.foodCostPct, 1)}%` : 'تحويل داخلي'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
