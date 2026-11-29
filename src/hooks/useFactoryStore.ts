import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { buildFactoryDataset, FactoryDataset } from '../data/factoryDataset';
import { seedAbuFaresFactoryData } from '../data/seedData';
import {
  InventoryCountRecord,
  InventoryItem,
  ProductionBatch,
  RecipeBOM,
  Warehouse,
  WarehouseTransfer,
} from '../types';

const LOCAL_STORAGE_KEY = 'abufares_factory_db_v1';
const LOCAL_OWNER_ID = 'factory_local_operator';

function loadLocalDataset(): FactoryDataset {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FactoryDataset>;
      if (Array.isArray(parsed.warehouses) && parsed.warehouses.length > 0) {
        return {
          warehouses: parsed.warehouses || [],
          items: parsed.items || [],
          counts: parsed.counts || [],
          recipes: parsed.recipes || [],
          transfers: parsed.transfers || [],
          batches: parsed.batches || [],
        };
      }
    }
  } catch {
    // Fallback to initial seed
  }
  const initial = buildFactoryDataset(LOCAL_OWNER_ID, '2026-11');
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(initial));
  } catch {
    // Ignore storage quota errors
  }
  return initial;
}

export function useFactoryStore(user: User | null, authReady: boolean) {
  const isCloudMode = Boolean(user);
  const ownerId = user?.uid || LOCAL_OWNER_ID;

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [counts, setCounts] = useState<InventoryCountRecord[]>([]);
  const [recipes, setRecipes] = useState<RecipeBOM[]>([]);
  const [transfers, setTransfers] = useState<WarehouseTransfer[]>([]);
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);

  const persistLocal = useCallback((next: FactoryDataset) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  // Load Local Factory Mode immediately when user skips login
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      const local = loadLocalDataset();
      setWarehouses(local.warehouses);
      setItems(local.items);
      setCounts(local.counts);
      setRecipes(local.recipes);
      setTransfers(local.transfers);
      setBatches(local.batches);
      setDataLoaded(true);
      return;
    }

    // Cloud Firestore Mode
    setDataLoaded(false);
    const uid = user.uid;
    const loadedFlags = {
      wh: false,
      it: false,
      cnt: false,
      rec: false,
      trf: false,
      bat: false,
    };
    const markLoaded = (k: keyof typeof loadedFlags) => {
      loadedFlags[k] = true;
      if (Object.values(loadedFlags).every(Boolean)) {
        setDataLoaded(true);
      }
    };

    const unsubWh = onSnapshot(
      query(collection(db, 'warehouses'), where('ownerId', '==', uid)),
      (snap) => {
        setWarehouses(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Warehouse)));
        markLoaded('wh');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'warehouses')
    );

    const unsubItems = onSnapshot(
      query(collection(db, 'items'), where('ownerId', '==', uid)),
      (snap) => {
        setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() } as InventoryItem)));
        markLoaded('it');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'items')
    );

    const unsubCounts = onSnapshot(
      query(collection(db, 'inventoryCounts'), where('ownerId', '==', uid)),
      (snap) => {
        setCounts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as InventoryCountRecord)));
        markLoaded('cnt');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'inventoryCounts')
    );

    const unsubRecipes = onSnapshot(
      query(collection(db, 'recipes'), where('ownerId', '==', uid)),
      (snap) => {
        setRecipes(snap.docs.map((d) => ({ id: d.id, ...d.data() } as RecipeBOM)));
        markLoaded('rec');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'recipes')
    );

    const unsubTransfers = onSnapshot(
      query(collection(db, 'transfers'), where('ownerId', '==', uid)),
      (snap) => {
        setTransfers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WarehouseTransfer)));
        markLoaded('trf');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transfers')
    );

    const unsubBatches = onSnapshot(
      query(collection(db, 'productionBatches'), where('ownerId', '==', uid)),
      (snap) => {
        setBatches(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionBatch)));
        markLoaded('bat');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'productionBatches')
    );

    return () => {
      unsubWh();
      unsubItems();
      unsubCounts();
      unsubRecipes();
      unsubTransfers();
      unsubBatches();
    };
  }, [authReady, user]);

  // Helper to update local state + localStorage atomically in local mode
  const updateLocal = useCallback(
    (updater: (prev: FactoryDataset) => FactoryDataset) => {
      setWarehouses((prevWh) => {
        const current = loadLocalDataset();
        const next = updater({
          warehouses: prevWh,
          items: current.items,
          counts: current.counts,
          recipes: current.recipes,
          transfers: current.transfers,
          batches: current.batches,
        });
        setItems(next.items);
        setCounts(next.counts);
        setRecipes(next.recipes);
        setTransfers(next.transfers);
        setBatches(next.batches);
        persistLocal(next);
        return next.warehouses;
      });
    },
    [persistLocal]
  );

  // Actions
  const updateCountRecord = useCallback(
    async (
      id: string,
      patch: Partial<Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
    ) => {
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          counts: prev.counts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }));
        return;
      }
      try {
        await updateDoc(doc(db, 'inventoryCounts', id), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `inventoryCounts/${id}`);
      }
    },
    [isCloudMode, updateLocal]
  );

  const createCountRecord = useCallback(
    async (record: Omit<InventoryCountRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const id = `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          counts: [...prev.counts, { id, ownerId, ...record }],
        }));
        return;
      }
      try {
        await setDoc(doc(db, 'inventoryCounts', id), {
          ownerId,
          ...record,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `inventoryCounts/${id}`);
      }
    },
    [isCloudMode, ownerId, updateLocal]
  );

  const deleteCountRecord = useCallback(
    async (id: string) => {
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          counts: prev.counts.filter((c) => c.id !== id),
        }));
        return;
      }
      try {
        await deleteDoc(doc(db, 'inventoryCounts', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `inventoryCounts/${id}`);
      }
    },
    [isCloudMode, updateLocal]
  );

  const createRecipe = useCallback(
    async (recipe: Omit<RecipeBOM, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          recipes: [...prev.recipes, { id, ownerId, ...recipe }],
        }));
        return;
      }
      try {
        await setDoc(doc(db, 'recipes', id), {
          ownerId,
          ...recipe,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `recipes/${id}`);
      }
    },
    [isCloudMode, ownerId, updateLocal]
  );

  const deleteRecipe = useCallback(
    async (id: string) => {
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          recipes: prev.recipes.filter((r) => r.id !== id),
        }));
        return;
      }
      try {
        await deleteDoc(doc(db, 'recipes', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `recipes/${id}`);
      }
    },
    [isCloudMode, updateLocal]
  );

  const createProductionBatch = useCallback(
    async (batchData: Omit<ProductionBatch, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const id = `bat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          batches: [...prev.batches, { id, ownerId, ...batchData }],
        }));
        return;
      }
      try {
        await setDoc(doc(db, 'productionBatches', id), {
          ownerId,
          ...batchData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `productionBatches/${id}`);
      }
    },
    [isCloudMode, ownerId, updateLocal]
  );

  const completeProductionBatch = useCallback(
    async (id: string) => {
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          batches: prev.batches.map((b) =>
            b.id === id ? { ...b, status: 'completed' } : b
          ),
        }));
        return;
      }
      try {
        await updateDoc(doc(db, 'productionBatches', id), {
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `productionBatches/${id}`);
      }
    },
    [isCloudMode, updateLocal]
  );

  const createWarehouse = useCallback(
    async (wh: Omit<Warehouse, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const id = `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          warehouses: [...prev.warehouses, { id, ownerId, ...wh }],
        }));
        return;
      }
      try {
        await setDoc(doc(db, 'warehouses', id), {
          ownerId,
          ...wh,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `warehouses/${id}`);
      }
    },
    [isCloudMode, ownerId, updateLocal]
  );

  const createTransfer = useCallback(
    async (
      trf: Omit<WarehouseTransfer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      syncCounts: boolean
    ) => {
      const trfId = `trf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (!isCloudMode) {
        updateLocal((prev) => {
          const nextCounts = syncCounts
            ? prev.counts.map((c) => {
                if (c.status !== 'open' || c.periodKey !== trf.periodKey) return c;
                if (c.warehouseId === trf.fromWarehouseId && c.itemId === trf.itemId) {
                  return { ...c, transfersOutQty: c.transfersOutQty + trf.quantity };
                }
                if (c.warehouseId === trf.toWarehouseId && c.itemId === trf.itemId) {
                  return { ...c, purchasesInQty: c.purchasesInQty + trf.quantity };
                }
                return c;
              })
            : prev.counts;
          return {
            ...prev,
            transfers: [...prev.transfers, { id: trfId, ownerId, ...trf }],
            counts: nextCounts,
          };
        });
        return;
      }

      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.set(doc(db, 'transfers', trfId), {
        ownerId,
        ...trf,
        createdAt: now,
        updatedAt: now,
      });

      if (syncCounts) {
        const fromCount = counts.find(
          (c) =>
            c.periodKey === trf.periodKey &&
            c.warehouseId === trf.fromWarehouseId &&
            c.itemId === trf.itemId &&
            c.status === 'open'
        );
        if (fromCount) {
          batch.update(doc(db, 'inventoryCounts', fromCount.id), {
            transfersOutQty: fromCount.transfersOutQty + trf.quantity,
            updatedAt: now,
          });
        }
        const toCount = counts.find(
          (c) =>
            c.periodKey === trf.periodKey &&
            c.warehouseId === trf.toWarehouseId &&
            c.itemId === trf.itemId &&
            c.status === 'open'
        );
        if (toCount) {
          batch.update(doc(db, 'inventoryCounts', toCount.id), {
            purchasesInQty: toCount.purchasesInQty + trf.quantity,
            updatedAt: now,
          });
        }
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `transfers/${trfId}`);
      }
    },
    [isCloudMode, ownerId, counts, updateLocal]
  );

  const completeTransfer = useCallback(
    async (id: string) => {
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          transfers: prev.transfers.map((t) =>
            t.id === id ? { ...t, status: 'completed' } : t
          ),
        }));
        return;
      }
      try {
        await updateDoc(doc(db, 'transfers', id), {
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `transfers/${id}`);
      }
    },
    [isCloudMode, updateLocal]
  );

  const saveItem = useCallback(
    async (
      itemPayload: Omit<InventoryItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      editingId?: string
    ) => {
      if (!isCloudMode) {
        if (editingId) {
          updateLocal((prev) => ({
            ...prev,
            items: prev.items.map((it) =>
              it.id === editingId ? { ...it, ...itemPayload } : it
            ),
          }));
        } else {
          const id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          updateLocal((prev) => ({
            ...prev,
            items: [...prev.items, { id, ownerId, ...itemPayload }],
          }));
        }
        return;
      }

      try {
        if (editingId) {
          await updateDoc(doc(db, 'items', editingId), {
            ...itemPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          const id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await setDoc(doc(db, 'items', id), {
            ownerId,
            ...itemPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(
          err,
          editingId ? OperationType.UPDATE : OperationType.CREATE,
          editingId ? `items/${editingId}` : 'items'
        );
      }
    },
    [isCloudMode, ownerId, updateLocal]
  );

  const deleteItem = useCallback(
    async (id: string) => {
      if (!isCloudMode) {
        updateLocal((prev) => ({
          ...prev,
          items: prev.items.filter((i) => i.id !== id),
        }));
        return;
      }
      try {
        await deleteDoc(doc(db, 'items', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `items/${id}`);
      }
    },
    [isCloudMode, updateLocal]
  );

  const reseedData = useCallback(
    async (periodKey: string) => {
      if (!isCloudMode) {
        const fresh = buildFactoryDataset(LOCAL_OWNER_ID, periodKey);
        setWarehouses(fresh.warehouses);
        setItems(fresh.items);
        setCounts(fresh.counts);
        setRecipes(fresh.recipes);
        setTransfers(fresh.transfers);
        setBatches(fresh.batches);
        persistLocal(fresh);
        return;
      }
      if (user) {
        await seedAbuFaresFactoryData(user.uid, periodKey);
      }
    },
    [isCloudMode, user, persistLocal]
  );

  return {
    isCloudMode,
    ownerId,
    dataLoaded,
    warehouses,
    items,
    counts,
    recipes,
    transfers,
    batches,
    actions: {
      updateCountRecord,
      createCountRecord,
      deleteCountRecord,
      createRecipe,
      deleteRecipe,
      createProductionBatch,
      completeProductionBatch,
      createWarehouse,
      createTransfer,
      completeTransfer,
      saveItem,
      deleteItem,
      reseedData,
    },
  };
}
