import React, { useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpLeft,
  Calendar,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  Receipt,
  Scale,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  ActiveTab,
  BranchOrderRecord,
  BranchOrderStatus,
  BranchStockAddition,
  BranchStocktakeFrequency,
  BranchStocktakeRecord,
  ComputedInventoryRow,
  InventoryItem,
  ProductionBatch,
  PurchaseInvoiceRecord,
  Warehouse,
} from '../types';
import {
  formatCurrency,
  formatNumber,
  VARIANCE_REASON_LABELS,
  WAREHOUSE_TYPE_LABELS,
} from '../utils/costing';
import { exportBranchStocktakeExcel } from '../utils/excelExport';
import { ItemsQuantityBarPanel } from './ItemsQuantityBarPanel';

const BRANCH_FREQUENCY_LABELS: Record<BranchStocktakeFrequency, string> = {
  daily: 'جرد يومي',
  weekly: 'جرد أسبوعي',
  monthly: 'جرد شهري',
};

const BRANCH_ORDER_STATUS_META: Record<
  BranchOrderStatus,
  { label: string; cls: string }
> = {
  pending: {
    label: 'بانتظار الصرف',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  dispatched: {
    label: 'تم الصرف — بالطريق',
    cls: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  received: {
    label: 'مستلم مطابق',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  shortage_reported: {
    label: 'نواقص / فروقات',
    cls: 'bg-red-50 text-red-700 border-red-200',
  },
};

interface OverviewViewProps {
  rows: ComputedInventoryRow[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  batches: ProductionBatch[];
  branchStocktakes: BranchStocktakeRecord[];
  branchOrders?: BranchOrderRecord[];
  branchAdditions?: BranchStockAddition[];
  purchases?: PurchaseInvoiceRecord[];
  currency: string;
  onNavigate: (tab: ActiveTab, warehouseFilter?: string) => void;
  onOpenBranchStocktakes: () => void;
  onOpenWarehouseTab?: (section: 'orders_factory' | 'additions' | 'warehouses') => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  rows,
  warehouses,
  items,
  batches,
  branchStocktakes,
  branchOrders = [],
  branchAdditions = [],
  purchases = [],
  currency,
  onNavigate,
  onOpenBranchStocktakes,
  onOpenWarehouseTab,
}) => {
  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        acc.openingVal += r.openingValue;
        acc.purchasesVal += r.purchasesInValue;
        acc.transfersOutVal += r.transfersOutValue;
        acc.bookEndVal += r.bookEndingValue;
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
        bookEndVal: 0,
        actualEndVal: 0,
        shortageVal: 0,
        actualCost: 0,
        stdCost: 0,
        varianceVal: 0,
      }
    );
  }, [rows]);

  const totalVariancePct =
    totals.stdCost > 0 ? (totals.varianceVal / totals.stdCost) * 100 : 0;

  const warehouseStats = useMemo(() => {
    return warehouses.map((wh) => {
      const whRows = rows.filter((r) => r.record.warehouseId === wh.id);
      const openingVal = whRows.reduce((s, r) => s + r.openingValue, 0);
      const inVal = whRows.reduce((s, r) => s + r.purchasesInValue, 0);
      const outVal = whRows.reduce((s, r) => s + r.transfersOutValue, 0);
      const actualEndVal = whRows.reduce((s, r) => s + r.actualEndingValue, 0);
      const shortageVal = whRows.reduce((s, r) => s + r.shortageValue, 0);
      const actualCost = whRows.reduce((s, r) => s + r.actualUsageCost, 0);
      const stdCost = whRows.reduce((s, r) => s + r.theoreticalUsageCost, 0);
      const varianceVal = actualCost - stdCost;
      const variancePct = stdCost > 0 ? (varianceVal / stdCost) * 100 : 0;
      return {
        warehouse: wh,
        itemCount: whRows.length,
        openingVal,
        inVal,
        outVal,
        actualEndVal,
        shortageVal,
        actualCost,
        stdCost,
        varianceVal,
        variancePct,
      };
    });
  }, [warehouses, rows]);

  const reasonBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      if (Math.abs(r.shortageValue) < 1) continue;
      const key = r.record.varianceReason;
      map.set(key, (map.get(key) || 0) + Math.abs(r.shortageValue));
    }
    const list = Array.from(map.entries())
      .map(([reason, value]) => ({
        reason,
        label: VARIANCE_REASON_LABELS[reason as keyof typeof VARIANCE_REASON_LABELS] || reason,
        value,
      }))
      .sort((a, b) => b.value - a.value);
    const maxVal = list.reduce((m, x) => Math.max(m, x.value), 1);
    return { list, maxVal };
  }, [rows]);

  const topAlerts = useMemo(() => {
    return [...rows]
      .filter((r) => Math.abs(r.shortageValue) > 0.5 || Math.abs(r.totalCostVariance) > 0.5)
      .sort((a, b) => Math.abs(b.shortageValue) - Math.abs(a.shortageValue))
      .slice(0, 6);
  }, [rows]);

  const maxChartVal = useMemo(() => {
    const maxWh = warehouseStats.reduce(
      (m, w) => Math.max(m, w.actualCost, w.stdCost, w.actualEndVal),
      1
    );
    return maxWh;
  }, [warehouseStats]);

  const batchVarianceTotal = useMemo(() => {
    return batches.reduce(
      (acc, b) => {
        acc.std += b.standardBatchCost;
        acc.act += b.actualMaterialCost + b.actualLaborOverhead;
        return acc;
      },
      { std: 0, act: 0 }
    );
  }, [batches]);

  const warehouseNamesMap = useMemo(() => {
    const map: Record<string, string> = {};
    warehouses.forEach((w) => {
      map[w.id] = w.name;
    });
    return map;
  }, [warehouses]);

  const recentBranchStocktakes = useMemo(
    () => branchStocktakes.slice(0, 6),
    [branchStocktakes]
  );

  const pendingBranchCount = useMemo(
    () => branchStocktakes.filter((s) => s.status === 'submitted').length,
    [branchStocktakes]
  );

  const orderSummary = useMemo(() => {
    const pending = branchOrders.filter((o) => o.status === 'pending').length;
    const dispatched = branchOrders.filter((o) => o.status === 'dispatched').length;
    const shortage = branchOrders.filter((o) => o.status === 'shortage_reported').length;
    const unreviewedAdditions = branchAdditions.filter(
      (a) => a.status === 'recorded'
    ).length;
    return {
      pending,
      dispatched,
      shortage,
      unreviewedAdditions,
      latestOrders: branchOrders.slice(0, 4),
    };
  }, [branchOrders, branchAdditions]);

  const purchaseSummary = useMemo(() => {
    const totalPurchaseCost = purchases.reduce((s, p) => s + p.totalPurchaseCost, 0);
    const totalSellingValue = purchases.reduce((s, p) => s + p.totalSellingValue, 0);
    const netMargin = totalSellingValue - totalPurchaseCost;
    const avgCostPct =
      totalSellingValue > 0 ? (totalPurchaseCost / totalSellingValue) * 100 : 0;
    const pendingReviewCount = purchases.filter(
      (p) => p.status === 'pending_review'
    ).length;
    const branchInvoicesCount = purchases.filter(
      (p) => p.sourceType === 'branch_purchase'
    ).length;
    return {
      totalPurchaseCost,
      totalSellingValue,
      netMargin,
      avgCostPct,
      pendingReviewCount,
      branchInvoicesCount,
    };
  }, [purchases]);

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            التكلفة الفعلية للاستهلاك والتصنيع
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums font-mono-num" dir="ltr">
            {formatCurrency(totals.actualCost, currency)}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>المعياري:</span>
            <span className="font-mono-num tabular-nums text-slate-700 font-medium" dir="ltr">
              {formatCurrency(totals.stdCost, currency)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            جرد آخر المدة الفعلي (جميع المخازن)
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums font-mono-num" dir="ltr">
            {formatCurrency(totals.actualEndVal, currency)}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>أول المدة:</span>
            <span className="font-mono-num tabular-nums text-slate-700 font-medium" dir="ltr">
              {formatCurrency(totals.openingVal, currency)}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            صافي العجوزات المخزنية
          </div>
          <div
            className={`text-2xl font-bold tabular-nums font-mono-num ${
              totals.shortageVal > 0 ? 'text-red-600' : 'text-emerald-600'
            }`}
            dir="ltr"
          >
            {formatCurrency(totals.shortageVal, currency)}
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            {totals.shortageVal > 0 ? (
              <>
                <TrendingDown className="w-3.5 h-3.5 text-red-600" />
                <span className="text-red-700 font-medium">عجز فعلي عن الرصيد الدفتري</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700 font-medium">رصيد مطابق أو فائض</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            إجمالي الانحراف (الفعلي مقابل المعياري)
          </div>
          <div
            className={`text-2xl font-bold tabular-nums font-mono-num ${
              totals.varianceVal > 0 ? 'text-amber-600' : 'text-emerald-600'
            }`}
            dir="ltr"
          >
            {totals.varianceVal > 0 ? '+' : ''}
            {formatCurrency(totals.varianceVal, currency)}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600">
            {totals.varianceVal > 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-amber-600" />
            ) : (
              <Scale className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span>نسبة الانحراف:</span>
            <span className="font-mono-num tabular-nums font-semibold" dir="ltr">
              {totalVariancePct > 0 ? '+' : ''}
              {formatNumber(totalVariancePct, 2)}%
            </span>
          </div>
        </div>
      </div>

      {/* Items Quantity & Price Bar Panel */}
      <ItemsQuantityBarPanel
        rows={rows}
        items={items}
        warehouses={warehouses}
        currency={currency}
        onInspectWarehouse={(whId) => onNavigate('stocktaking', whId)}
      />

      {/* 2-Column Analytics Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Chart 1: Standard vs Actual Cost per Warehouse */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                مقارنة التكلفة الفعلية والمعيارية حسب المخزن
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ربط تكلفة خامات المصنع باستهلاك الفروع ومخزون آخر المدة
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-900 dark:bg-sky-400 inline-block" />
                التكلفة الفعلية
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                المعيارية
              </span>
            </div>
          </div>

          {warehouseStats.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              لا توجد بيانات مخازن لعرض الرسم البياني
            </div>
          ) : (
            <div className="space-y-5">
              {warehouseStats.map((w) => {
                const actWidth = Math.min(100, (w.actualCost / maxChartVal) * 100);
                const stdWidth = Math.min(100, (w.stdCost / maxChartVal) * 100);
                return (
                  <div key={w.warehouse.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 truncate max-w-[60%]">
                        {w.warehouse.name}
                      </span>
                      <span className="font-mono-num tabular-nums text-slate-600" dir="ltr">
                        {formatCurrency(w.actualCost, currency)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-slate-900 dark:bg-sky-400 rounded-sm transition-all duration-200"
                          style={{ width: `${Math.max(actWidth, 2)}%` }}
                        />
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-amber-500 rounded-sm transition-all duration-200"
                          style={{ width: `${Math.max(stdWidth, 2)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              تشغيلات التصنيع المسجلة ({batches.length}): معياري{' '}
              <strong className="text-slate-800 font-mono-num">
                {formatCurrency(batchVarianceTotal.std, currency)}
              </strong>{' '}
              · فعلي{' '}
              <strong className="text-slate-800 font-mono-num">
                {formatCurrency(batchVarianceTotal.act, currency)}
              </strong>
            </span>
            <button
              onClick={() => onNavigate('recipes')}
              className="text-amber-700 hover:text-amber-800 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>تفاصيل التصنيع</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Chart 2: Shortage & Variance Reasons */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div className="mb-5">
            <h3 className="text-base font-bold text-slate-900">
              تحليل مسببات العجوزات والانحرافات
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              القيمة المالية لفروق الجرد مصنفة حسب السبب التشغيلي
            </p>
          </div>

          {reasonBreakdown.list.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              لا توجد عجوزات مسجلة في هذه الفترة
            </div>
          ) : (
            <div className="space-y-4">
              {reasonBreakdown.list.map((item) => {
                const pct = (item.value / reasonBreakdown.maxVal) * 100;
                return (
                  <div key={item.reason} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{item.label}</span>
                      <span className="font-mono-num tabular-nums font-semibold text-red-700" dir="ltr">
                        {formatCurrency(item.value, currency)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-red-600 rounded-sm"
                        style={{ width: `${Math.max(pct, 4)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">إجمالي بنود الجرد النشطة: {rows.length} صنف</span>
            <button
              onClick={() => onNavigate('stocktaking')}
              className="text-slate-900 hover:text-amber-700 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>شاشة الجرد الكاملة</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Branch Manager Uploaded Stocktakes (Daily / Weekly / Monthly) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ClipboardList className="w-4 h-4 text-amber-600 shrink-0" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900">
                  كشوف الجرد المرفوعة من مديري الفروع (يومي / أسبوعي / شهري)
                </h3>
                {pendingBranchCount > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                    {pendingBranchCount} بانتظار المراجعة
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                أي جرد يرفعه مدير المطعم يظهر هنا مباشرة ويمكن تحميله كشيت مايكروسوفت إكسل (.xlsx)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {branchStocktakes.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  exportBranchStocktakeExcel({
                    stocktakes: branchStocktakes,
                    items,
                    warehouseNames: warehouseNamesMap,
                    filename: 'abufares_all_branch_stocktakes.xlsx',
                    headerTitle:
                      'كشوف الجرد اليومي والأسبوعي والشهري — جميع الفروع (أبو فارس السوري)',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>تحميل الكل Excel (.xlsx)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenBranchStocktakes}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>مراجعة الكل في صفحة الجرد</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {recentBranchStocktakes.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500">
            لم يرفع مديرو الفروع أي كشوف جرد يومي أو أسبوعي أو شهري بعد. بمجرد رفع مدير الفرع للجرد سيظهر هنا فوراً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">الفرع / المطعم</th>
                  <th className="py-2.5 px-3">نوع الجرد</th>
                  <th className="py-2.5 px-3">عنوان الكشف</th>
                  <th className="py-2.5 px-3">مدير الفرع</th>
                  <th className="py-2.5 px-3">التاريخ</th>
                  <th className="py-2.5 px-3 text-left">الأصناف</th>
                  <th className="py-2.5 px-3">الحالة</th>
                  <th className="py-2.5 px-4 text-left">تحميل Excel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {recentBranchStocktakes.map((sheet) => {
                  const whName =
                    warehouseNamesMap[sheet.warehouseId] || sheet.warehouseId;
                  return (
                    <tr key={sheet.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        {whName}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                            sheet.frequency === 'daily'
                              ? 'bg-sky-50 text-sky-700 border border-sky-200'
                              : sheet.frequency === 'weekly'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {BRANCH_FREQUENCY_LABELS[sheet.frequency]}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">
                        {sheet.title}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {sheet.submittedByName}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-slate-600" dir="ltr">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          {sheet.countDate}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900" dir="ltr">
                        {sheet.entries.length}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                            sheet.status === 'reviewed'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {sheet.status === 'reviewed'
                            ? 'تمت المراجعة'
                            : 'مرفوع للإدارة'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-left">
                        <button
                          type="button"
                          onClick={() =>
                            exportBranchStocktakeExcel({
                              stocktakes: [sheet],
                              items,
                              warehouseNames: warehouseNamesMap,
                              filename: `stocktake_${sheet.frequency}_${sheet.countDate}.xlsx`,
                              headerTitle: `${sheet.title} — ${whName}`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
                        >
                          <FileSpreadsheet className="w-3 h-3" />
                          <span>Excel (.xlsx)</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Branch Factory Orders, Shortages & External Additions Summary */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Truck className="w-4 h-4 text-amber-600 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                موقف طلبيات الفروع من المصنع والنواقص والمشتريات الخارجية
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                متابعة فورية لطلبات الفروع من المصنع، ورصيد المصنع المصروف، وبلاغات النواقص أو المشتريات الخارجية
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenWarehouseTab
                  ? onOpenWarehouseTab('orders_factory')
                  : onNavigate('warehouses')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>مراجعة وصرف الطلبيات</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenWarehouseTab
                  ? onOpenWarehouseTab('additions')
                  : onNavigate('warehouses')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>عرض مشتريات الفروع ({branchAdditions.length})</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200">
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">طلبيات بانتظار الصرف</div>
            <div className="text-xl font-bold font-mono-num text-amber-700 mt-0.5">
              {orderSummary.pending}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">طلبيات بالطريق للفرع</div>
            <div className="text-xl font-bold font-mono-num text-sky-700 mt-0.5">
              {orderSummary.dispatched}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">بلاغات نواقص / فروقات</div>
            <div
              className={`text-xl font-bold font-mono-num mt-0.5 ${
                orderSummary.shortage > 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {orderSummary.shortage}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">مشتريات وإضافات بانتظار المراجعة</div>
            <div className="text-xl font-bold font-mono-num text-slate-900 mt-0.5">
              {orderSummary.unreviewedAdditions}
            </div>
          </div>
        </div>

        {orderSummary.latestOrders.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500">
            لا توجد طلبيات مصنع مسجلة من الفروع بعد. عند إرسال أي طلبية من مدير الفرع ستظهر هنا فوراً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">رقم الطلبية</th>
                  <th className="py-2.5 px-3">الفرع / المطعم</th>
                  <th className="py-2.5 px-3">تاريخ الاحتياج</th>
                  <th className="py-2.5 px-3 text-left">الأصناف</th>
                  <th className="py-2.5 px-3 text-left">إجمالي المطلوب</th>
                  <th className="py-2.5 px-3 text-left">المصروف</th>
                  <th className="py-2.5 px-4">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {orderSummary.latestOrders.map((ord) => {
                  const meta = BRANCH_ORDER_STATUS_META[ord.status];
                  const totalReq = ord.lines.reduce((s, l) => s + l.requestedQty, 0);
                  const totalDisp = ord.lines.reduce((s, l) => s + l.dispatchedQty, 0);
                  return (
                    <tr
                      key={ord.id}
                      onClick={() =>
                        onOpenWarehouseTab
                          ? onOpenWarehouseTab('orders_factory')
                          : onNavigate('warehouses')
                      }
                      className="hover:bg-slate-50/80 cursor-pointer"
                    >
                      <td className="py-2.5 px-4 font-mono-num font-bold text-slate-900">
                        {ord.orderNo}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {warehouseNamesMap[ord.warehouseId] || ord.warehouseId}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-slate-600" dir="ltr">
                        {ord.neededByDate}
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono-num tabular-nums" dir="ltr">
                        {ord.lines.length}
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900" dir="ltr">
                        {formatNumber(totalReq)}
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                        {ord.status === 'pending' ? '—' : formatNumber(totalDisp)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.cls}`}
                        >
                          {ord.status === 'shortage_reported' && (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          {meta.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Purchases Cost-vs-Selling & Branch Invoices Summary */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Receipt className="w-4 h-4 text-amber-600 shrink-0" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900">
                  ملخص المشتريات وفواتير الفروع (الشراء مقابل البيع)
                </h3>
                {purchaseSummary.pendingReviewCount > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                    {purchaseSummary.pendingReviewCount} فاتورة فرع بانتظار المراجعة
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                متابعة تكلفة شراء الخامات والمنتجات مقارنة بسعر البيع لحساب نسبة التكلفة الصافية وفواتير الفروع المصورة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>فتح المشتريات والفواتير ({purchases.length})</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50">
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">إجمالي تكلفة المشتريات</div>
            <div className="text-lg font-bold font-mono-num text-slate-900 mt-0.5" dir="ltr">
              {formatCurrency(purchaseSummary.totalPurchaseCost, currency)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">قيمة البيع المتوقعة / الفعلية</div>
            <div className="text-lg font-bold font-mono-num text-sky-700 mt-0.5" dir="ltr">
              {formatCurrency(purchaseSummary.totalSellingValue, currency)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">نسبة التكلفة عليا</div>
            <div
              className={`text-lg font-bold font-mono-num mt-0.5 ${
                purchaseSummary.avgCostPct > 65
                  ? 'text-red-600'
                  : purchaseSummary.avgCostPct > 45
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
              dir="ltr"
            >
              {formatNumber(purchaseSummary.avgCostPct, 1)}%
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="text-[11px] text-slate-500">فواتير مرفوعة من الفروع</div>
            <div className="text-lg font-bold font-mono-num text-slate-900 mt-0.5">
              {purchaseSummary.branchInvoicesCount} فاتورة
            </div>
          </div>
        </div>
      </div>

      {/* Warehouse Reconciliation Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              ملخص التسوية المالية لمخازن المصنع والمطاعم
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              المعادلة المعتمدة: التكلفة الفعلية = أول المدة + الوارد - التحويلات الصادرة - جرد آخر المدة
            </p>
          </div>
          <button
            onClick={() => onNavigate('warehouses')}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            إدارة التحويلات
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">المخزن / الفرع</th>
                <th className="py-3 px-3 text-left">أول المدة</th>
                <th className="py-3 px-3 text-left">الوارد</th>
                <th className="py-3 px-3 text-left">التحويلات الصادرة</th>
                <th className="py-3 px-3 text-left">جرد آخر المدة</th>
                <th className="py-3 px-3 text-left">العجز / الفائض</th>
                <th className="py-3 px-3 text-left">التكلفة الفعلية</th>
                <th className="py-3 px-4 text-left">الانحراف %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {warehouseStats.map((w) => (
                <tr
                  key={w.warehouse.id}
                  onClick={() => onNavigate('stocktaking', w.warehouse.id)}
                  className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{w.warehouse.name}</div>
                    <div className="text-xs text-slate-500">
                      {WAREHOUSE_TYPE_LABELS[w.warehouse.type]} · {w.itemCount} صنف
                    </div>
                  </td>
                  <td className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                    {formatCurrency(w.openingVal, currency)}
                  </td>
                  <td className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                    {formatCurrency(w.inVal, currency)}
                  </td>
                  <td className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                    {formatCurrency(w.outVal, currency)}
                  </td>
                  <td className="py-3 px-3 text-left font-mono-num tabular-nums font-medium text-slate-900" dir="ltr">
                    {formatCurrency(w.actualEndVal, currency)}
                  </td>
                  <td
                    className={`py-3 px-3 text-left font-mono-num tabular-nums font-semibold ${
                      w.shortageVal > 0.5
                        ? 'text-red-600'
                        : w.shortageVal < -0.5
                        ? 'text-emerald-600'
                        : 'text-slate-600'
                    }`}
                    dir="ltr"
                  >
                    {w.shortageVal > 0 ? '-' : w.shortageVal < 0 ? '+' : ''}
                    {formatCurrency(Math.abs(w.shortageVal), currency)}
                  </td>
                  <td className="py-3 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900" dir="ltr">
                    {formatCurrency(w.actualCost, currency)}
                  </td>
                  <td className="py-3 px-4 text-left font-mono-num tabular-nums text-xs font-semibold" dir="ltr">
                    <span
                      className={
                        w.variancePct > 3
                          ? 'text-red-600'
                          : w.variancePct > 0.5
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                      }
                    >
                      {w.variancePct > 0 ? '+' : ''}
                      {formatNumber(w.variancePct, 2)}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top Variances Alert Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900">
              أبرز الأصناف ذات العجوزات والانحرافات
            </h3>
          </div>
          <button
            onClick={() => onNavigate('stocktaking')}
            className="text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer whitespace-nowrap"
          >
            مراجعة جميع البنود
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">الصنف والمخزن</th>
                <th className="py-2.5 px-3 text-left">الرصيد الدفتري</th>
                <th className="py-2.5 px-3 text-left">الجرد الفعلي</th>
                <th className="py-2.5 px-3 text-left">كمية العجز/الفائض</th>
                <th className="py-2.5 px-3 text-left">قيمة العجز</th>
                <th className="py-2.5 px-4">السبب المسجل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {topAlerts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 text-sm">
                    لا توجد انحرافات مسجلة في الفترة الحالية
                  </td>
                </tr>
              ) : (
                topAlerts.map((r) => (
                  <tr key={r.record.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">
                        {r.item?.name || r.record.itemId}
                      </div>
                      <div className="text-xs text-slate-500">
                        {r.warehouse?.name || r.record.warehouseId} · {r.item?.unit || 'وحدة'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                      {formatNumber(r.bookEndingQty)}
                    </td>
                    <td className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-900 font-medium" dir="ltr">
                      {formatNumber(r.record.actualEndingQty)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-left font-mono-num tabular-nums font-semibold ${
                        r.shortageQty > 0 ? 'text-red-600' : 'text-emerald-600'
                      }`}
                      dir="ltr"
                    >
                      {r.shortageQty > 0 ? `-${formatNumber(r.shortageQty)}` : `+${formatNumber(Math.abs(r.shortageQty))}`}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-left font-mono-num tabular-nums font-semibold ${
                        r.shortageValue > 0 ? 'text-red-600' : 'text-emerald-600'
                      }`}
                      dir="ltr"
                    >
                      {formatCurrency(Math.abs(r.shortageValue), currency)}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {VARIANCE_REASON_LABELS[r.record.varianceReason]}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
