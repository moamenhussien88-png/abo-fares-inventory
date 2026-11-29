import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type ServerUserRole =
  | 'owner'
  | 'accountant'
  | 'accounting_clerk'
  | 'branch_manager'
  | 'warehouse_staff';

export interface ServerUserRecord {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  role: ServerUserRole;
  assignedWarehouseId?: string;
  isActive: boolean;
  tokenVersion: number;
  createdAt: string;
}

export interface ServerWarehouse {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  type: 'factory_raw' | 'factory_finished' | 'restaurant_branch';
  location: string;
  managerName: string;
}

export interface ServerInventoryItem {
  id: string;
  ownerId: string;
  sku: string;
  name: string;
  category:
    | 'لحوم ودواجن'
    | 'حبوب وبقوليات'
    | 'زيوت وطحينة'
    | 'بهارات وإضافات'
    | 'منتجات مصنعة'
    | 'تغليف ومستهلكات';
  unit: string;
  standardCost: number;
  actualAvgCost: number;
  minStockLevel: number;
  itemKind: 'raw' | 'semi_finished' | 'finished' | 'packaging';
  imageData?: string;
  imageName?: string;
  addedByName?: string;
  addedByWarehouseId?: string;
}

export interface ServerInventoryCountRecord {
  id: string;
  ownerId: string;
  periodKey: string;
  warehouseId: string;
  itemId: string;
  unitCost: number;
  openingQty: number;
  purchasesInQty: number;
  transfersOutQty: number;
  theoreticalUsageQty: number;
  actualEndingQty: number;
  varianceReason:
    | 'none'
    | 'prep_waste'
    | 'spoilage'
    | 'count_error'
    | 'unrecorded_issue'
    | 'evaporation';
  notes: string;
  status: 'open' | 'audited';
  lastUpdatedBy?: string;
}

export interface ServerRecipeIngredient {
  itemId: string;
  itemName: string;
  qty: number;
  unit: string;
  unitCost: number;
}

export interface ServerRecipeBOM {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  scope: 'factory_bom' | 'restaurant_dish';
  outputItemId: string;
  batchYieldQty: number;
  yieldUnit: string;
  directLaborCost: number;
  overheadCost: number;
  wastePct?: number;
  packagingCost?: number;
  sellingPrice: number;
  ingredients: ServerRecipeIngredient[];
}

export interface ServerWarehouseTransfer {
  id: string;
  ownerId: string;
  referenceNo: string;
  periodKey: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  itemId: string;
  quantity: number;
  unitCost: number;
  transferDate: string;
  status: 'pending' | 'completed' | 'cancelled';
  notes: string;
}

export interface ServerProductionBatch {
  id: string;
  ownerId: string;
  batchCode: string;
  periodKey: string;
  recipeId: string;
  recipeName: string;
  plannedQty: number;
  actualYieldQty: number;
  standardBatchCost: number;
  actualMaterialCost: number;
  actualLaborOverhead: number;
  batchDate: string;
  status: 'in_progress' | 'completed';
  notes: string;
}

export interface ServerOverloadEntry {
  id: string;
  periodKey: string;
  title: string;
  category:
    | 'material_excess'
    | 'labor_overtime'
    | 'utilities_energy'
    | 'maintenance_emergency'
    | 'logistics_extra';
  warehouseId: string;
  itemId?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalCost: number;
  entryDate: string;
  status: 'pending' | 'approved';
  notes: string;
}

export type ServerBranchStocktakeFrequency = 'daily' | 'weekly' | 'monthly';

export interface ServerBranchStocktakeLine {
  itemId: string;
  countedQty: number;
  purchasesInQty: number;
  wasteOrOutQty: number;
  varianceReason: ServerInventoryCountRecord['varianceReason'];
  notes: string;
}

export interface ServerBranchStocktake {
  id: string;
  warehouseId: string;
  periodKey: string;
  frequency: ServerBranchStocktakeFrequency;
  countDate: string;
  title: string;
  notes: string;
  submittedById: string;
  submittedByName: string;
  submittedAt: string;
  status: 'submitted' | 'reviewed';
  syncedToMonthly: boolean;
  entries: ServerBranchStocktakeLine[];
}

export type ServerBranchOrderStatus =
  | 'pending'
  | 'dispatched'
  | 'received'
  | 'shortage_reported';

export interface ServerBranchOrderLine {
  itemId: string;
  branchOnHandQty: number;
  requestedQty: number;
  dispatchedQty: number;
  receivedQty: number;
  factoryAvailableSnapshot?: number;
  notes: string;
}

export interface ServerBranchOrder {
  id: string;
  orderNo: string;
  warehouseId: string;
  periodKey: string;
  orderDate: string;
  neededByDate: string;
  status: ServerBranchOrderStatus;
  notes: string;
  adminNotes: string;
  requestedById: string;
  requestedByName: string;
  createdAt: string;
  dispatchedByName?: string;
  dispatchedAt?: string;
  receivedByName?: string;
  receivedAt?: string;
  factorySynced: boolean;
  branchSynced: boolean;
  lines: ServerBranchOrderLine[];
}

export type ServerBranchAdditionType =
  | 'external_purchase'
  | 'order_surplus'
  | 'stocktake_new_item';

export interface ServerBranchStockAddition {
  id: string;
  warehouseId: string;
  periodKey: string;
  additionDate: string;
  type: ServerBranchAdditionType;
  itemId: string;
  quantity: number;
  sourceNote: string;
  notes: string;
  invoiceNo?: string;
  invoiceAmount?: number;
  invoiceImageData?: string;
  invoiceImageName?: string;
  linkedPurchaseId?: string;
  relatedOrderId?: string;
  submittedById: string;
  submittedByName: string;
  createdAt: string;
  status: 'recorded' | 'reviewed';
  syncedToBranchCount: boolean;
}

export interface ServerPurchaseInvoice {
  id: string;
  invoiceNo: string;
  periodKey: string;
  purchaseDate: string;
  warehouseId: string;
  itemId: string;
  supplierName: string;
  quantity: number;
  purchaseUnitPrice: number;
  extraExpenses: number;
  totalPurchaseCost: number;
  sellingUnitPrice: number;
  totalSellingValue: number;
  effectiveUnitCost: number;
  costPct: number;
  netMarginValue: number;
  invoiceImageData?: string;
  invoiceImageName?: string;
  sourceType: 'admin_purchase' | 'branch_purchase';
  linkedBranchAdditionId?: string;
  submittedByName: string;
  notes: string;
  status: 'pending_review' | 'approved';
  syncToWarehouseCount: boolean;
  createdAt: string;
}

export interface ServerProductOfferLine {
  id: string;
  sourceType: 'recipe' | 'custom';
  recipeId?: string;
  name: string;
  qty: number;
  unitIngredientsCost: number;
  unitWasteCost: number;
  unitManufacturingCost: number;
  unitPackagingCost: number;
  unitTotalCost: number;
}

export interface ServerProductOffer {
  id: string;
  name: string;
  periodKey: string;
  offerType: 'single' | 'bundle';
  offerPrice: number;
  regularPrice: number;
  extraWastePct: number;
  extraWasteCost: number;
  extraManufacturingCost: number;
  extraPackagingCost: number;
  lines: ServerProductOfferLine[];
  totalCost: number;
  costPct: number;
  netProfit: number;
  isLoss: boolean;
  notes: string;
  createdByName: string;
  createdAt: string;
}

export interface ServerDbSchema {
  users: ServerUserRecord[];
  warehouses: ServerWarehouse[];
  items: ServerInventoryItem[];
  counts: ServerInventoryCountRecord[];
  recipes: ServerRecipeBOM[];
  transfers: ServerWarehouseTransfer[];
  batches: ServerProductionBatch[];
  overloadEntries: ServerOverloadEntry[];
  branchStocktakes: ServerBranchStocktake[];
  branchOrders: ServerBranchOrder[];
  branchAdditions: ServerBranchStockAddition[];
  purchases: ServerPurchaseInvoice[];
  productOffers: ServerProductOffer[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'factory-db.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function buildInitialFactoryData(periodKey = '2026-11'): Omit<ServerDbSchema, 'users'> {
  const ownerId = 'abufares_factory';
  const suffix = 'abufares';

  const warehouses: ServerWarehouse[] = [
    {
      id: 'wh_abufares_abis',
      ownerId,
      code: 'WH-AF-ABIS',
      name: 'مصنع ابو فارس ابيس',
      type: 'factory_raw',
      location: 'أبيس، الإسكندرية',
      managerName: 'م. طارق الحلبي',
    },
    {
      id: 'wh_abufares_miami',
      ownerId,
      code: 'WH-AF-MIAMI',
      name: 'مطعم ابو فارس ميامي',
      type: 'restaurant_branch',
      location: 'ميامي، الإسكندرية',
      managerName: 'أ. خالد الدمشقي',
    },
    {
      id: 'wh_abufares_mostafa',
      ownerId,
      code: 'WH-AF-MKAMEL',
      name: 'مطعم ابو فارس مصطفي كامل',
      type: 'restaurant_branch',
      location: 'مصطفى كامل، الإسكندرية',
      managerName: 'أ. ماهر الحموي',
    },
    {
      id: 'wh_abufares_mohandseen',
      ownerId,
      code: 'WH-AF-MOHND',
      name: 'مطعم ابو فارس مهندسين',
      type: 'restaurant_branch',
      location: 'المهندسين، الجيزة',
      managerName: 'أ. سامر الشامي',
    },
    {
      id: 'wh_bronx_miami',
      ownerId,
      code: 'WH-BRX-MIAMI',
      name: 'مطعم برونكس ميامي',
      type: 'restaurant_branch',
      location: 'ميامي، الإسكندرية',
      managerName: 'أ. كريم الحلبي',
    },
    {
      id: 'wh_bronx_mostafa',
      ownerId,
      code: 'WH-BRX-MKAMEL',
      name: 'مطعم برونكس مصطفي كامل',
      type: 'restaurant_branch',
      location: 'مصطفى كامل، الإسكندرية',
      managerName: 'أ. رامي الشامي',
    },
  ];

  const rawCatalogNames: Array<[string, string]> = [
    ['بوكس بروستد مطبوع', 'قطعة'],
    ['علبه فته وسط30 اونز مطبوع', 'قطعة'],
    ['علب فته صغير', 'قطعة'],
    ['علبه ويف 1 عين صغير', 'قطعة'],
    ['علبه ويف 1 عين كبير', 'قطعة'],
    ['علبه ويف مقسم صغير', 'قطعة'],
    ['علبه ويف مقسم كبير', 'قطعة'],
    ['علب ريزو وسط ماك تشيز', 'قطعة'],
    ['علب فويل وسط', 'قطعة'],
    ['علب فويل كبير', 'قطعة'],
    ['علب فويل مدور', 'قطعة'],
    ['علب ارز فويل', 'قطعة'],
    ['صواني كرتون صغير', 'قطعة'],
    ['صواني كرتون وسط', 'قطعة'],
    ['صواني كرتون كبير', 'قطعة'],
    ['علب سلاطه صغير', 'قطعة'],
    ['علب سلاطه وسط', 'قطعة'],
    ['علب سلاطه كبير', 'قطعة'],
    ['علب مناقيش', 'قطعة'],
    ['علب بيتزا صغير', 'قطعة'],
    ['علب بيتزا كبير', 'قطعة'],
    ['فاصل بيتزا', 'قطعة'],
    ['كراسي بيتزا', 'قطعة'],
    ['كفر سندوتش وسط', 'قطعة'],
    ['كفر سندوتش لارج', 'قطعة'],
    ['كفر سندوتش اكس لارج', 'قطعة'],
    ['كفر سندوتش نص متر', 'قطعة'],
    ['كفر لباكت بطاطس ابو فارس', 'قطعة'],
    ['باكت بطاطس وسط ابو فارس', 'قطعة'],
    ['باكت بطاطس كبير ابو فارس', 'قطعة'],
    ['باكت بطاطس زبده برونكس', 'قطعة'],
    ['باكت بطاطس صغير برونكس', 'قطعة'],
    ['باكت بطاطس وسط برونكس', 'قطعة'],
    ['باكت بطاطس كبير برونكس', 'قطعة'],
    ['لف زبده ابو فارس وسط', 'لفة'],
    ['لف زبده ابو فارس كبير', 'لفة'],
    ['لف زبده برونكس وسط', 'لفة'],
    ['لف زبده برونكس كبير', 'لفة'],
    ['ورق فويل مطبوع بروتكس', 'لفة'],
    ['شنطه مطبوعه صغير ابو فارس', 'باكت'],
    ['شنطه مطبوعه وسط ابو فارس', 'باكت'],
    ['شنطه مطبوعه كبير ابو فارس', 'باكت'],
    ['شنطه بلاستيك برونكس مطبوعه كبير', 'باكت'],
    ['شنطه ورق صغير برونكس', 'باكت'],
    ['شنطه ورق وسط برونكس', 'باكت'],
    ['شنطه ورق كبير برونكس', 'باكت'],
    ['كوفير ابو فارس مطبوع', 'قطعة'],
    ['كوفير برونكس نطبوع', 'قطعة'],
    ['معلقه بلاستيك', 'قطعة'],
    ['سكينه بلاستيك', 'قطعة'],
    ['شوك بلاستيك', 'قطعة'],
    ['معلقه ايس كريم', 'قطعة'],
    ['كوفير تغليف بلاستيك', 'قطعة'],
    ['ورق فويل', 'لفة'],
    ['استرتش', 'لفة'],
    ['اكياس علاقه صغير', 'باكت'],
    ['اكياس علاقه وسط', 'باكت'],
    ['اكياس علاقه كبير', 'باكت'],
    ['اكياس نايلون كبير', 'باكت'],
    ['اكياس نايلون صغير', 'باكت'],
    ['اكياس زيرو', 'باكت'],
    ['شرايح بلاستيك كبير', 'قطعة'],
    ['شرايح بلاستيك صغير', 'قطعة'],
    ['شاليمون شفاف', 'قطعة'],
    ['علبه كريب مطبوعه', 'قطعة'],
    ['علبه هوت دوج برونكس', 'قطعة'],
    ['علب اطفال برونكس', 'قطعة'],
    ['طبق كيلو فوم', 'قطعة'],
    ['طبق نص فوم', 'قطعة'],
    ['طبق ربع فوم', 'قطعة'],
    ['طبق وجبات فوم', 'قطعة'],
    ['طبق وجبات فوم مقسم', 'قطعة'],
    ['مناديل سحب', 'علبة'],
    ['مناديل سفره', 'علبة'],
    ['مناديل بكر تواليت صغير', 'بكرة'],
    ['مناديل بكر تواليت كبير', 'بكرة'],
    ['كوستر', 'قطعة'],
    ['خله سنان', 'قطعة'],
    ['خله شيش', 'قطعة'],
    ['كوب مياه ص', 'قطعة'],
    ['كوب مياه ك', 'قطعة'],
    ['كوب قهوه كرتون', 'قطعة'],
    ['كوب شاي كرتون', 'قطعة'],
    ['فلاير عروض', 'قطعة'],
    ['برام فخار', 'قطعة'],
    ['استرتش(5كيلو)', 'بكرة 5 كجم'],
    ['علب ويف750قشطوطة شاورما', 'قطعة'],
    ['بولة شوربة بالغطا', 'قطعة'],
    ['زجاجة بلاستيك', 'قطعة'],
    ['شنطه بلاستيك برونكس مطبوعه صغير', 'باكت'],
    ['علب أرز بلبن', 'قطعة'],
    ['كوب ايس كريم', 'قطعة'],
    ['صوانى كريستال م27', 'قطعة'],
    ['صوانى كريستال م32', 'قطعة'],
    ['صوانى كريستال م30', 'قطعة'],
  ];

  const items: ServerInventoryItem[] = rawCatalogNames.map(([name, unit], idx) => {
    const num = String(idx + 1).padStart(3, '0');
    return {
      id: `item_pkg_${num}_${suffix}`,
      ownerId,
      sku: `PKG-${num}`,
      name,
      category: 'تغليف ومستهلكات',
      unit,
      standardCost: 0,
      actualAvgCost: 0,
      minStockLevel: 50,
      itemKind: 'packaging',
    };
  });

  const counts: ServerInventoryCountRecord[] = [];
  const recipes: ServerRecipeBOM[] = [];
  const transfers: ServerWarehouseTransfer[] = [];
  const batches: ServerProductionBatch[] = [];
  const overloadEntries: ServerOverloadEntry[] = [];
  const branchStocktakes: ServerBranchStocktake[] = [];
  const branchOrders: ServerBranchOrder[] = [];
  const branchAdditions: ServerBranchStockAddition[] = [];
  const purchases: ServerPurchaseInvoice[] = [];
  const productOffers: ServerProductOffer[] = [];

  return {
    warehouses,
    items,
    counts,
    recipes,
    transfers,
    batches,
    overloadEntries,
    branchStocktakes,
    branchOrders,
    branchAdditions,
    purchases,
    productOffers,
  };
}

const LEGACY_WAREHOUSE_REMAP: Record<string, string> = {
  wh_raw_abufares: 'wh_abufares_abis',
  wh_fin_abufares: 'wh_abufares_abis',
  wh_br1_abufares: 'wh_abufares_miami',
  wh_br2_abufares: 'wh_abufares_mostafa',
};

export function loadServerDb(): ServerDbSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerDbSchema>;
      if (Array.isArray(parsed.warehouses) && parsed.warehouses.length > 0) {
        const users = Array.isArray(parsed.users) ? parsed.users : [];
        let warehouses = parsed.warehouses;
        let counts = Array.isArray(parsed.counts) ? parsed.counts : [];
        let transfers = Array.isArray(parsed.transfers) ? parsed.transfers : [];
        let overloadEntries = Array.isArray(parsed.overloadEntries)
          ? parsed.overloadEntries
          : [];

        const branchStocktakes = Array.isArray(parsed.branchStocktakes)
          ? parsed.branchStocktakes
          : [];
        const branchOrders = Array.isArray(parsed.branchOrders)
          ? parsed.branchOrders
          : [];
        const branchAdditions = Array.isArray(parsed.branchAdditions)
          ? parsed.branchAdditions
          : [];
        const purchases = Array.isArray(parsed.purchases)
          ? parsed.purchases
          : [];
        const productOffers = Array.isArray(parsed.productOffers)
          ? parsed.productOffers
          : [];
        const normalizedRecipes = (Array.isArray(parsed.recipes) ? parsed.recipes : []).map(
          (r) => ({
            ...r,
            wastePct: r.wastePct ?? 0,
            packagingCost: r.packagingCost ?? 0,
          })
        );

        const LEGACY_WRONG_ITEM_IDS = new Set([
          'item_lamb_abufares',
          'item_chicken_abufares',
          'item_fat_abufares',
          'item_bulgur_abufares',
          'item_rice_abufares',
          'item_tahini_abufares',
          'item_oil_abufares',
          'item_ghee_abufares',
          'item_spices_abufares',
          'item_pistachio_abufares',
          'item_saj_abufares',
          'item_pack_abufares',
          'item_shawarma_meat_abufares',
          'item_shawarma_chk_abufares',
          'item_kibbeh_dough_abufares',
        ]);

        let items: ServerInventoryItem[] = Array.isArray(parsed.items) ? parsed.items : [];
        const hasLegacyWrongItems = items.some((it) => LEGACY_WRONG_ITEM_IDS.has(it.id));

        if (hasLegacyWrongItems) {
          const freshCatalog = buildInitialFactoryData('2026-11');
          const customUserItems = items.filter((it) => !LEGACY_WRONG_ITEM_IDS.has(it.id));
          items = [...freshCatalog.items, ...customUserItems];
          counts = counts.filter((c) => !LEGACY_WRONG_ITEM_IDS.has(c.itemId));
          transfers = transfers.filter((t) => !LEGACY_WRONG_ITEM_IDS.has(t.itemId));
          overloadEntries = overloadEntries.filter(
            (o) => (!o.itemId || !LEGACY_WRONG_ITEM_IDS.has(o.itemId)) && !o.id.startsWith('ovl_seed_')
          );
          const cleanedRecipes = normalizedRecipes.filter(
            (r) => !r.id.endsWith('_abufares')
          );
          const cleanedBatches = (Array.isArray(parsed.batches) ? parsed.batches : []).filter(
            (b) => !b.id.endsWith('_abufares')
          );
          const cleanedOffers = productOffers.filter((o) => !o.id.startsWith('off_seed_'));

          const migratedItemsDb: ServerDbSchema = {
            users,
            warehouses,
            items,
            counts,
            recipes: cleanedRecipes,
            transfers,
            batches: cleanedBatches,
            overloadEntries,
            branchStocktakes,
            branchOrders,
            branchAdditions,
            purchases,
            productOffers: cleanedOffers,
          };
          saveServerDb(migratedItemsDb);
          return migratedItemsDb;
        }

        const hasLegacyWarehouses = warehouses.some(
          (w) => w.id in LEGACY_WAREHOUSE_REMAP
        );
        if (hasLegacyWarehouses) {
          const fresh = buildInitialFactoryData('2026-11');
          const customExtraWarehouses = warehouses.filter(
            (w) => !(w.id in LEGACY_WAREHOUSE_REMAP) && !fresh.warehouses.some((fw) => fw.id === w.id)
          );
          warehouses = [...fresh.warehouses, ...customExtraWarehouses];

          const remapWh = (id?: string) =>
            id ? LEGACY_WAREHOUSE_REMAP[id] || id : id;

          for (const u of users) {
            if (u.assignedWarehouseId) {
              u.assignedWarehouseId = remapWh(u.assignedWarehouseId);
            }
          }
          counts = counts.map((c) => ({
            ...c,
            warehouseId: remapWh(c.warehouseId) || c.warehouseId,
          }));
          transfers = transfers.map((t) => ({
            ...t,
            fromWarehouseId: remapWh(t.fromWarehouseId) || t.fromWarehouseId,
            toWarehouseId: remapWh(t.toWarehouseId) || t.toWarehouseId,
          }));
          overloadEntries = overloadEntries.map((o) => ({
            ...o,
            warehouseId: remapWh(o.warehouseId) || o.warehouseId,
          }));

          const migrated: ServerDbSchema = {
            users,
            warehouses,
            items: Array.isArray(parsed.items) ? parsed.items : fresh.items,
            counts,
            recipes: normalizedRecipes,
            transfers,
            batches: Array.isArray(parsed.batches) ? parsed.batches : [],
            overloadEntries,
            branchStocktakes: branchStocktakes.map((s) => ({
              ...s,
              warehouseId: remapWh(s.warehouseId) || s.warehouseId,
            })),
            branchOrders: branchOrders.map((o) => ({
              ...o,
              warehouseId: remapWh(o.warehouseId) || o.warehouseId,
            })),
            branchAdditions: branchAdditions.map((a) => ({
              ...a,
              warehouseId: remapWh(a.warehouseId) || a.warehouseId,
            })),
            purchases: purchases.map((p) => ({
              ...p,
              warehouseId: remapWh(p.warehouseId) || p.warehouseId,
            })),
            productOffers,
          };
          saveServerDb(migrated);
          return migrated;
        }

        return {
          users,
          warehouses,
          items,
          counts,
          recipes: normalizedRecipes,
          transfers,
          batches: Array.isArray(parsed.batches) ? parsed.batches : [],
          overloadEntries,
          branchStocktakes,
          branchOrders,
          branchAdditions,
          purchases,
          productOffers,
        };
      }
    } catch {
      // Recover with initial seed if file corrupted
    }
  }

  const seeded = buildInitialFactoryData('2026-11');
  const initial: ServerDbSchema = {
    users: [],
    ...seeded,
  };
  saveServerDb(initial);
  return initial;
}

export function saveServerDb(db: ServerDbSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}
