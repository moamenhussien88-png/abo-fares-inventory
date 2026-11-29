import {
  BranchAdditionType,
  BranchOrderRecord,
  BranchOrderStatus,
  BranchStockAddition,
  BranchStocktakeFrequency,
  BranchStocktakeRecord,
  ComputedInventoryRow,
  InventoryItem,
  ItemCategory,
  ItemKind,
  OverloadEntry,
  ProductOfferRecord,
  ProductionBatch,
  PurchaseInvoiceRecord,
  RecipeBOM,
  VarianceReason,
  Warehouse,
  WarehouseTransfer,
} from '../types';
import {
  computeRecipeCost,
  PERIOD_OPTIONS,
  VARIANCE_REASON_LABELS,
  WAREHOUSE_TYPE_LABELS,
} from './costing';

const FREQUENCY_LABELS: Record<BranchStocktakeFrequency, string> = {
  daily: 'جرد يومي',
  weekly: 'جرد أسبوعي',
  monthly: 'جرد شهري',
};

const ORDER_STATUS_LABELS: Record<BranchOrderStatus, string> = {
  pending: 'بانتظار الصرف من المصنع',
  dispatched: 'تم الصرف — بانتظار الاستلام',
  received: 'تم الاستلام مطابق',
  shortage_reported: 'تم الاستلام مع نواقص / فروقات',
};

const ADDITION_TYPE_LABELS: Record<BranchAdditionType, string> = {
  external_purchase: 'شراء من برا للمطعم',
  order_surplus: 'زيادة من الطلبية احتاجها الفرع',
  stocktake_new_item: 'صنف جديد مضاف للجرد',
};

const OVERLOAD_CATEGORY_LABELS: Record<OverloadEntry['category'], string> = {
  material_excess: 'زيادة استهلاك خامات',
  labor_overtime: 'أوفر تايم عمالة',
  utilities_energy: 'كهرباء وغاز وتبريد',
  maintenance_emergency: 'صيانة طارئة',
  logistics_extra: 'نقل ولوجستيات إضافية',
};

type CellValue = string | number | boolean | null | undefined;

interface WorksheetRow {
  cells: CellValue[];
  kind?: 'title' | 'subtitle' | 'header' | 'total' | 'data';
}

interface WorksheetInput {
  name: string;
  rows: WorksheetRow[];
}

// ---------------------------------------------------------------------------
// Minimal Zero-Dependency OOXML (.xlsx) Builder (ZIP Store + CRC32 + UTF-8)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
}

function writeU32(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
  buf[offset + 3] = (val >>> 24) & 0xff;
}

function buildZipStore(entries: { path: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const data = entry.data;
    const crc = crc32(data);

    // Local file header (30 bytes + filename)
    const local = new Uint8Array(30 + nameBytes.length);
    writeU32(local, 0, 0x04034b50); // signature
    writeU16(local, 4, 20); // version needed
    writeU16(local, 6, 0x0800); // UTF-8 filename flag
    writeU16(local, 8, 0); // method 0 (STORE)
    writeU16(local, 10, dosTime);
    writeU16(local, 12, dosDate);
    writeU32(local, 14, crc);
    writeU32(local, 18, data.length);
    writeU32(local, 22, data.length);
    writeU16(local, 26, nameBytes.length);
    writeU16(local, 28, 0);
    local.set(nameBytes, 30);

    localParts.push(local, data);

    // Central directory header (46 bytes + filename)
    const central = new Uint8Array(46 + nameBytes.length);
    writeU32(central, 0, 0x02014b50);
    writeU16(central, 4, 20);
    writeU16(central, 6, 20);
    writeU16(central, 8, 0x0800);
    writeU16(central, 10, 0);
    writeU16(central, 12, dosTime);
    writeU16(central, 14, dosDate);
    writeU32(central, 16, crc);
    writeU32(central, 20, data.length);
    writeU32(central, 24, data.length);
    writeU16(central, 28, nameBytes.length);
    writeU16(central, 30, 0);
    writeU16(central, 32, 0);
    writeU16(central, 34, 0);
    writeU16(central, 36, 0);
    writeU32(central, 38, 0);
    writeU32(central, 42, offset);
    central.set(nameBytes, 46);

    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 4, 0);
  writeU16(eocd, 6, 0);
  writeU16(eocd, 8, entries.length);
  writeU16(eocd, 10, entries.length);
  writeU32(eocd, 12, centralSize);
  writeU32(eocd, 16, offset);
  writeU16(eocd, 20, 0);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

function escapeXml(raw: string): string {
  // Strip XML-illegal control characters
  const cleaned = raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string, fallbackIdx: number): string {
  const cleaned = raw
    .replace(/[\\/*?:\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const clipped = cleaned.slice(0, 31).trim();
  return clipped || `Sheet${fallbackIdx}`;
}

function columnLetters(colIndexZeroBased: number): string {
  let n = colIndexZeroBased + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0.##"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="3" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;
}

function buildWorksheetXml(sheet: WorksheetInput): string {
  const maxCols = sheet.rows.reduce((m, r) => Math.max(m, r.cells.length), 1);
  const colWidths = new Array<number>(maxCols).fill(14);

  for (const row of sheet.rows) {
    if (row.kind === 'title' || row.kind === 'subtitle') continue;
    row.cells.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      const estimated = Math.min(48, Math.max(12, len + 5));
      if (estimated > colWidths[idx]) colWidths[idx] = estimated;
    });
  }

  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const rowsXml = sheet.rows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1;
      const heightAttr =
        row.kind === 'title'
          ? ' ht="28" customHeight="1"'
          : row.kind === 'header'
          ? ' ht="24" customHeight="1"'
          : '';

      if (row.cells.length === 0) {
        return `<row r="${rNum}"/>`;
      }

      const cellsXml = row.cells
        .map((val, colIdx) => {
          const ref = `${columnLetters(colIdx)}${rNum}`;
          const isNumber = typeof val === 'number' && Number.isFinite(val);

          let styleId = 6; // wrapped bordered text
          if (row.kind === 'title') styleId = 1;
          else if (row.kind === 'subtitle') styleId = 2;
          else if (row.kind === 'header') styleId = 3;
          else if (row.kind === 'total') styleId = 4;
          else if (isNumber) styleId = 5;

          if (val === null || val === undefined || val === '') {
            return `<c r="${ref}" s="${styleId}"/>`;
          }

          if (isNumber) {
            const rounded = Math.round(val * 1000) / 1000;
            return `<c r="${ref}" s="${styleId}" t="n"><v>${rounded}</v></c>`;
          }

          return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t>${escapeXml(
            String(val)
          )}</t></is></c>`;
        })
        .join('');

      return `<row r="${rNum}"${heightAttr}>${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView rightToLeft="1" workbookViewId="0"/>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

function downloadWorkbookXlsx(filename: string, sheets: WorksheetInput[]): void {
  const encoder = new TextEncoder();
  const uniqueNames = new Set<string>();
  const normalizedSheets = sheets.map((s, idx) => {
    let name = sanitizeSheetName(s.name, idx + 1);
    while (uniqueNames.has(name)) {
      name = `${name.slice(0, 28)} ${idx + 1}`;
    }
    uniqueNames.add(name);
    return { ...s, name };
  });

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${normalizedSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${normalizedSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews>
    <workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/>
  </bookViews>
  <sheets>
    ${normalizedSheets
      .map(
        (s, i) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join('\n    ')}
  </sheets>
</workbook>`;

  const zipEntries: { path: string; data: Uint8Array }[] = [
    { path: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { path: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { path: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { path: 'xl/styles.xml', data: encoder.encode(buildStylesXml()) },
    ...normalizedSheets.map((s, i) => ({
      path: `xl/worksheets/sheet${i + 1}.xml`,
      data: encoder.encode(buildWorksheetXml(s)),
    })),
  ];

  const zipBytes = buildZipStore(zipEntries);
  const blob = new Blob([zipBytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Abu Fares Al-Souri Multi-Sheet Factory Excel Report Exporter
// ---------------------------------------------------------------------------

export interface FactoryExcelReportInput {
  periodKey: string;
  currency: string;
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
}

export function exportFactoryExcelReport({
  periodKey,
  currency,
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
}: FactoryExcelReportInput): void {
  const periodLabel =
    PERIOD_OPTIONS.find((p) => p.key === periodKey)?.label || periodKey;
  const exportDate = new Date().toLocaleDateString('ar-EG');

  const whMap = new Map(warehouses.map((w) => [w.id, w]));
  const itemsMap = new Map(items.map((i) => [i.id, i]));

  // Totals across all rows
  const totals = rows.reduce(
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

  // Overload calculations (same logic as OverloadView)
  const autoOverloadRows = rows
    .filter((r) => r.usageVarianceQty > 0.001)
    .map((r) => ({
      title: `زيادة صرف: ${r.item?.name || r.record.itemId}`,
      source: 'تلقائي من الجرد',
      category: 'زيادة استهلاك خامات',
      warehouse: r.warehouse?.name || r.record.warehouseId,
      qty: r.usageVarianceQty,
      unit: r.item?.unit || 'وحدة',
      unitPrice: r.record.unitCost,
      totalCost: Math.max(0, r.totalCostVariance),
      date: periodKey,
      status: r.record.status === 'audited' ? 'معتمد' : 'مفتوح',
      notes: r.record.notes || '',
    }));

  const manualOverloadRows = overloadEntries
    .filter((e) => e.periodKey === periodKey)
    .map((e) => ({
      title: e.title,
      source: 'تحميل تشغيلي مضاف',
      category: OVERLOAD_CATEGORY_LABELS[e.category],
      warehouse: whMap.get(e.warehouseId)?.name || e.warehouseId,
      qty: e.quantity,
      unit: e.unit,
      unitPrice: e.unitPrice,
      totalCost: e.totalCost,
      date: e.entryDate,
      status: e.status === 'approved' ? 'معتمد' : 'قيد المراجعة',
      notes: e.notes || '',
    }));

  const allOverloadRows = [...autoOverloadRows, ...manualOverloadRows];
  const totalOverloadCost = allOverloadRows.reduce((s, o) => s + o.totalCost, 0);

  // Sheet 1: Executive Summary
  const summarySheet: WorksheetInput = {
    name: 'الملخص التنفيذي',
    rows: [
      {
        kind: 'title',
        cells: [`تقرير التكاليف والمخازن — مصنع ومطاعم أبو فارس السوري`],
      },
      {
        kind: 'subtitle',
        cells: [
          `الفترة: ${periodLabel}`,
          `العملة: ${currency}`,
          `تاريخ الاستخراج: ${exportDate}`,
          `عدد المخازن: ${warehouses.length}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: ['البند المالي الإجمالي', `القيمة (${currency})`, 'ملاحظة'],
      },
      { kind: 'data', cells: ['إجمالي رصيد أول المدة', totals.opening, 'قيمة افتتاح الفترة'] },
      { kind: 'data', cells: ['إجمالي المشتريات والوارد', totals.purchases, 'الوارد المسجل للمخازن'] },
      { kind: 'data', cells: ['إجمالي التحويلات الصادرة', totals.transfersOut, 'المنصرف بين المخازن'] },
      { kind: 'data', cells: ['إجمالي جرد آخر المدة الفعلي', totals.ending, 'الجرد المادي المعتمد والمفتوح'] },
      { kind: 'data', cells: ['التكلفة الفعلية للاستهلاك والتصنيع', totals.actualCost, 'أول المدة + الوارد - الصادر - آخر المدة'] },
      { kind: 'data', cells: ['التكلفة المعيارية المحسوبة', totals.stdCost, 'الاستهلاك المعياري المقدر'] },
      { kind: 'data', cells: ['صافي العجوزات المخزنية', totals.shortage, 'الفرق عن الرصيد الدفتري'] },
      { kind: 'data', cells: ['إجمالي الانحراف (فعلي - معياري)', totals.variance, 'فرق التكلفة الإجمالي'] },
      { kind: 'total', cells: ['إجمالي تكلفة الأوفرلود للفترة', totalOverloadCost, `${allOverloadRows.length} بند أوفرلود`] },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'المخزن / الفرع',
          'النوع',
          'عدد الأصناف',
          `أول المدة (${currency})`,
          `الوارد (${currency})`,
          `الصادر (${currency})`,
          `جرد آخر المدة (${currency})`,
          `العجز / الفائض (${currency})`,
          `التكلفة الفعلية (${currency})`,
        ],
      },
      ...warehouses.map((w) => {
        const wRows = rows.filter((r) => r.record.warehouseId === w.id);
        return {
          kind: 'data' as const,
          cells: [
            w.name,
            WAREHOUSE_TYPE_LABELS[w.type],
            wRows.length,
            wRows.reduce((s, r) => s + r.openingValue, 0),
            wRows.reduce((s, r) => s + r.purchasesInValue, 0),
            wRows.reduce((s, r) => s + r.transfersOutValue, 0),
            wRows.reduce((s, r) => s + r.actualEndingValue, 0),
            wRows.reduce((s, r) => s + r.shortageValue, 0),
            wRows.reduce((s, r) => s + r.actualUsageCost, 0),
          ],
        };
      }),
    ],
  };

  // Sheet 2: Stocktaking & Variances
  const stocktakingSheet: WorksheetInput = {
    name: 'الجرد والعجوزات',
    rows: [
      {
        kind: 'title',
        cells: [`تفاصيل الجرد الفعلي والعجوزات والانحرافات — ${periodLabel}`],
      },
      {
        kind: 'subtitle',
        cells: [`العملة: ${currency}`, `تاريخ الاستخراج: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'كود الصنف',
          'اسم الصنف',
          'التصنيف',
          'المخزن / الفرع',
          'الوحدة',
          `تكلفة الوحدة (${currency})`,
          'أول المدة',
          'الوارد',
          'التحويلات الصادرة',
          'الاستهلاك المعياري',
          'الرصيد الدفتري',
          'الجرد الفعلي',
          'كمية العجز/الفائض',
          `قيمة العجز (${currency})`,
          'الاستهلاك الفعلي',
          `التكلفة الفعلية (${currency})`,
          `الانحراف المالي (${currency})`,
          'نسبة الانحراف %',
          'السبب التشغيلي',
          'الحالة',
          'الملاحظات',
        ],
      },
      ...rows.map((r) => ({
        kind: 'data' as const,
        cells: [
          r.item?.sku || '',
          r.item?.name || r.record.itemId,
          r.item?.category || '',
          r.warehouse?.name || r.record.warehouseId,
          r.item?.unit || 'وحدة',
          r.record.unitCost,
          r.record.openingQty,
          r.record.purchasesInQty,
          r.record.transfersOutQty,
          r.record.theoreticalUsageQty,
          r.bookEndingQty,
          r.record.actualEndingQty,
          r.shortageQty,
          r.shortageValue,
          r.actualUsageQty,
          r.actualUsageCost,
          r.totalCostVariance,
          r.variancePct,
          VARIANCE_REASON_LABELS[r.record.varianceReason],
          r.record.status === 'audited' ? 'معتمد ومغلق' : 'مفتوح',
          r.record.notes || '',
        ],
      })),
      {
        kind: 'total',
        cells: [
          'الإجمالي',
          `${rows.length} بند`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          rows.reduce((s, r) => s + r.shortageQty, 0),
          totals.shortage,
          '',
          totals.actualCost,
          totals.variance,
          '',
          '',
          '',
          '',
        ],
      },
    ],
  };

  // Sheet 3: Overload
  const overloadSheet: WorksheetInput = {
    name: 'الأوفرلود',
    rows: [
      {
        kind: 'title',
        cells: [`تقرير الأوفرلود والتحميل الزائد — ${periodLabel}`],
      },
      {
        kind: 'subtitle',
        cells: [`العملة: ${currency}`, `تاريخ الاستخراج: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'البيان',
          'المصدر',
          'التصنيف',
          'المخزن / الفرع',
          'الكمية / العدد',
          'الوحدة',
          `سعر الوحدة (${currency})`,
          `التكلفة الإضافية (${currency})`,
          'التاريخ',
          'الحالة',
          'ملاحظات',
        ],
      },
      ...allOverloadRows.map((o) => ({
        kind: 'data' as const,
        cells: [
          o.title,
          o.source,
          o.category,
          o.warehouse,
          o.qty,
          o.unit,
          o.unitPrice,
          o.totalCost,
          o.date,
          o.status,
          o.notes,
        ],
      })),
      {
        kind: 'total',
        cells: ['الإجمالي', `${allOverloadRows.length} بند`, '', '', '', '', '', totalOverloadCost, '', '', ''],
      },
    ],
  };

  // Sheet 4: Recipes & Costing
  const recipeSummaries = recipes.map((r) => computeRecipeCost(r, itemsMap));
  const recipesSheet: WorksheetInput = {
    name: 'الوصفات والتكاليف',
    rows: [
      {
        kind: 'title',
        cells: [`بطاقات التكلفة والوصفات (خامات + هدر + تصنيع + باكدينج) — ${periodLabel}`],
      },
      {
        kind: 'subtitle',
        cells: [`العملة: ${currency}`, `تاريخ الاستخراج: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'كود الوصفة',
          'المنتج / الطبق',
          'النطاق',
          'كمية الناتج',
          'الوحدة',
          `تكلفة الخامات (${currency})`,
          'نسبة الهدر %',
          `تكلفة الهدر (${currency})`,
          `التصنيع والتشغيل (${currency})`,
          `الباكدينج والتغليف (${currency})`,
          `إجمالي التشغيلة (${currency})`,
          `تكلفة الوحدة (${currency})`,
          `سعر البيع (${currency})`,
          `هامش الربح (${currency})`,
          'نسبة التكلفة %',
        ],
      },
      ...recipeSummaries.map((c) => ({
        kind: 'data' as const,
        cells: [
          c.recipe.code,
          c.recipe.name,
          c.recipe.scope === 'factory_bom' ? 'تصنيع مصنع' : 'وجبة مطعم',
          c.recipe.batchYieldQty,
          c.recipe.yieldUnit,
          c.ingredientsCost,
          c.recipe.wastePct ?? 0,
          c.wasteCost,
          c.manufacturingCost,
          c.packagingCost,
          c.totalBatchCost,
          c.unitCost,
          c.recipe.sellingPrice,
          c.grossMarginValue,
          c.foodCostPct,
        ],
      })),
    ],
  };

  // Sheet 5: Transfers & Batches
  const transfersSheet: WorksheetInput = {
    name: 'التحويلات والتشغيلات',
    rows: [
      {
        kind: 'title',
        cells: [`أذون التحويل بين المخازن وتشغيلات الإنتاج — ${periodLabel}`],
      },
      {
        kind: 'subtitle',
        cells: [`العملة: ${currency}`, `تاريخ الاستخراج: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'رقم الإذن',
          'التاريخ',
          'من مخزن',
          'إلى مخزن',
          'الصنف',
          'الكمية',
          'الوحدة',
          `التكلفة (${currency})`,
          `القيمة الإجمالية (${currency})`,
          'الحالة',
          'ملاحظات',
        ],
      },
      ...transfers.map((t) => {
        const it = itemsMap.get(t.itemId);
        return {
          kind: 'data' as const,
          cells: [
            t.referenceNo,
            t.transferDate,
            whMap.get(t.fromWarehouseId)?.name || t.fromWarehouseId,
            whMap.get(t.toWarehouseId)?.name || t.toWarehouseId,
            it?.name || t.itemId,
            t.quantity,
            it?.unit || 'وحدة',
            t.unitCost,
            t.quantity * t.unitCost,
            t.status === 'completed'
              ? 'مكتمل'
              : t.status === 'cancelled'
              ? 'ملغى'
              : 'قيد التوصيل',
            t.notes || '',
          ],
        };
      }),
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'كود التشغيلة',
          'التاريخ',
          'الوصفة',
          'الكمية المخططة',
          'الناتج الفعلي',
          `التكلفة المعيارية (${currency})`,
          `التكلفة الفعلية (${currency})`,
          `الفرق (${currency})`,
          'الحالة',
          'ملاحظات',
        ],
      },
      ...batches.map((b) => {
        const actTotal = b.actualMaterialCost + b.actualLaborOverhead;
        return {
          kind: 'data' as const,
          cells: [
            b.batchCode,
            b.batchDate,
            b.recipeName,
            b.plannedQty,
            b.actualYieldQty,
            b.standardBatchCost,
            actTotal,
            actTotal - b.standardBatchCost,
            b.status === 'completed' ? 'مكتملة' : 'قيد التشغيل',
            b.notes || '',
          ],
        };
      }),
    ],
  };

  // Sheet 6: Branch Manager Daily / Weekly / Monthly Stocktakes
  const branchStocktakesSheet: WorksheetInput = {
    name: 'جرد مديري الفروع',
    rows: [
      {
        kind: 'title',
        cells: [`كشوف الجرد اليومي والأسبوعي والشهري المرفوعة من مديري الفروع`],
      },
      {
        kind: 'subtitle',
        cells: [
          `إجمالي الكشوف: ${branchStocktakes.length}`,
          `تاريخ الاستخراج: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'الفرع / المطعم',
          'نوع الجرد',
          'التاريخ',
          'العنوان',
          'مدير الفرع',
          'الصنف',
          'الوحدة',
          'الكمية المجردة',
          'الوارد المستلم',
          'المنصرف / الهالك',
          'السبب',
          'الحالة',
          'ملاحظات',
        ],
      },
      ...branchStocktakes.flatMap((sheet) =>
        sheet.entries.map((entry) => {
          const it = itemsMap.get(entry.itemId);
          return {
            kind: 'data' as const,
            cells: [
              whMap.get(sheet.warehouseId)?.name || sheet.warehouseId,
              FREQUENCY_LABELS[sheet.frequency],
              sheet.countDate,
              sheet.title,
              sheet.submittedByName,
              it?.name || entry.itemId,
              it?.unit || 'وحدة',
              entry.countedQty,
              entry.purchasesInQty,
              entry.wasteOrOutQty,
              VARIANCE_REASON_LABELS[entry.varianceReason],
              sheet.status === 'reviewed' ? 'تمت المراجعة' : 'مرفوع للإدارة',
              entry.notes || sheet.notes || '',
            ],
          };
        })
      ),
    ],
  };

  // Sheet 7: Branch Factory Orders & Shortages
  const branchOrdersSheet: WorksheetInput = {
    name: 'طلبيات الفروع والنواقص',
    rows: [
      {
        kind: 'title',
        cells: [`طلبيات الفروع من المصنع ومطابقة الاستلام والنواقص`],
      },
      {
        kind: 'subtitle',
        cells: [
          `إجمالي الطلبيات: ${branchOrders.length}`,
          `تاريخ الاستخراج: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'رقم الطلبية',
          'الفرع / المطعم',
          'تاريخ الطلب',
          'مقدم الطلب',
          'الحالة',
          'الصنف',
          'الوحدة',
          'المتوفر بالفرع وقت الطلب',
          'المطلوب من المصنع',
          'المصروف من المصنع',
          'المستلم فعلياً بالفرع',
          'الفرق عن المطلوب',
          'الفرق عن المصروف',
          'ملاحظات',
        ],
      },
      ...branchOrders.flatMap((ord) =>
        ord.lines.map((line) => {
          const it = itemsMap.get(line.itemId);
          const diffReq =
            ord.status === 'received' || ord.status === 'shortage_reported'
              ? line.receivedQty - line.requestedQty
              : 0;
          const diffDisp =
            ord.status === 'received' || ord.status === 'shortage_reported'
              ? line.receivedQty - line.dispatchedQty
              : 0;
          return {
            kind: 'data' as const,
            cells: [
              ord.orderNo,
              whMap.get(ord.warehouseId)?.name || ord.warehouseId,
              ord.orderDate,
              ord.requestedByName,
              ORDER_STATUS_LABELS[ord.status],
              it?.name || line.itemId,
              it?.unit || 'وحدة',
              line.branchOnHandQty,
              line.requestedQty,
              line.dispatchedQty,
              line.receivedQty,
              diffReq,
              diffDisp,
              line.notes || ord.notes || '',
            ],
          };
        })
      ),
    ],
  };

  // Sheet 8: Branch External Purchases, Surplus & Added Items
  const branchAdditionsSheet: WorksheetInput = {
    name: 'مشتريات وإضافات الفروع',
    rows: [
      {
        kind: 'title',
        cells: [`مشتريات الفروع الخارجية وزيادات الطلبيات والأصناف المضافة`],
      },
      {
        kind: 'subtitle',
        cells: [
          `إجمالي السجلات: ${branchAdditions.length}`,
          `تاريخ الاستخراج: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'التاريخ',
          'الفرع / المطعم',
          'نوع الإضافة',
          'الصنف',
          'الوحدة',
          'الكمية',
          'المصدر / الملاحظة',
          'أضافها',
          'الحالة',
        ],
      },
      ...branchAdditions.map((add) => {
        const it = itemsMap.get(add.itemId);
        return {
          kind: 'data' as const,
          cells: [
            add.additionDate,
            whMap.get(add.warehouseId)?.name || add.warehouseId,
            ADDITION_TYPE_LABELS[add.type],
            it?.name || add.itemId,
            it?.unit || 'وحدة',
            add.quantity,
            add.sourceNote || add.notes || '',
            add.submittedByName,
            add.status === 'reviewed' ? 'تمت المراجعة' : 'مسجل من الفرع',
          ],
        };
      }),
    ],
  };

  // Sheet 9: Purchases & Cost-vs-Selling Analysis
  const purchasesSheet: WorksheetInput = {
    name: 'المشتريات وتكلفة البيع',
    rows: [
      {
        kind: 'title',
        cells: [`سجل فواتير المشتريات وتحليل الشراء مقابل البيع والتكلفة — ${periodLabel}`],
      },
      {
        kind: 'subtitle',
        cells: [
          `إجمالي الفواتير: ${purchases.length}`,
          `العملة: ${currency}`,
          `تاريخ الاستخراج: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'رقم الفاتورة',
          'التاريخ',
          'المخزن / الفرع',
          'المصدر',
          'المورد',
          'الصنف',
          'الكمية',
          'الوحدة',
          `سعر شراء الوحدة (${currency})`,
          `مصاريف إضافية (${currency})`,
          `إجمالي تكلفة الشراء (${currency})`,
          `تكلفة الوحدة عليا (${currency})`,
          `سعر بيع الوحدة (${currency})`,
          `إجمالي قيمة البيع (${currency})`,
          'نسبة التكلفة عليا %',
          `صافي الهامش (${currency})`,
          'الحالة',
          'ملاحظات',
        ],
      },
      ...purchases.map((p) => {
        const it = itemsMap.get(p.itemId);
        return {
          kind: 'data' as const,
          cells: [
            p.invoiceNo,
            p.purchaseDate,
            whMap.get(p.warehouseId)?.name || p.warehouseId,
            p.sourceType === 'branch_purchase' ? 'فاتورة مرفوعة من الفرع' : 'مشتريات الإدارة',
            p.supplierName || '',
            it?.name || p.itemId,
            p.quantity,
            it?.unit || 'وحدة',
            p.purchaseUnitPrice,
            p.extraExpenses,
            p.totalPurchaseCost,
            p.effectiveUnitCost,
            p.sellingUnitPrice,
            p.totalSellingValue,
            p.sellingUnitPrice > 0 ? p.costPct : 0,
            p.sellingUnitPrice > 0 ? p.netMarginValue : 0,
            p.status === 'approved' ? 'معتمدة' : 'بانتظار المراجعة',
            p.notes || '',
          ],
        };
      }),
      {
        kind: 'total',
        cells: [
          'الإجمالي',
          `${purchases.length} فاتورة`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          purchases.reduce((s, p) => s + p.totalPurchaseCost, 0),
          '',
          '',
          purchases.reduce((s, p) => s + p.totalSellingValue, 0),
          '',
          purchases.reduce(
            (s, p) => (p.sellingUnitPrice > 0 ? s + p.netMarginValue : s),
            0
          ),
          '',
          '',
        ],
      },
    ],
  };

  // Sheet 10: Product Offers & Profitability
  const offersSheet: WorksheetInput = {
    name: 'العروض وتكلفة المنتجات',
    rows: [
      {
        kind: 'title',
        cells: [`دراسة تكلفة العروض الترويجية ونسبة التكلفة والربحية — ${periodLabel}`],
      },
      {
        kind: 'subtitle',
        cells: [
          `عدد العروض: ${productOffers.length}`,
          `العملة: ${currency}`,
          `تاريخ الاستخراج: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'اسم العرض',
          'النوع',
          'المكونات',
          `السعر قبل العرض (${currency})`,
          `سعر العرض (${currency})`,
          'هدر إضافي %',
          `تكلفة الهدر الإضافي (${currency})`,
          `تصنيع إضافي (${currency})`,
          `باكدينج إضافي (${currency})`,
          `إجمالي التكلفة عليا (${currency})`,
          'نسبة التكلفة %',
          `صافي الربح / الخسارة (${currency})`,
          'قرار التسعير',
          'ملاحظات',
        ],
      },
      ...productOffers.map((off) => ({
        kind: 'data' as const,
        cells: [
          off.name,
          off.offerType === 'single' ? 'عرض منتج مفرد' : 'عرض مجمع (كومبو)',
          off.lines.map((l) => `${l.name} × ${l.qty}`).join(' + '),
          off.regularPrice,
          off.offerPrice,
          off.extraWastePct,
          off.extraWasteCost,
          off.extraManufacturingCost,
          off.extraPackagingCost,
          off.totalCost,
          off.costPct,
          off.netProfit,
          off.isLoss ? 'مرفوض — يحقق خسارة' : 'مربح ومناسب للتشغيل',
          off.notes || '',
        ],
      })),
    ],
  };

  downloadWorkbookXlsx(`abufares_report_${periodKey}.xlsx`, [
    summarySheet,
    stocktakingSheet,
    overloadSheet,
    recipesSheet,
    transfersSheet,
    branchStocktakesSheet,
    branchOrdersSheet,
    branchAdditionsSheet,
    purchasesSheet,
    offersSheet,
  ]);
}

export function exportPurchasesExcel({
  periodKey,
  currency,
  warehouses,
  items,
  purchases,
}: {
  periodKey: string;
  currency: string;
  warehouses: Warehouse[];
  items: InventoryItem[];
  purchases: PurchaseInvoiceRecord[];
}): void {
  const whMap = new Map(warehouses.map((w) => [w.id, w.name]));
  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const exportDate = new Date().toLocaleDateString('ar-EG');

  // Build per-item supplier/price comparison rows
  const byItem = new Map<string, PurchaseInvoiceRecord[]>();
  for (const p of purchases) {
    const arr = byItem.get(p.itemId) || [];
    arr.push(p);
    byItem.set(p.itemId, arr);
  }

  const comparisonRows: WorksheetRow[] = [];
  for (const [itemId, list] of byItem.entries()) {
    const it = itemsMap.get(itemId);
    const sorted = [...list].sort(
      (a, b) => a.effectiveUnitCost - b.effectiveUnitCost
    );
    const lowest = sorted[0];
    const highest = sorted[sorted.length - 1];
    const avgCost =
      list.reduce((s, x) => s + x.effectiveUnitCost, 0) / Math.max(1, list.length);
    const spreadPct =
      lowest.effectiveUnitCost > 0
        ? ((highest.effectiveUnitCost - lowest.effectiveUnitCost) /
            lowest.effectiveUnitCost) *
          100
        : 0;
    comparisonRows.push({
      kind: 'data',
      cells: [
        it?.name || itemId,
        it?.unit || 'وحدة',
        list.length,
        lowest.effectiveUnitCost,
        lowest.supplierName || 'غير محدد',
        highest.effectiveUnitCost,
        highest.supplierName || 'غير محدد',
        Number(avgCost.toFixed(2)),
        Number(spreadPct.toFixed(2)),
      ],
    });
  }

  const invoicesSheet: WorksheetInput = {
    name: 'سجل فواتير المشتريات',
    rows: [
      {
        kind: 'title',
        cells: [`سجل فواتير المشتريات وتحليل التكلفة والبيع — ${periodKey}`],
      },
      {
        kind: 'subtitle',
        cells: [
          `عدد الفواتير: ${purchases.length}`,
          `العملة: ${currency}`,
          `تاريخ الاستخراج: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'رقم الفاتورة',
          'التاريخ',
          'المخزن / الفرع',
          'المصدر',
          'رفعها',
          'المورد',
          'الصنف',
          'الكمية',
          'الوحدة',
          `سعر شراء الوحدة (${currency})`,
          `مصاريف إضافية (${currency})`,
          `إجمالي الشراء (${currency})`,
          `تكلفة الوحدة عليا (${currency})`,
          `سعر البيع (${currency})`,
          'نسبة التكلفة %',
          `صافي الهامش (${currency})`,
          'الحالة',
          'مرفق صورة',
          'ملاحظات',
        ],
      },
      ...purchases.map((p) => {
        const it = itemsMap.get(p.itemId);
        return {
          kind: 'data' as const,
          cells: [
            p.invoiceNo,
            p.purchaseDate,
            whMap.get(p.warehouseId) || p.warehouseId,
            p.sourceType === 'branch_purchase' ? 'فاتورة من الفرع' : 'مشتريات / حسابات',
            p.submittedByName,
            p.supplierName || '',
            it?.name || p.itemId,
            p.quantity,
            it?.unit || 'وحدة',
            p.purchaseUnitPrice,
            p.extraExpenses,
            p.totalPurchaseCost,
            p.effectiveUnitCost,
            p.sellingUnitPrice,
            p.sellingUnitPrice > 0 ? p.costPct : 0,
            p.sellingUnitPrice > 0 ? p.netMarginValue : 0,
            p.status === 'approved' ? 'معتمدة' : 'بانتظار المراجعة',
            p.invoiceImageData ? 'نعم' : 'لا',
            p.notes || '',
          ],
        };
      }),
      {
        kind: 'total',
        cells: [
          'الإجمالي',
          `${purchases.length} فاتورة`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          purchases.reduce((s, p) => s + p.totalPurchaseCost, 0),
          '',
          '',
          '',
          purchases.reduce(
            (s, p) => (p.sellingUnitPrice > 0 ? s + p.netMarginValue : s),
            0
          ),
          '',
          '',
          '',
        ],
      },
    ],
  };

  const compareSheet: WorksheetInput = {
    name: 'مقارنة أسعار الموردين',
    rows: [
      {
        kind: 'title',
        cells: [`مقارنة أسعار شراء الأصناف بين الموردين والفواتير — ${periodKey}`],
      },
      {
        kind: 'subtitle',
        cells: [`العملة: ${currency}`, `تاريخ الاستخراج: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'الصنف',
          'الوحدة',
          'عدد الفواتير',
          `أقل سعر فعلي (${currency})`,
          'أرخص مورد',
          `أعلى سعر فعلي (${currency})`,
          'أعلى مورد',
          `متوسط التكلفة (${currency})`,
          'نسبة التفاوت %',
        ],
      },
      ...comparisonRows,
    ],
  };

  downloadWorkbookXlsx(`abufares_purchases_${periodKey}.xlsx`, [
    invoicesSheet,
    compareSheet,
  ]);
}

export function exportProductOffersExcel({
  periodKey,
  currency,
  items,
  recipes,
  offers,
}: {
  periodKey: string;
  currency: string;
  items: InventoryItem[];
  recipes: RecipeBOM[];
  offers: ProductOfferRecord[];
}): void {
  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const recipeSummaries = recipes.map((r) => computeRecipeCost(r, itemsMap));
  const exportDate = new Date().toLocaleDateString('ar-EG');

  const offersSheet: WorksheetInput = {
    name: 'تحليل العروض والربحية',
    rows: [
      {
        kind: 'title',
        cells: [`كشف تسعير العروض ونسبة التكلفة والربحية — ${periodKey}`],
      },
      {
        kind: 'subtitle',
        cells: [`العملة: ${currency}`, `تاريخ الاستخراج: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'اسم العرض',
          'النوع',
          'الأصناف داخل العرض',
          `السعر الأصلي (${currency})`,
          `سعر العرض (${currency})`,
          'هدر إضافي %',
          `تكلفة الهدر الإضافي (${currency})`,
          `تصنيع إضافي (${currency})`,
          `باكدينج إضافي (${currency})`,
          `إجمالي التكلفة عليا (${currency})`,
          'نسبة التكلفة %',
          `صافي الربح / الخسارة (${currency})`,
          'الحالة',
          'ملاحظات',
        ],
      },
      ...offers.map((off) => ({
        kind: 'data' as const,
        cells: [
          off.name,
          off.offerType === 'single' ? 'منتج مفرد' : 'عرض مجمع',
          off.lines.map((l) => `${l.name} × ${l.qty}`).join(' + '),
          off.regularPrice,
          off.offerPrice,
          off.extraWastePct,
          off.extraWasteCost,
          off.extraManufacturingCost,
          off.extraPackagingCost,
          off.totalCost,
          off.costPct,
          off.netProfit,
          off.isLoss ? 'خسارة — لا ينفذ' : 'مربح',
          off.notes || '',
        ],
      })),
    ],
  };

  const recipesCostSheet: WorksheetInput = {
    name: 'تكلفة المنتجات المفردة',
    rows: [
      {
        kind: 'title',
        cells: [`تحليل تكلفة كل منتج (خامات + هدر + تصنيع + باكدينج)`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'الكود',
          'المنتج',
          `الخامات (${currency})`,
          'الهدر %',
          `تكلفة الهدر (${currency})`,
          `التصنيع (${currency})`,
          `الباكدينج (${currency})`,
          `تكلفة الوحدة (${currency})`,
          `سعر البيع (${currency})`,
          'نسبة التكلفة %',
          `ربح الوحدة (${currency})`,
        ],
      },
      ...recipeSummaries.map((c) => ({
        kind: 'data' as const,
        cells: [
          c.recipe.code,
          c.recipe.name,
          c.ingredientsCost,
          c.recipe.wastePct ?? 0,
          c.wasteCost,
          c.manufacturingCost,
          c.packagingCost,
          c.unitCost,
          c.recipe.sellingPrice,
          c.foodCostPct,
          c.grossMarginValue,
        ],
      })),
    ],
  };

  downloadWorkbookXlsx(`abufares_offers_costing_${periodKey}.xlsx`, [
    offersSheet,
    recipesCostSheet,
  ]);
}

// ---------------------------------------------------------------------------
// Quantities-Only Branch Stocktake Excel (.xlsx) Export & Template / Parser
// Safe for BOTH Branch Managers (ZERO prices/costs) and Owner / Accountant
// ---------------------------------------------------------------------------

export interface ExportableBranchItem {
  id: string;
  sku: string;
  name: string;
  category?: string;
  unit: string;
}

export function exportBranchStocktakeExcel({
  stocktakes,
  items,
  warehouseNames,
  filename,
  headerTitle,
}: {
  stocktakes: BranchStocktakeRecord[];
  items: ExportableBranchItem[];
  warehouseNames: Record<string, string>;
  filename?: string;
  headerTitle?: string;
}): void {
  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const exportDate = new Date().toLocaleDateString('ar-EG');

  const summarySheet: WorksheetInput = {
    name: 'ملخص كشوف الجرد',
    rows: [
      {
        kind: 'title',
        cells: [
          headerTitle ||
            'كشوف الجرد اليومي والأسبوعي والشهري — مصنع ومطاعم أبو فارس السوري',
        ],
      },
      {
        kind: 'subtitle',
        cells: [
          `عدد الكشوف: ${stocktakes.length}`,
          `تاريخ التحميل: ${exportDate}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'الفرع / المطعم',
          'نوع الجرد',
          'تاريخ الجرد',
          'الشهر المحاسبي',
          'عنوان الكشف',
          'المسؤول',
          'عدد الأصناف',
          'إجمالي الوحدات المجردة',
          'الحالة',
          'ملاحظات عامة',
        ],
      },
      ...stocktakes.map((s) => ({
        kind: 'data' as const,
        cells: [
          warehouseNames[s.warehouseId] || s.warehouseId,
          FREQUENCY_LABELS[s.frequency],
          s.countDate,
          s.periodKey,
          s.title,
          s.submittedByName,
          s.entries.length,
          s.entries.reduce((acc, e) => acc + e.countedQty, 0),
          s.status === 'reviewed' ? 'تمت المراجعة والاعتماد' : 'مرفوع للإدارة',
          s.notes || '',
        ],
      })),
    ],
  };

  const detailsSheet: WorksheetInput = {
    name: 'تفاصيل الأصناف والكميات',
    rows: [
      {
        kind: 'title',
        cells: [
          headerTitle || 'تفاصيل الأصناف والكميات المجردة (بدون أسعار)',
        ],
      },
      {
        kind: 'subtitle',
        cells: [`تاريخ التحميل: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'الفرع / المطعم',
          'نوع الجرد',
          'التاريخ',
          'كود الصنف',
          'اسم الصنف',
          'الوحدة',
          'الكمية الفعلية المجردة',
          'الوارد المستلم',
          'المنصرف / الهالك',
          'السبب التشغيلي',
          'ملاحظات',
        ],
      },
      ...stocktakes.flatMap((s) =>
        s.entries.map((entry) => {
          const it = itemsMap.get(entry.itemId);
          return {
            kind: 'data' as const,
            cells: [
              warehouseNames[s.warehouseId] || s.warehouseId,
              FREQUENCY_LABELS[s.frequency],
              s.countDate,
              it?.sku || '',
              it?.name || entry.itemId,
              it?.unit || 'وحدة',
              entry.countedQty,
              entry.purchasesInQty,
              entry.wasteOrOutQty,
              VARIANCE_REASON_LABELS[entry.varianceReason],
              entry.notes || '',
            ],
          };
        })
      ),
    ],
  };

  const outName =
    filename ||
    (stocktakes.length === 1
      ? `stocktake_${stocktakes[0].frequency}_${stocktakes[0].countDate}.xlsx`
      : `branch_stocktakes_${new Date().toISOString().slice(0, 10)}.xlsx`);

  downloadWorkbookXlsx(outName, [summarySheet, detailsSheet]);
}

export function exportBranchOrdersExcel({
  orders,
  items,
  warehouseNames,
  filename,
  headerTitle,
  includeReconciliation = false,
}: {
  orders: BranchOrderRecord[];
  items: ExportableBranchItem[];
  warehouseNames: Record<string, string>;
  filename?: string;
  headerTitle?: string;
  includeReconciliation?: boolean;
}): void {
  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const exportDate = new Date().toLocaleDateString('ar-EG');

  const getOrderStatusLabel = (status: BranchOrderStatus): string => {
    if (!includeReconciliation && status === 'shortage_reported') {
      return 'تم تسجيل الاستلام وإرساله للإدارة';
    }
    return ORDER_STATUS_LABELS[status];
  };

  const ordersSheet: WorksheetInput = {
    name: includeReconciliation ? 'طلبيات المصنع والنواقص' : 'طلبيات المصنع والاستلام',
    rows: [
      {
        kind: 'title',
        cells: [
          headerTitle ||
            (includeReconciliation
              ? 'طلبيات الفروع من المصنع ومطابقة الاستلام والنواقص'
              : 'طلبيات المصنع والاستلام'),
        ],
      },
      {
        kind: 'subtitle',
        cells: [`عدد الطلبيات: ${orders.length}`, `تاريخ التحميل: ${exportDate}`],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: includeReconciliation
          ? [
              'رقم الطلبية',
              'الفرع',
              'تاريخ الطلب',
              'تاريخ الاحتياج',
              'الحالة',
              'الصنف',
              'الوحدة',
              'المتوفر بالفرع وقت الطلب',
              'المطلوب من المصنع',
              'المصروف من المصنع',
              'المستلم بالفرع',
              'فرق المطلوب',
              'فرق المصروف',
              'ملاحظات',
            ]
          : [
              'رقم الطلبية',
              'الفرع / المخزن',
              'تاريخ الطلب',
              'تاريخ الاحتياج',
              'الحالة',
              'الصنف',
              'الوحدة',
              'المتوفر وقت الطلب',
              'المطلوب من المصنع',
              'المستلم فعلياً',
              'ملاحظات',
            ],
      },
      ...orders.flatMap((ord) =>
        ord.lines.map((line) => {
          const it = itemsMap.get(line.itemId);
          const isRec =
            ord.status === 'received' || ord.status === 'shortage_reported';
          return {
            kind: 'data' as const,
            cells: includeReconciliation
              ? [
                  ord.orderNo,
                  warehouseNames[ord.warehouseId] || ord.warehouseId,
                  ord.orderDate,
                  ord.neededByDate,
                  getOrderStatusLabel(ord.status),
                  it?.name || line.itemId,
                  it?.unit || 'وحدة',
                  line.branchOnHandQty,
                  line.requestedQty,
                  line.dispatchedQty,
                  line.receivedQty,
                  isRec ? line.receivedQty - line.requestedQty : 0,
                  isRec ? line.receivedQty - line.dispatchedQty : 0,
                  line.notes || ord.notes || '',
                ]
              : [
                  ord.orderNo,
                  warehouseNames[ord.warehouseId] || ord.warehouseId,
                  ord.orderDate,
                  ord.neededByDate,
                  getOrderStatusLabel(ord.status),
                  it?.name || line.itemId,
                  it?.unit || 'وحدة',
                  line.branchOnHandQty,
                  line.requestedQty,
                  isRec ? line.receivedQty : '',
                  line.notes || ord.notes || '',
                ],
          };
        })
      ),
    ],
  };

  downloadWorkbookXlsx(
    filename || `branch_orders_${new Date().toISOString().slice(0, 10)}.xlsx`,
    [ordersSheet]
  );
}

export function exportBranchStocktakeTemplateXlsx({
  branchName,
  items,
  prefillQuantities,
}: {
  branchName: string;
  items: ExportableBranchItem[];
  prefillQuantities?: Map<
    string,
    { countedQty: number; purchasesInQty: number; wasteOrOutQty: number }
  >;
}): void {
  const sheet: WorksheetInput = {
    name: 'نموذج الجرد',
    rows: [
      {
        kind: 'header',
        cells: [
          'كود الصنف',
          'اسم الصنف',
          'الوحدة',
          'الكمية الفعلية',
          'الوارد المستلم',
          'المنصرف / الهالك',
          'ملاحظات',
        ],
      },
      ...items.map((it) => {
        const pre = prefillQuantities?.get(it.id);
        return {
          kind: 'data' as const,
          cells: [
            it.sku,
            it.name,
            it.unit,
            pre ? pre.countedQty : 0,
            pre ? pre.purchasesInQty : 0,
            pre ? pre.wasteOrOutQty : 0,
            '',
          ],
        };
      }),
    ],
  };

  const safeBranch = branchName.replace(/\s+/g, '_').slice(0, 32) || 'branch';
  downloadWorkbookXlsx(`template_stocktake_${safeBranch}.xlsx`, [sheet]);
}

// ---------------------------------------------------------------------------
// Zero-Dependency Browser .xlsx & .csv Stocktake File Parser
// ---------------------------------------------------------------------------

export interface ParsedSpreadsheetRow {
  sku: string;
  name: string;
  countedQty?: number;
  purchasesInQty?: number;
  wasteOrOutQty?: number;
  varianceReason?: VarianceReason;
  notes?: string;
}

function readU16LE(buf: Uint8Array, off: number): number {
  return buf[off] | (buf[off + 1] << 8);
}

function readU32LE(buf: Uint8Array, off: number): number {
  return (
    (buf[off] |
      (buf[off + 1] << 8) |
      (buf[off + 2] << 16) |
      (buf[off + 3] << 24)) >>>
    0
  );
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('المتصفح لا يدعم فك ضغط ملفات xlsx المضغوطة؛ احفظ الملف بصيغة CSV UTF-8.');
  }
  const stream = new Blob([compressed.slice().buffer])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function unzipXlsxEntries(
  bytes: Uint8Array
): Promise<Map<string, Uint8Array>> {
  // Locate End of Central Directory (0x06054b50) scanning backwards
  let eocdOff = -1;
  const minOff = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (readU32LE(bytes, i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff === -1) {
    throw new Error('الملف ليس ملف Excel (.xlsx) صالحاً.');
  }

  const totalEntries = Math.min(200, readU16LE(bytes, eocdOff + 10));
  let cdOff = readU32LE(bytes, eocdOff + 16);
  const decoder = new TextDecoder('utf-8');
  const files = new Map<string, Uint8Array>();

  for (let i = 0; i < totalEntries; i++) {
    if (cdOff + 46 > bytes.length || readU32LE(bytes, cdOff) !== 0x02014b50) break;
    const method = readU16LE(bytes, cdOff + 10);
    const compSize = readU32LE(bytes, cdOff + 20);
    const nameLen = readU16LE(bytes, cdOff + 28);
    const extraLen = readU16LE(bytes, cdOff + 30);
    const commentLen = readU16LE(bytes, cdOff + 32);
    const localHeaderOff = readU32LE(bytes, cdOff + 42);
    const fileName = decoder.decode(
      bytes.subarray(cdOff + 46, cdOff + 46 + nameLen)
    );

    const localNameLen = readU16LE(bytes, localHeaderOff + 26);
    const localExtraLen = readU16LE(bytes, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      files.set(fileName, rawSlice);
    } else if (method === 8) {
      files.set(fileName, await inflateRawBytes(rawSlice));
    }

    cdOff += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseRowsToStocktakeLines(table: string[][]): ParsedSpreadsheetRow[] {
  // Find header row (first row containing SKU / اسم الصنف / الكمية)
  let headerIdx = table.findIndex((r) =>
    r.some((c) => {
      const low = c.toLowerCase();
      return (
        low.includes('اسم الصنف') ||
        low.includes('كود الصنف') ||
        low.includes('sku') ||
        low.includes('الكمية')
      );
    })
  );
  if (headerIdx === -1) headerIdx = 0;
  const header = table[headerIdx] || [];

  const findCol = (
    keywords: string[],
    fallbackIdx: number,
    excludeIdx?: number
  ): number => {
    for (const kw of keywords) {
      const found = header.findIndex(
        (h, idx) => idx !== excludeIdx && h.toLowerCase().includes(kw)
      );
      if (found >= 0) return found;
    }
    return fallbackIdx;
  };

  const skuCol = findCol(['كود الصنف', 'كود', 'sku'], 0);
  const nameCol = findCol(['اسم الصنف', 'الصنف', 'name'], 1, skuCol);
  const countedCol = findCol(['الكمية الفعلية', 'الكمية المجردة', 'المجردة', 'الكمية', 'qty', 'count'], 3);
  const inCol = findCol(['الوارد المستلم', 'الوارد', 'مشتريات'], 4);
  const outCol = findCol(['المنصرف / الهالك', 'المنصرف', 'الهالك', 'صادر'], 5);
  const notesCol = findCol(['ملاحظات', 'ملاحظ', 'note'], 6);

  const parsed: ParsedSpreadsheetRow[] = [];
  for (let i = headerIdx + 1; i < table.length; i++) {
    const r = table[i];
    if (!r || r.every((c) => !c.trim())) continue;
    const sku = (r[skuCol] || '').trim();
    const name = (r[nameCol] || '').trim();
    if (!sku && !name) continue;

    const toOptNum = (raw: string | undefined): number | undefined => {
      if (raw === undefined || raw.trim() === '') return undefined;
      const n = Number(raw.replace(/,/g, '').trim());
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };

    parsed.push({
      sku,
      name,
      countedQty: toOptNum(r[countedCol]),
      purchasesInQty: toOptNum(r[inCol]),
      wasteOrOutQty: toOptNum(r[outCol]),
      notes: (r[notesCol] || '').trim(),
    });
  }
  return parsed;
}

async function readSpreadsheetTable(file: File): Promise<string[][]> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('حجم الملف كبير جداً (الحد الأقصى 10 ميجابايت).');
  }
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.xlsx')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const entries = await unzipXlsxEntries(bytes);
    const decoder = new TextDecoder('utf-8');
    const domParser = new DOMParser();

    const sharedStrings: string[] = [];
    const ssBytes = entries.get('xl/sharedStrings.xml');
    if (ssBytes) {
      const ssDoc = domParser.parseFromString(
        decoder.decode(ssBytes),
        'application/xml'
      );
      const siNodes = Array.from(ssDoc.getElementsByTagName('si'));
      for (const si of siNodes) {
        const tNodes = Array.from(si.getElementsByTagName('t'));
        sharedStrings.push(tNodes.map((t) => t.textContent || '').join(''));
      }
    }

    const sheetBytes =
      entries.get('xl/worksheets/sheet1.xml') ||
      Array.from(entries.entries()).find(([k]) =>
        /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)
      )?.[1];

    if (!sheetBytes) {
      throw new Error('لم يتم العثور على ورقة عمل داخل ملف Excel.');
    }

    const sheetDoc = domParser.parseFromString(
      decoder.decode(sheetBytes),
      'application/xml'
    );
    const rowNodes = Array.from(sheetDoc.getElementsByTagName('row'));
    const table: string[][] = [];

    for (const rowNode of rowNodes) {
      const cells = Array.from(rowNode.getElementsByTagName('c'));
      const rowArr: string[] = [];
      for (const c of cells) {
        const ref = c.getAttribute('r') || '';
        const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
        const type = c.getAttribute('t') || '';
        let val = '';
        if (type === 's') {
          const idx = Number(
            c.getElementsByTagName('v')[0]?.textContent || '-1'
          );
          val = sharedStrings[idx] ?? '';
        } else if (type === 'inlineStr') {
          const tNodes = Array.from(c.getElementsByTagName('t'));
          val = tNodes.map((t) => t.textContent || '').join('');
        } else {
          val = c.getElementsByTagName('v')[0]?.textContent || '';
        }
        rowArr[colIdx] = val;
      }
      table.push(rowArr.map((v) => v ?? ''));
    }

    return table;
  }

  if (lowerName.endsWith('.xls')) {
    throw new Error(
      'صيغة .xls القديمة غير مدعومة مباشرة؛ يرجى حفظ الملف من إكسل بصيغة (.xlsx) أو (.csv UTF-8) ثم إعادة الرفع.'
    );
  }

  // CSV / TSV (UTF-8)
  const text = (await file.text()).replace(/^\uFEFF/, '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line) => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((ch === ',' || ch === ';' || ch === '\t') && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  });
}

export async function parseStocktakeSpreadsheetFile(
  file: File
): Promise<ParsedSpreadsheetRow[]> {
  const table = await readSpreadsheetTable(file);
  return parseRowsToStocktakeLines(table);
}

export interface ParsedCatalogItemRow {
  sku: string;
  name: string;
  category: ItemCategory;
  unit: string;
  standardCost: number;
  actualAvgCost: number;
  minStockLevel: number;
  itemKind: ItemKind;
}

const VALID_ITEM_CATEGORIES: ItemCategory[] = [
  'لحوم ودواجن',
  'حبوب وبقوليات',
  'زيوت وطحينة',
  'بهارات وإضافات',
  'منتجات مصنعة',
  'تغليف ومستهلكات',
];

function inferItemCategory(raw: string, nameHint: string): ItemCategory {
  const text = `${raw} ${nameHint}`.toLowerCase();
  if (VALID_ITEM_CATEGORIES.includes(raw.trim() as ItemCategory)) {
    return raw.trim() as ItemCategory;
  }
  if (
    text.includes('لحم') ||
    text.includes('دجاج') ||
    text.includes('فراخ') ||
    text.includes('بفتيك') ||
    text.includes('عجل') ||
    text.includes('ضاني') ||
    text.includes('meat') ||
    text.includes('chicken')
  ) {
    return 'لحوم ودواجن';
  }
  if (
    text.includes('زيت') ||
    text.includes('طحين') ||
    text.includes('سمن') ||
    text.includes('زبد') ||
    text.includes('oil') ||
    text.includes('tahina')
  ) {
    return 'زيوت وطحينة';
  }
  if (
    text.includes('بهار') ||
    text.includes('ملح') ||
    text.includes('فلفل') ||
    text.includes('توم') ||
    text.includes('صوص') ||
    text.includes('توابل') ||
    text.includes('spice')
  ) {
    return 'بهارات وإضافات';
  }
  if (
    text.includes('تغليف') ||
    text.includes('عبو') ||
    text.includes('علب') ||
    text.includes('كيس') ||
    text.includes('كارتون') ||
    text.includes('فويل') ||
    text.includes('مناديل') ||
    text.includes('pack') ||
    text.includes('box')
  ) {
    return 'تغليف ومستهلكات';
  }
  if (
    text.includes('رز') ||
    text.includes('أرز') ||
    text.includes('حمص') ||
    text.includes('فول') ||
    text.includes('برغل') ||
    text.includes('دقيق') ||
    text.includes('خبز') ||
    text.includes('صاج') ||
    text.includes('حبوب')
  ) {
    return 'حبوب وبقوليات';
  }
  if (
    text.includes('مصنع') ||
    text.includes('سيخ') ||
    text.includes('كبة') ||
    text.includes('شاورما') ||
    text.includes('وجبة') ||
    text.includes('متبل') ||
    text.includes('عجينة')
  ) {
    return 'منتجات مصنعة';
  }
  return 'لحوم ودواجن';
}

function inferItemKind(raw: string, category: ItemCategory): ItemKind {
  const low = raw.toLowerCase();
  if (low.includes('تغليف') || low.includes('pack') || category === 'تغليف ومستهلكات') {
    return 'packaging';
  }
  if (low.includes('تام') || low.includes('جاهز') || low.includes('finished')) {
    return 'finished';
  }
  if (low.includes('نصف') || low.includes('مصنع') || low.includes('semi') || category === 'منتجات مصنعة') {
    return 'semi_finished';
  }
  return 'raw';
}

export async function parseItemsCatalogSpreadsheetFile(
  file: File
): Promise<ParsedCatalogItemRow[]> {
  const table = await readSpreadsheetTable(file);
  if (table.length === 0) {
    throw new Error('الملف فارغ ولا يحتوي على بيانات أصناف.');
  }

  let headerIdx = table.findIndex((r) =>
    r.some((c) => {
      const low = c.toLowerCase();
      return (
        low.includes('اسم') ||
        low.includes('الصنف') ||
        low.includes('المنتج') ||
        low.includes('كود') ||
        low.includes('sku') ||
        low.includes('item') ||
        low.includes('name')
      );
    })
  );

  const hasHeader = headerIdx !== -1;
  if (!hasHeader) headerIdx = 0;
  const header = hasHeader ? table[headerIdx] || [] : [];

  const findCol = (keywords: string[], exclude: number[] = []): number => {
    if (!hasHeader) return -1;
    for (const kw of keywords) {
      const found = header.findIndex(
        (h, idx) => !exclude.includes(idx) && h.toLowerCase().includes(kw)
      );
      if (found >= 0) return found;
    }
    return -1;
  };

  let skuCol = findCol(['كود الصنف', 'كود', 'sku', 'code', 'barcode', 'باركود']);
  let nameCol = findCol(
    ['اسم الصنف', 'اسم المنتج', 'الصنف', 'المنتج', 'البيان', 'item', 'product', 'name'],
    skuCol >= 0 ? [skuCol] : []
  );
  if (nameCol === -1) {
    nameCol = hasHeader ? (skuCol === 0 ? 1 : 0) : table[0].length >= 2 ? 1 : 0;
  }
  if (skuCol === -1 && hasHeader === false && table[0].length >= 2) {
    // Check if column 0 looks like a code and column 1 looks like a name
    const c0 = (table[0][0] || '').trim();
    const c1 = (table[0][1] || '').trim();
    if (c0 && c1 && (/^[A-Za-z0-9-_]+$/.test(c0) || c0.length <= 16)) {
      skuCol = 0;
      nameCol = 1;
    }
  }

  const catCol = findCol(['التصنيف', 'القسم', 'الفئة', 'category', 'group']);
  const unitCol = findCol(['الوحدة', 'وحدة القياس', 'unit', 'uom']);
  const stdCostCol = findCol([
    'التكلفة المعيارية',
    'التكلفة التقديرية',
    'standard',
    'std',
  ]);
  const actCostCol = findCol(
    [
      'التكلفة الفعلية',
      'متوسط التكلفة',
      'سعر الشراء',
      'السعر',
      'التكلفة',
      'cost',
      'price',
    ],
    stdCostCol >= 0 ? [stdCostCol] : []
  );
  const minCol = findCol(['الحد الأدنى', 'حد إعادة الطلب', 'حد الطلب', 'min']);
  const kindCol = findCol(['الطبيعة', 'النوع', 'kind', 'type']);

  const toNum = (raw: string | undefined): number => {
    if (!raw) return 0;
    const cleaned = raw.replace(/[^\d.-]/g, '').trim();
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : 0;
  };

  const startRow = hasHeader ? headerIdx + 1 : 0;
  const rows: ParsedCatalogItemRow[] = [];
  const usedSkus = new Set<string>();

  for (let i = startRow; i < table.length; i++) {
    const r = table[i];
    if (!r || r.every((c) => !c.trim())) continue;
    const rawName = (r[nameCol] || '').trim();
    if (!rawName || rawName === 'الإجمالي' || rawName === 'المجموع') continue;

    let rawSku = skuCol >= 0 ? (r[skuCol] || '').trim() : '';
    if (!rawSku) {
      rawSku = `ITM-${String(rows.length + 1).padStart(3, '0')}`;
    }
    while (usedSkus.has(rawSku.toLowerCase())) {
      rawSku = `${rawSku}-${rows.length + 1}`;
    }
    usedSkus.add(rawSku.toLowerCase());

    const rawCat = catCol >= 0 ? (r[catCol] || '').trim() : '';
    const category = inferItemCategory(rawCat, rawName);
    const rawUnit = unitCol >= 0 ? (r[unitCol] || '').trim() : '';
    const unit = (rawUnit || 'كجم').slice(0, 20);

    const parsedAct = actCostCol >= 0 ? toNum(r[actCostCol]) : 0;
    const parsedStd = stdCostCol >= 0 ? toNum(r[stdCostCol]) : parsedAct;
    const finalAct = parsedAct > 0 ? parsedAct : parsedStd;
    const finalStd = parsedStd > 0 ? parsedStd : finalAct;
    const minStock = minCol >= 0 ? toNum(r[minCol]) : 15;
    const rawKind = kindCol >= 0 ? (r[kindCol] || '').trim() : '';
    const itemKind = inferItemKind(rawKind, category);

    rows.push({
      sku: rawSku.slice(0, 40),
      name: rawName.slice(0, 120),
      category,
      unit,
      standardCost: finalStd,
      actualAvgCost: finalAct,
      minStockLevel: minStock,
      itemKind,
    });

    if (rows.length >= 1500) break;
  }

  if (rows.length === 0) {
    throw new Error(
      'لم يتم العثور على صفوف أصناف صالحة داخل الملف؛ تأكد من وجود عمود "اسم الصنف".'
    );
  }

  return rows;
}

export function exportItemsCatalogExcel({
  items,
  currency,
}: {
  items: InventoryItem[];
  currency: string;
}): void {
  const kindLabels: Record<ItemKind, string> = {
    raw: 'خامة أولية',
    semi_finished: 'نصف مصنع',
    finished: 'منتج تام',
    packaging: 'مواد تغليف',
  };
  const sheet: WorksheetInput = {
    name: 'كتالوج الأصناف',
    rows: [
      {
        kind: 'title',
        cells: ['قائمة وكتالوج الأصناف — مصنع ومطاعم أبو فارس السوري'],
      },
      {
        kind: 'subtitle',
        cells: [
          `عدد الأصناف: ${items.length}`,
          `العملة: ${currency}`,
          `تاريخ التصدير: ${new Date().toLocaleDateString('ar-EG')}`,
        ],
      },
      { cells: [] },
      {
        kind: 'header',
        cells: [
          'كود الصنف (SKU)',
          'اسم الصنف',
          'التصنيف',
          'الطبيعة',
          'الوحدة',
          `التكلفة المعيارية (${currency})`,
          `التكلفة الفعلية (${currency})`,
          'حد إعادة الطلب',
        ],
      },
      ...items.map((it) => ({
        kind: 'data' as const,
        cells: [
          it.sku,
          it.name,
          it.category,
          kindLabels[it.itemKind] || 'خامة أولية',
          it.unit,
          it.standardCost,
          it.actualAvgCost,
          it.minStockLevel,
        ],
      })),
    ],
  };

  downloadWorkbookXlsx(
    `abufares_items_catalog_${new Date().toISOString().slice(0, 10)}.xlsx`,
    [sheet]
  );
}

