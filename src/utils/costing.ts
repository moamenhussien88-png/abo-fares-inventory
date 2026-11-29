import {
  ComputedInventoryRow,
  ComputedRecipeSummary,
  InventoryCountRecord,
  InventoryItem,
  ItemCategory,
  RecipeBOM,
  VarianceReason,
  Warehouse,
  WarehouseType,
} from '../types';

export const ITEM_CATEGORIES: ItemCategory[] = [
  'لحوم ودواجن',
  'حبوب وبقوليات',
  'زيوت وطحينة',
  'بهارات وإضافات',
  'منتجات مصنعة',
  'تغليف ومستهلكات',
];

export const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  factory_raw: 'مخزن خامات المصنع',
  factory_finished: 'مخزن إنتاج المصنع التام',
  restaurant_branch: 'مخزن فرع مطعم',
};

export const VARIANCE_REASON_LABELS: Record<VarianceReason, string> = {
  none: 'مطابق بدون سبب',
  prep_waste: 'هدر تجهيز وتشفي',
  spoilage: 'تلف وانتهاء صلاحية',
  count_error: 'فرق / خطأ جرد سابق',
  unrecorded_issue: 'صرف تشغيل غير موثق',
  evaporation: 'تبخير وفقد وزن حراري',
};

export const PERIOD_OPTIONS = [
  { key: '2026-11', label: 'نوفمبر 2026' },
  { key: '2026-10', label: 'أكتوبر 2026' },
  { key: '2026-12', label: 'ديسمبر 2026' },
];

export function computeInventoryRow(
  record: InventoryCountRecord,
  item?: InventoryItem,
  warehouse?: Warehouse
): ComputedInventoryRow {
  const unitCost = record.unitCost;
  const stdCost = item?.standardCost ?? unitCost;

  const openingValue = record.openingQty * unitCost;
  const purchasesInValue = record.purchasesInQty * unitCost;
  const transfersOutValue = record.transfersOutQty * unitCost;

  const availableQty = record.openingQty + record.purchasesInQty;
  const bookEndingQty =
    record.openingQty +
    record.purchasesInQty -
    record.transfersOutQty -
    record.theoreticalUsageQty;
  const bookEndingValue = bookEndingQty * unitCost;

  const actualEndingValue = record.actualEndingQty * unitCost;

  // Shortage > 0 means physical stock is LESS than book stock (عجز)
  // Shortage < 0 means physical stock is MORE than book stock (فائض)
  const shortageQty = bookEndingQty - record.actualEndingQty;
  const shortageValue = shortageQty * unitCost;

  // Actual Consumption = Opening + In - Transfers Out - Actual Ending
  const actualUsageQty =
    record.openingQty +
    record.purchasesInQty -
    record.transfersOutQty -
    record.actualEndingQty;
  const actualUsageCost = actualUsageQty * unitCost;

  const theoreticalUsageCost = record.theoreticalUsageQty * stdCost;
  const usageVarianceQty = actualUsageQty - record.theoreticalUsageQty;
  const totalCostVariance = actualUsageCost - theoreticalUsageCost;

  const variancePct =
    theoreticalUsageCost > 0
      ? (totalCostVariance / theoreticalUsageCost) * 100
      : totalCostVariance !== 0
      ? 100
      : 0;

  let statusFlag: ComputedInventoryRow['statusFlag'] = 'ok';
  if (shortageQty > 0.001 && (variancePct > 3 || shortageValue >= 500)) {
    statusFlag = 'critical';
  } else if (shortageQty > 0.001 || variancePct > 1.5) {
    statusFlag = 'warning';
  } else if (shortageQty < -0.001) {
    statusFlag = 'surplus';
  }

  return {
    record,
    item,
    warehouse,
    openingValue,
    purchasesInValue,
    transfersOutValue,
    availableQty,
    bookEndingQty,
    bookEndingValue,
    actualEndingValue,
    shortageQty,
    shortageValue,
    actualUsageQty,
    actualUsageCost,
    theoreticalUsageCost,
    usageVarianceQty,
    totalCostVariance,
    variancePct,
    statusFlag,
  };
}

export function computeRecipeCost(
  recipe: RecipeBOM,
  itemsMap: Map<string, InventoryItem>
): ComputedRecipeSummary {
  const ingredientsCost = recipe.ingredients.reduce((sum, ing) => {
    const liveItem = itemsMap.get(ing.itemId);
    const effectiveUnitCost = liveItem ? liveItem.actualAvgCost : ing.unitCost;
    return sum + ing.qty * effectiveUnitCost;
  }, 0);

  const safeWastePct = Math.max(0, Number(recipe.wastePct) || 0);
  const wasteCost = ingredientsCost * (safeWastePct / 100);
  const manufacturingCost =
    Math.max(0, Number(recipe.directLaborCost) || 0) +
    Math.max(0, Number(recipe.overheadCost) || 0);
  const packagingCost = Math.max(0, Number(recipe.packagingCost) || 0);

  const totalBatchCost =
    ingredientsCost + wasteCost + manufacturingCost + packagingCost;
  const unitCost =
    recipe.batchYieldQty > 0 ? totalBatchCost / recipe.batchYieldQty : 0;

  const foodCostPct =
    recipe.sellingPrice > 0 ? (unitCost / recipe.sellingPrice) * 100 : 0;
  const grossMarginValue =
    recipe.sellingPrice > 0 ? recipe.sellingPrice - unitCost : 0;
  const grossMarginPct =
    recipe.sellingPrice > 0
      ? (grossMarginValue / recipe.sellingPrice) * 100
      : 0;

  return {
    recipe,
    ingredientsCost,
    wasteCost,
    manufacturingCost,
    packagingCost,
    totalBatchCost,
    unitCost,
    foodCostPct,
    grossMarginValue,
    grossMarginPct,
  };
}

export function computeOfferMetrics(input: {
  offerPrice: number;
  linesCostSum: number;
  extraWastePct: number;
  extraManufacturingCost: number;
  extraPackagingCost: number;
}) {
  const safeOfferPrice = Math.max(0, Number(input.offerPrice) || 0);
  const safeLinesSum = Math.max(0, Number(input.linesCostSum) || 0);
  const safeExtraWastePct = Math.max(0, Number(input.extraWastePct) || 0);
  const safeExtraMfg = Math.max(0, Number(input.extraManufacturingCost) || 0);
  const safeExtraPkg = Math.max(0, Number(input.extraPackagingCost) || 0);

  const extraWasteCost = Number(
    (safeLinesSum * (safeExtraWastePct / 100)).toFixed(2)
  );
  const totalCost = Number(
    (safeLinesSum + extraWasteCost + safeExtraMfg + safeExtraPkg).toFixed(2)
  );
  const netProfit = Number((safeOfferPrice - totalCost).toFixed(2));
  const costPct =
    safeOfferPrice > 0
      ? Number(((totalCost / safeOfferPrice) * 100).toFixed(2))
      : 0;
  const isLoss =
    safeOfferPrice <= 0 || netProfit < 0 || totalCost >= safeOfferPrice;

  return {
    extraWasteCost,
    totalCost,
    costPct,
    netProfit,
    isLoss,
    breakEvenPrice: totalCost,
  };
}

export function formatNumber(val: number, decimals = 2): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(val) ? val : 0);
}

export function formatCurrency(val: number, currency = 'ج.م'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(val) ? val : 0);
  return `${formatted} ${currency}`;
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join(
      '\n'
    );
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
