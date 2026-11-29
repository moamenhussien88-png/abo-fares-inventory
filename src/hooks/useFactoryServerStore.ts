import { useCallback, useEffect, useState } from 'react';
import {
  AuthUser,
  BranchAdditionType,
  BranchOrderRecord,
  BranchStockAddition,
  BranchStocktakeFrequency,
  BranchStocktakeLine,
  BranchStocktakeRecord,
  InventoryCountRecord,
  InventoryItem,
  ItemCategory,
  ItemKind,
  OverloadCategory,
  OverloadEntry,
  ProductOfferLine,
  ProductOfferRecord,
  ProductionBatch,
  PurchaseInvoiceRecord,
  RecipeBOM,
  StaffUserSummary,
  UserRole,
  VarianceReason,
  Warehouse,
  WarehouseTransfer,
} from '../types';

export interface StaffSanitizedItem {
  id: string;
  sku: string;
  name: string;
  category: ItemCategory;
  unit: string;
  itemKind: ItemKind;
  addedByName?: string;
  addedByWarehouseId?: string;
}

export interface StaffSanitizedCount {
  id: string;
  periodKey: string;
  warehouseId: string;
  itemId: string;
  purchasesInQty: number;
  transfersOutQty: number;
  actualEndingQty: number;
  varianceReason: VarianceReason;
  notes: string;
  status: 'open' | 'audited';
}

export interface StaffSanitizedTransfer {
  id: string;
  referenceNo: string;
  periodKey: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  itemId: string;
  quantity: number;
  transferDate: string;
  status: 'pending' | 'completed' | 'cancelled';
  notes: string;
}

export interface AuthStatusInfo {
  checked: boolean;
  initialized: boolean;
  envOwnerConfigured: boolean;
  ownerUsernameHint?: string;
}

export function useFactoryServerStore(periodKey: string) {
  // Session token & user kept strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusInfo>({
    checked: false,
    initialized: true,
    envOwnerConfigured: false,
  });

  const [dataLoaded, setDataLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Admin / Owner / Accountant full workspace state
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [counts, setCounts] = useState<InventoryCountRecord[]>([]);
  const [recipes, setRecipes] = useState<RecipeBOM[]>([]);
  const [transfers, setTransfers] = useState<WarehouseTransfer[]>([]);
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [overloadEntries, setOverloadEntries] = useState<OverloadEntry[]>([]);
  const [branchStocktakes, setBranchStocktakes] = useState<BranchStocktakeRecord[]>([]);
  const [branchOrders, setBranchOrders] = useState<BranchOrderRecord[]>([]);
  const [branchAdditions, setBranchAdditions] = useState<BranchStockAddition[]>([]);
  const [purchases, setPurchases] = useState<PurchaseInvoiceRecord[]>([]);
  const [productOffers, setProductOffers] = useState<ProductOfferRecord[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUserSummary[]>([]);

  // Warehouse Staff / Branch Manager strictly isolated state (no prices/costs/other branches)
  const [assignedWarehouse, setAssignedWarehouse] = useState<Warehouse | null>(null);
  const [warehouseNames, setWarehouseNames] = useState<Record<string, string>>({});
  const [staffItems, setStaffItems] = useState<StaffSanitizedItem[]>([]);
  const [staffCounts, setStaffCounts] = useState<StaffSanitizedCount[]>([]);
  const [staffTransfers, setStaffTransfers] = useState<StaffSanitizedTransfer[]>([]);

  const checkAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setAuthStatus({
          checked: true,
          initialized: Boolean(data.initialized),
          envOwnerConfigured: Boolean(data.envOwnerConfigured),
          ownerUsernameHint: data.ownerUsernameHint,
        });
        return;
      }
    } catch {
      // Fallback below
    }
    setAuthStatus((prev) => ({ ...prev, checked: true }));
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setDataLoaded(false);
    setWarehouses([]);
    setItems([]);
    setCounts([]);
    setRecipes([]);
    setTransfers([]);
    setBatches([]);
    setOverloadEntries([]);
    setBranchStocktakes([]);
    setBranchOrders([]);
    setBranchAdditions([]);
    setPurchases([]);
    setProductOffers([]);
    setStaffUsers([]);
    setAssignedWarehouse(null);
    setWarehouseNames({});
    setStaffItems([]);
    setStaffCounts([]);
    setStaffTransfers([]);
  }, []);

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}, explicitToken?: string) => {
      const activeToken = explicitToken || token;
      const headers: Record<string, string> = {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
      };
      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && activeToken) {
        logout();
        throw new Error(data.error || 'انتهت الجلسة، يرجى إعادة تسجيل الدخول');
      }
      if (!res.ok) {
        throw new Error(data.error || 'حدث خطأ في الاتصال بالخادم');
      }
      return data;
    },
    [token, logout]
  );

  const refreshWorkspace = useCallback(
    async (explicitToken?: string) => {
      const activeToken = explicitToken || token;
      if (!activeToken) return;
      setSyncing(true);
      try {
        const data = await apiFetch(
          `/api/workspace?periodKey=${encodeURIComponent(periodKey)}`,
          {},
          activeToken
        );
        if (data.role === 'warehouse_staff' || data.role === 'branch_manager') {
          setAssignedWarehouse(data.assignedWarehouse || null);
          setWarehouseNames(data.warehouseNames || {});
          setStaffItems(data.items || []);
          setStaffCounts(data.counts || []);
          setStaffTransfers(data.transfers || []);
          setBranchStocktakes(data.branchStocktakes || []);
          setBranchOrders(data.branchOrders || []);
          setBranchAdditions(data.branchAdditions || []);
        } else if (data.role === 'accounting_clerk') {
          setWarehouses(data.warehouses || []);
          setStaffItems(data.items || []);
          setPurchases([]);
          setCounts([]);
          setRecipes([]);
          setProductOffers([]);
        } else {
          setWarehouses(data.warehouses || []);
          setItems(data.items || []);
          setCounts(data.counts || []);
          setRecipes(data.recipes || []);
          setTransfers(data.transfers || []);
          setBatches(data.batches || []);
          setOverloadEntries(data.overloadEntries || []);
          setBranchStocktakes(data.branchStocktakes || []);
          setBranchOrders(data.branchOrders || []);
          setBranchAdditions(data.branchAdditions || []);
          setPurchases(data.purchases || []);
          setProductOffers(data.productOffers || []);
          setStaffUsers(data.staffUsers || []);
        }
        setDataLoaded(true);
      } finally {
        setSyncing(false);
      }
    },
    [token, periodKey, apiFetch]
  );

  useEffect(() => {
    if (!token || !user) return;
    refreshWorkspace().catch(() => {});
    const timer = setInterval(() => {
      refreshWorkspace().catch(() => {});
    }, 12000);
    return () => clearInterval(timer);
  }, [token, user, periodKey, refreshWorkspace]);

  const bootstrapOwner = useCallback(
    async (payload: { username: string; displayName: string; password: string }) => {
      const res = await fetch('/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        await checkAuthStatus();
        setAuthStatus((prev) => ({
          ...prev,
          checked: true,
          initialized: true,
        }));
        const loginRes = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: payload.username,
            password: payload.password,
          }),
        });
        const loginData = await loginRes.json().catch(() => ({}));
        if (loginRes.ok && loginData?.token) {
          setToken(loginData.token);
          setUser(loginData.user);
          await refreshWorkspace(loginData.token);
          return;
        }
        throw new Error(
          'حساب الأونر مُفعّل بالفعل — تم تحويلك لشاشة تسجيل الدخول، أدخل اسم المستخدم وكلمة المرور الصحيحة للدخول.'
        );
      }
      if (!res.ok) {
        throw new Error(data.error || 'تعذر تفعيل حساب الأونر');
      }
      setAuthStatus({
        checked: true,
        initialized: true,
        envOwnerConfigured: false,
      });
      setToken(data.token);
      setUser(data.user);
      await refreshWorkspace(data.token);
    },
    [checkAuthStatus, refreshWorkspace]
  );

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'بيانات الدخول غير صحيحة');
      }
      setToken(data.token);
      setUser(data.user);
      await refreshWorkspace(data.token);
    },
    [refreshWorkspace]
  );

  // Actions
  const updateCountRecord = useCallback(
    async (
      id: string,
      patch: Partial<Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
    ) => {
      await apiFetch(`/api/counts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createCountRecord = useCallback(
    async (
      record: Partial<Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>> & {
        itemId: string;
        periodKey: string;
      }
    ) => {
      await apiFetch('/api/counts', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteCountRecord = useCallback(
    async (id: string) => {
      await apiFetch(`/api/counts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createRecipe = useCallback(
    async (recipe: Omit<RecipeBOM, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      await apiFetch('/api/recipes', {
        method: 'POST',
        body: JSON.stringify(recipe),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const updateRecipe = useCallback(
    async (
      id: string,
      patch: Partial<Omit<RecipeBOM, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
    ) => {
      await apiFetch(`/api/recipes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteRecipe = useCallback(
    async (id: string) => {
      await apiFetch(`/api/recipes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createProductOffer = useCallback(
    async (payload: {
      name: string;
      periodKey: string;
      offerType: 'single' | 'bundle';
      offerPrice: number;
      regularPrice: number;
      extraWastePct: number;
      extraManufacturingCost: number;
      extraPackagingCost: number;
      lines: Omit<ProductOfferLine, 'id'>[];
      notes: string;
    }) => {
      await apiFetch('/api/product-offers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteProductOffer = useCallback(
    async (id: string) => {
      await apiFetch(`/api/product-offers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createProductionBatch = useCallback(
    async (batchData: Omit<ProductionBatch, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      await apiFetch('/api/batches', {
        method: 'POST',
        body: JSON.stringify(batchData),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const completeProductionBatch = useCallback(
    async (id: string) => {
      await apiFetch(`/api/batches/${encodeURIComponent(id)}/complete`, {
        method: 'POST',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createWarehouse = useCallback(
    async (wh: Omit<Warehouse, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      await apiFetch('/api/warehouses', {
        method: 'POST',
        body: JSON.stringify(wh),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createTransfer = useCallback(
    async (
      trf: Omit<WarehouseTransfer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      syncCounts: boolean
    ) => {
      await apiFetch('/api/transfers', {
        method: 'POST',
        body: JSON.stringify({ ...trf, syncCounts }),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const completeTransfer = useCallback(
    async (id: string) => {
      await apiFetch(`/api/transfers/${encodeURIComponent(id)}/complete`, {
        method: 'POST',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const saveItem = useCallback(
    async (
      itemPayload: Omit<InventoryItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      editingId?: string
    ): Promise<InventoryItem | undefined> => {
      const res = editingId
        ? await apiFetch(`/api/items/${encodeURIComponent(editingId)}`, {
            method: 'PUT',
            body: JSON.stringify(itemPayload),
          })
        : await apiFetch('/api/items', {
            method: 'POST',
            body: JSON.stringify(itemPayload),
          });
      await refreshWorkspace();
      return res?.item as InventoryItem | undefined;
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteItem = useCallback(
    async (id: string) => {
      await apiFetch(`/api/items/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const bulkImportItems = useCallback(
    async (
      itemsPayload: Omit<InventoryItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[],
      mode: 'merge' | 'replace',
      sharedImage?: { imageData?: string; imageName?: string }
    ): Promise<{
      created: number;
      updated: number;
      total: number;
      savedItems: Array<{ id: string; sku: string; name: string }>;
    }> => {
      const res = await apiFetch('/api/items/bulk-import', {
        method: 'POST',
        body: JSON.stringify({
          items: itemsPayload,
          mode,
          ...(sharedImage?.imageData
            ? {
                sharedImageData: sharedImage.imageData,
                sharedImageName: sharedImage.imageName,
              }
            : {}),
        }),
      });
      await refreshWorkspace();
      return {
        created: Number(res?.created) || 0,
        updated: Number(res?.updated) || 0,
        total: Number(res?.total) || 0,
        savedItems: Array.isArray(res?.savedItems) ? res.savedItems : [],
      };
    },
    [apiFetch, refreshWorkspace]
  );

  const extractItemsFromImage = useCallback(
    async (imageData: string): Promise<{
      supplierName: string;
      invoiceNo: string;
      items: Array<{
        sku: string;
        name: string;
        category: InventoryItem['category'];
        unit: string;
        standardCost: number;
        actualAvgCost: number;
        minStockLevel: number;
        itemKind: InventoryItem['itemKind'];
        quantity: number;
      }>;
    }> => {
      const res = await apiFetch('/api/items/extract-from-image', {
        method: 'POST',
        body: JSON.stringify({ imageData }),
      });
      return {
        supplierName: String(res?.supplierName || ''),
        invoiceNo: String(res?.invoiceNo || ''),
        items: Array.isArray(res?.items) ? res.items : [],
      };
    },
    [apiFetch]
  );

  const createOverload = useCallback(
    async (payload: {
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
    }) => {
      await apiFetch('/api/overload', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const toggleOverload = useCallback(
    async (id: string) => {
      await apiFetch(`/api/overload/${encodeURIComponent(id)}/toggle`, {
        method: 'PATCH',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteOverload = useCallback(
    async (id: string) => {
      await apiFetch(`/api/overload/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createBranchStocktake = useCallback(
    async (payload: {
      warehouseId?: string;
      periodKey: string;
      frequency: BranchStocktakeFrequency;
      countDate: string;
      title: string;
      notes: string;
      syncToMonthly: boolean;
      entries: BranchStocktakeLine[];
    }) => {
      await apiFetch('/api/branch-stocktakes', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const reviewBranchStocktake = useCallback(
    async (
      id: string,
      payload: { status?: 'submitted' | 'reviewed'; applyToMonthly?: boolean }
    ) => {
      await apiFetch(`/api/branch-stocktakes/${encodeURIComponent(id)}/review`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteBranchStocktake = useCallback(
    async (id: string) => {
      await apiFetch(`/api/branch-stocktakes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createBranchItem = useCallback(
    async (payload: {
      warehouseId?: string;
      name: string;
      sku?: string;
      category: ItemCategory;
      unit: string;
      itemKind: ItemKind;
      initialQty?: number;
      additionType?: BranchAdditionType;
      sourceNote?: string;
      notes?: string;
      periodKey?: string;
      additionDate?: string;
      invoiceNo?: string;
      invoiceAmount?: number;
      invoiceImageData?: string;
      invoiceImageName?: string;
    }) => {
      const data = await apiFetch('/api/branch-items', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
      return data.item as StaffSanitizedItem;
    },
    [apiFetch, refreshWorkspace]
  );

  const createBranchOrder = useCallback(
    async (payload: {
      warehouseId?: string;
      periodKey: string;
      orderDate: string;
      neededByDate: string;
      notes: string;
      lines: {
        itemId: string;
        branchOnHandQty: number;
        requestedQty: number;
        notes: string;
      }[];
    }) => {
      await apiFetch('/api/branch-orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const dispatchBranchOrder = useCallback(
    async (
      id: string,
      payload: {
        lines: { itemId: string; dispatchedQty: number; notes?: string }[];
        adminNotes?: string;
        syncFactoryStock?: boolean;
      }
    ) => {
      await apiFetch(`/api/branch-orders/${encodeURIComponent(id)}/dispatch`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const receiveBranchOrder = useCallback(
    async (
      id: string,
      payload: {
        lines: { itemId: string; receivedQty: number; notes?: string }[];
        extraItems?: { itemId: string; receivedQty: number; notes?: string }[];
        notes?: string;
      }
    ) => {
      await apiFetch(`/api/branch-orders/${encodeURIComponent(id)}/receive`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteBranchOrder = useCallback(
    async (id: string) => {
      await apiFetch(`/api/branch-orders/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createBranchAddition = useCallback(
    async (payload: {
      warehouseId?: string;
      periodKey: string;
      additionDate: string;
      type: BranchAdditionType;
      itemId: string;
      quantity: number;
      sourceNote: string;
      notes: string;
      relatedOrderId?: string;
      syncToBranchCount?: boolean;
      invoiceNo?: string;
      invoiceAmount?: number;
      invoiceImageData?: string;
      invoiceImageName?: string;
    }) => {
      await apiFetch('/api/branch-additions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const reviewBranchAddition = useCallback(
    async (id: string) => {
      await apiFetch(`/api/branch-additions/${encodeURIComponent(id)}/review`, {
        method: 'PATCH',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteBranchAddition = useCallback(
    async (id: string) => {
      await apiFetch(`/api/branch-additions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createPurchase = useCallback(
    async (payload: {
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
    }) => {
      const data = await apiFetch('/api/purchases', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
      return data;
    },
    [apiFetch, refreshWorkspace]
  );

  const updatePurchase = useCallback(
    async (
      id: string,
      patch: {
        invoiceNo?: string;
        supplierName?: string;
        quantity?: number;
        purchaseUnitPrice?: number;
        extraExpenses?: number;
        sellingUnitPrice?: number;
        invoiceImageData?: string;
        invoiceImageName?: string;
        notes?: string;
        status?: 'pending_review' | 'approved';
        syncToWarehouseCount?: boolean;
        updateItemCost?: boolean;
      }
    ) => {
      await apiFetch(`/api/purchases/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const deletePurchase = useCallback(
    async (id: string) => {
      await apiFetch(`/api/purchases/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const reseedData = useCallback(
    async (targetPeriodKey: string) => {
      await apiFetch('/api/reseed', {
        method: 'POST',
        body: JSON.stringify({ periodKey: targetPeriodKey }),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const createStaffUser = useCallback(
    async (payload: {
      username: string;
      displayName: string;
      password: string;
      role: UserRole;
      assignedWarehouseId?: string;
    }) => {
      await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  const updateStaffUser = useCallback(
    async (
      id: string,
      patch: {
        username?: string;
        displayName?: string;
        password?: string;
        role?: UserRole;
        assignedWarehouseId?: string;
        isActive?: boolean;
      }
    ) => {
      const data = await apiFetch(`/api/staff/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (data?.selfAuth?.token && data?.selfAuth?.user) {
        setToken(data.selfAuth.token);
        setUser(data.selfAuth.user);
        await refreshWorkspace(data.selfAuth.token);
      } else {
        await refreshWorkspace();
      }
    },
    [apiFetch, refreshWorkspace]
  );

  const deleteStaffUser = useCallback(
    async (id: string) => {
      await apiFetch(`/api/staff/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
    },
    [apiFetch, refreshWorkspace]
  );

  return {
    user,
    authStatus,
    dataLoaded,
    syncing,
    // Admin datasets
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
    staffUsers,
    // Staff / Branch isolated datasets
    assignedWarehouse,
    warehouseNames,
    staffItems,
    staffCounts,
    staffTransfers,
    actions: {
      bootstrapOwner,
      login,
      logout,
      refreshWorkspace,
      updateCountRecord,
      createCountRecord,
      deleteCountRecord,
      createRecipe,
      updateRecipe,
      deleteRecipe,
      createProductOffer,
      deleteProductOffer,
      createProductionBatch,
      completeProductionBatch,
      createWarehouse,
      createTransfer,
      completeTransfer,
      saveItem,
      deleteItem,
      bulkImportItems,
      extractItemsFromImage,
      createOverload,
      toggleOverload,
      deleteOverload,
      createBranchStocktake,
      reviewBranchStocktake,
      deleteBranchStocktake,
      createBranchItem,
      createBranchOrder,
      dispatchBranchOrder,
      receiveBranchOrder,
      deleteBranchOrder,
      createBranchAddition,
      reviewBranchAddition,
      deleteBranchAddition,
      createPurchase,
      updatePurchase,
      deletePurchase,
      reseedData,
      createStaffUser,
      updateStaffUser,
      deleteStaffUser,
    },
  };
}
