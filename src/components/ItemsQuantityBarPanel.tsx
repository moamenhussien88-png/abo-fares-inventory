import React, { useMemo, useState } from 'react';
import { ArrowUpLeft, BarChart2, Search } from 'lucide-react';
import { ComputedInventoryRow, InventoryItem, Warehouse } from '../types';
import { formatCurrency, formatNumber } from '../utils/costing';

interface ItemsQuantityBarPanelProps {
  rows: ComputedInventoryRow[];
  items: InventoryItem[];
  warehouses: Warehouse[];
  currency: string;
  onInspectWarehouse?: (warehouseId: string) => void;
}

type BarMetric = 'ending' | 'usage' | 'purchases' | 'opening';
type SortBasis = 'value' | 'qty' | 'name';

interface AggregatedItemBar {
  itemId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  qty: number;
  unitPrice: number;
  totalValue: number;
  shortageQty: number;
  variancePct: number;
  warehouseCount: number;
  primaryWarehouseId?: string;
}

const METRIC_OPTIONS: { id: BarMetric; label: string }[] = [
  { id: 'ending', label: 'جرد آخر المدة' },
  { id: 'usage', label: 'الاستهلاك الفعلي' },
  { id: 'purchases', label: 'الوارد والمشتريات' },
  { id: 'opening', label: 'رصيد أول المدة' },
];

export const ItemsQuantityBarPanel: React.FC<ItemsQuantityBarPanelProps> = ({
  rows,
  items,
  warehouses,
  currency,
  onInspectWarehouse,
}) => {
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('all');
  const [metric, setMetric] = useState<BarMetric>('ending');
  const [sortBy, setSortBy] = useState<SortBasis>('value');
  const [scaleBy, setScaleBy] = useState<'value' | 'qty'>('value');
  const [search, setSearch] = useState('');

  const itemBars = useMemo<AggregatedItemBar[]>(() => {
    const filteredRows =
      selectedWarehouseId === 'all'
        ? rows
        : rows.filter((r) => r.record.warehouseId === selectedWarehouseId);

    const map = new Map<
      string,
      {
        qty: number;
        totalValue: number;
        shortageQty: number;
        stdCostSum: number;
        actCostSum: number;
        warehouseIds: Set<string>;
      }
    >();

    for (const r of filteredRows) {
      let q = 0;
      let val = 0;
      if (metric === 'ending') {
        q = r.record.actualEndingQty;
        val = r.actualEndingValue;
      } else if (metric === 'usage') {
        q = r.actualUsageQty;
        val = r.actualUsageCost;
      } else if (metric === 'purchases') {
        q = r.record.purchasesInQty;
        val = r.purchasesInValue;
      } else {
        q = r.record.openingQty;
        val = r.openingValue;
      }

      const prev = map.get(r.record.itemId) || {
        qty: 0,
        totalValue: 0,
        shortageQty: 0,
        stdCostSum: 0,
        actCostSum: 0,
        warehouseIds: new Set<string>(),
      };
      prev.qty += q;
      prev.totalValue += val;
      prev.shortageQty += r.shortageQty;
      prev.stdCostSum += r.theoreticalUsageCost;
      prev.actCostSum += r.actualUsageCost;
      prev.warehouseIds.add(r.record.warehouseId);
      map.set(r.record.itemId, prev);
    }

    const itemsMap = new Map(items.map((it) => [it.id, it]));
    const result: AggregatedItemBar[] = [];

    // Include items present in filtered rows
    for (const [itemId, agg] of map.entries()) {
      const it = itemsMap.get(itemId);
      const unitPrice =
        agg.qty > 0.0001
          ? agg.totalValue / agg.qty
          : it?.actualAvgCost ?? 0;
      const variancePct =
        agg.stdCostSum > 0
          ? ((agg.actCostSum - agg.stdCostSum) / agg.stdCostSum) * 100
          : 0;
      const firstWh = Array.from(agg.warehouseIds)[0];

      result.push({
        itemId,
        sku: it?.sku || itemId,
        name: it?.name || itemId,
        category: it?.category || 'أصناف المخزون',
        unit: it?.unit || 'وحدة',
        qty: agg.qty,
        unitPrice,
        totalValue: agg.totalValue,
        shortageQty: agg.shortageQty,
        variancePct,
        warehouseCount: agg.warehouseIds.size,
        primaryWarehouseId: firstWh,
      });
    }

    // When viewing all warehouses, also show catalog items with 0 period count so all items appear
    if (selectedWarehouseId === 'all') {
      for (const it of items) {
        if (!map.has(it.id)) {
          result.push({
            itemId: it.id,
            sku: it.sku,
            name: it.name,
            category: it.category,
            unit: it.unit,
            qty: 0,
            unitPrice: it.actualAvgCost,
            totalValue: 0,
            shortageQty: 0,
            variancePct: 0,
            warehouseCount: 0,
          });
        }
      }
    }

    const q = search.trim().toLowerCase();
    const searched = q
      ? result.filter(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            b.sku.toLowerCase().includes(q) ||
            b.category.toLowerCase().includes(q)
        )
      : result;

    return searched.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'ar');
      if (sortBy === 'qty') return b.qty - a.qty;
      return b.totalValue - a.totalValue;
    });
  }, [rows, items, selectedWarehouseId, metric, sortBy, search]);

  const maxScale = useMemo(() => {
    return itemBars.reduce(
      (m, b) => Math.max(m, scaleBy === 'qty' ? b.qty : b.totalValue),
      1
    );
  }, [itemBars, scaleBy]);

  const totals = useMemo(() => {
    return itemBars.reduce(
      (acc, b) => {
        acc.totalQty += b.qty;
        acc.totalValue += b.totalValue;
        return acc;
      },
      { totalQty: 0, totalValue: 0 }
    );
  }, [itemBars]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-amber-600 shrink-0" />
            <h3 className="text-base font-bold text-slate-900">
              بار الأصناف بالكميات والأعداد والأسعار
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            يعرض كل بار الكمية (العدد) وسعر الوحدة والقيمة الإجمالية مباشرة بالأرقام
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {METRIC_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  metric === opt.id
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم الصنف أو الكود..."
              className="pr-8 pl-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>

          <select
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            aria-label="تصفية بار الأصناف حسب المخزن"
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="all">جميع المخازن (مجمّع)</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBasis)}
            aria-label="ترتيب البارات"
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="value">ترتيب: الأعلى سعراً وقيمة</option>
            <option value="qty">ترتيب: الأعلى عدداً وكمية</option>
            <option value="name">ترتيب: اسم الصنف</option>
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setScaleBy('value')}
            className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              scaleBy === 'value'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            طول البار حسب السعر
          </button>
          <button
            type="button"
            onClick={() => setScaleBy('qty')}
            className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              scaleBy === 'qty'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            طول البار حسب العدد
          </button>
        </div>
      </div>

      {/* Bars List */}
      {itemBars.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">
          لا توجد أصناف مطابقة لمعايير التصفية الحالية
        </div>
      ) : (
        <div className="space-y-3">
          {itemBars.map((bar) => {
            const metricVal = scaleBy === 'qty' ? bar.qty : bar.totalValue;
            const rawPct = maxScale > 0 ? (metricVal / maxScale) * 100 : 0;
            const barWidthPct = metricVal > 0 ? Math.max(4, Math.min(100, rawPct)) : 0;
            const hasShortage = bar.shortageQty > 0.001;

            const fillColor = hasShortage
              ? 'bg-amber-200/80'
              : 'bg-emerald-100/90';
            const bottomAccent = hasShortage
              ? 'bg-amber-600'
              : 'bg-slate-900 dark:bg-emerald-500';

            return (
              <div key={bar.itemId} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-slate-900 truncate">
                      {bar.name}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500">
                      {bar.sku}
                    </span>
                    <span className="text-slate-400 hidden sm:inline" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[11px] text-slate-500 hidden sm:inline">
                      {bar.category}
                    </span>
                  </div>

                  {onInspectWarehouse && bar.primaryWarehouseId && (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectWarehouse(
                          selectedWarehouseId !== 'all'
                            ? selectedWarehouseId
                            : bar.primaryWarehouseId!
                        )
                      }
                      className="text-[11px] font-semibold text-amber-700 hover:text-amber-800 inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>تعديل بالجرد</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Bar Track with Count & Price Directly ON the Bar */}
                <div className="relative min-h-11 w-full bg-slate-100 border border-slate-200 rounded-lg overflow-hidden flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
                  {/* Proportional Fill from Right (RTL) */}
                  <div
                    className={`absolute inset-y-0 right-0 transition-all duration-200 ${fillColor}`}
                    style={{ width: `${barWidthPct}%` }}
                  >
                    <div
                      className={`absolute bottom-0 inset-x-0 h-1 ${bottomAccent}`}
                    />
                  </div>

                  {/* Quantity / Count ON the Bar */}
                  <div className="relative z-10 flex items-center gap-2 text-xs sm:text-sm">
                    <span className="text-slate-700 font-medium">العدد:</span>
                    <span
                      className="font-mono-num tabular-nums font-bold text-slate-950"
                      dir="ltr"
                    >
                      {formatNumber(bar.qty, bar.qty % 1 === 0 ? 0 : 2)}
                    </span>
                    <span className="text-xs font-semibold text-slate-800">
                      {bar.unit}
                    </span>
                  </div>

                  {/* Unit Price & Total Value ON the Bar */}
                  <div className="relative z-10 flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="text-slate-700">
                      سعر الوحدة:{' '}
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
                      السعر الإجمالي:{' '}
                      <strong
                        className="font-mono-num tabular-nums text-sm text-slate-950"
                        dir="ltr"
                      >
                        {formatCurrency(bar.totalValue, currency)}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Footer Totals */}
      <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="text-slate-600">
          عدد الأصناف المعروضة:{' '}
          <strong className="font-mono-num tabular-nums text-slate-900">
            {itemBars.length}
          </strong>{' '}
          صنف · مجموع الكميات:{' '}
          <strong className="font-mono-num tabular-nums text-slate-900" dir="ltr">
            {formatNumber(totals.totalQty, 2)}
          </strong>
        </span>
        <span className="text-slate-700">
          إجمالي قيمة البارات المعروضة:{' '}
          <strong
            className="font-mono-num tabular-nums text-sm font-bold text-slate-950"
            dir="ltr"
          >
            {formatCurrency(totals.totalValue, currency)}
          </strong>
        </span>
      </div>
    </div>
  );
};
