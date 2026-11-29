import { Timestamp } from 'firebase/firestore';

export type WarehouseType = 'factory_raw' | 'factory_finished' | 'restaurant_branch';

export type ItemCategory =
  | 'لحوم ودواجن'
  | 'حبوب وبقوليات'
  | 'زيوت وطحينة'
  | 'بهارات وإضافات'
  | 'منتجات مصنعة'
  | 'تغليف ومستهلكات';

export type ItemKind = 'raw' | 'semi_finished' | 'finished' | 'packaging';

export type VarianceReason =
  | 'none'
  | 'prep_waste'
  | 'spoilage'
  | 'count_error'
  | 'unrecorded_issue'
  | 'evaporation';

export type CountStatus = 'open' | 'audited';

export type RecipeScope = 'factory_bom' | 'restaurant_dish';

export type TransferStatus = 'pending' | 'completed' | 'cancelled';

export type BatchStatus = 'in_progress' | 'completed';

export interface Warehouse {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  type: WarehouseType;
  location: string;
  managerName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InventoryItem {
  id: string;
  ownerId: string;
  sku: string;
  name: string;
  category: ItemCategory;
  unit: string;
  standardCost: number;
  actualAvgCost: number;
  minStockLevel: number;
  itemKind: ItemKind;
  imageData?: string;
  imageName?: string;
  addedByName?: string;
  addedByWarehouseId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InventoryCountRecord {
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
  varianceReason: VarianceReason;
  notes: string;
  status: CountStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RecipeIngredient {
  itemId: string;
  itemName: string;
  qty: number;
  unit: string;
  unitCost: number;
}

export interface RecipeBOM {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  scope: RecipeScope;
  outputItemId: string;
  batchYieldQty: number;
  yieldUnit: string;
  directLaborCost: number;
  overheadCost: number;
  wastePct?: number;
  packagingCost?: number;
  sellingPrice: number;
  ingredients: RecipeIngredient[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WarehouseTransfer {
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
  status: TransferStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProductionBatch {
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
  status: BatchStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ComputedInventoryRow {
  record: InventoryCountRecord;
  item?: InventoryItem;
  warehouse?: Warehouse;
  openingValue: number;
  purchasesInValue: number;
  transfersOutValue: number;
  availableQty: number;
  bookEndingQty: number;
  bookEndingValue: number;
  actualEndingValue: number;
  shortageQty: number;
  shortageValue: number;
  actualUsageQty: number;
  actualUsageCost: number;
  theoreticalUsageCost: number;
  usageVarianceQty: number;
  totalCostVariance: number;
  variancePct: number;
  statusFlag: 'ok' | 'surplus' | 'warning' | 'critical';
}

export interface ComputedRecipeSummary {
  recipe: RecipeBOM;
  ingredientsCost: number;
  wasteCost: number;
  manufacturingCost: number;
  packagingCost: number;
  totalBatchCost: number;
  unitCost: number;
  foodCostPct: number;
  grossMarginValue: number;
  grossMarginPct: number;
}

export interface ProductOfferLine {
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

export interface ProductOfferRecord {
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
  lines: ProductOfferLine[];
  totalCost: number;
  costPct: number;
  netProfit: number;
  isLoss: boolean;
  notes: string;
  createdByName: string;
  createdAt: string;
}

export type OverloadCategory =
  | 'material_excess'
  | 'labor_overtime'
  | 'utilities_energy'
  | 'maintenance_emergency'
  | 'logistics_extra';

export interface OverloadEntry {
  id: string;
  periodKey: string;
  title: string;
  category: OverloadCategory;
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

export type BranchStocktakeFrequency = 'daily' | 'weekly' | 'monthly';

export interface BranchStocktakeLine {
  itemId: string;
  countedQty: number;
  purchasesInQty: number;
  wasteOrOutQty: number;
  varianceReason: VarianceReason;
  notes: string;
}

export interface BranchStocktakeRecord {
  id: string;
  warehouseId: string;
  periodKey: string;
  frequency: BranchStocktakeFrequency;
  countDate: string;
  title: string;
  notes: string;
  submittedById: string;
  submittedByName: string;
  submittedAt: string;
  status: 'submitted' | 'reviewed';
  syncedToMonthly: boolean;
  entries: BranchStocktakeLine[];
}

export type BranchOrderStatus =
  | 'pending'
  | 'dispatched'
  | 'received'
  | 'shortage_reported';

export interface BranchOrderLine {
  itemId: string;
  branchOnHandQty: number;
  requestedQty: number;
  dispatchedQty: number;
  receivedQty: number;
  factoryAvailableSnapshot?: number;
  notes: string;
}

export interface BranchOrderRecord {
  id: string;
  orderNo: string;
  warehouseId: string;
  periodKey: string;
  orderDate: string;
  neededByDate: string;
  status: BranchOrderStatus;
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
  lines: BranchOrderLine[];
}

export type BranchAdditionType =
  | 'external_purchase'
  | 'order_surplus'
  | 'stocktake_new_item';

export interface BranchStockAddition {
  id: string;
  warehouseId: string;
  periodKey: string;
  additionDate: string;
  type: BranchAdditionType;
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

export interface PurchaseInvoiceRecord {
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

export type UserRole =
  | 'owner'
  | 'accountant'
  | 'accounting_clerk'
  | 'branch_manager'
  | 'warehouse_staff';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  assignedWarehouseId?: string;
}

export interface StaffUserSummary {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  assignedWarehouseId?: string;
  isActive: boolean;
  createdAt: string;
}

export type ActiveTab =
  | 'overview'
  | 'stocktaking'
  | 'purchases'
  | 'overload'
  | 'recipes'
  | 'warehouses'
  | 'items'
  | 'staff'
  | 'reports';
