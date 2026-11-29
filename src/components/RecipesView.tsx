import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChefHat,
  Edit3,
  Factory,
  FileSpreadsheet,
  Percent,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {
  InventoryItem,
  ProductOfferLine,
  ProductOfferRecord,
  ProductionBatch,
  RecipeBOM,
  RecipeIngredient,
  RecipeScope,
} from '../types';
import {
  computeOfferMetrics,
  computeRecipeCost,
  formatCurrency,
  formatNumber,
} from '../utils/costing';
import { exportProductOffersExcel } from '../utils/excelExport';

interface RecipesViewProps {
  periodKey: string;
  recipes: RecipeBOM[];
  batches: ProductionBatch[];
  items: InventoryItem[];
  productOffers: ProductOfferRecord[];
  currency: string;
  onCreateRecipe: (
    recipe: Omit<RecipeBOM, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateRecipe: (
    id: string,
    patch: Partial<Omit<RecipeBOM, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteRecipe: (id: string) => Promise<void>;
  onCreateProductOffer: (payload: {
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
  }) => Promise<void>;
  onDeleteProductOffer: (id: string) => Promise<void>;
  onCreateBatch: (
    batch: Omit<ProductionBatch, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onCompleteBatch: (id: string) => Promise<void>;
}

type RecipeSubTab = 'factory_bom' | 'restaurant_dish' | 'offers' | 'batches';

interface DraftOfferLine {
  localId: string;
  sourceType: 'recipe' | 'custom';
  recipeId?: string;
  name: string;
  qty: number;
  unitIngredientsCost: number;
  unitWasteCost: number;
  unitManufacturingCost: number;
  unitPackagingCost: number;
  unitSellingPrice: number;
}

export const RecipesView: React.FC<RecipesViewProps> = ({
  periodKey,
  recipes,
  batches,
  items,
  productOffers,
  currency,
  onCreateRecipe,
  onUpdateRecipe,
  onDeleteRecipe,
  onCreateProductOffer,
  onDeleteProductOffer,
  onCreateBatch,
  onCompleteBatch,
}) => {
  const [subTab, setSubTab] = useState<RecipeSubTab>('factory_bom');
  const [showRecipeModal, setShowRecipeModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);

  // Quick edit pricing/waste/manufacturing/packaging modal for existing recipes
  const [editingRecipe, setEditingRecipe] = useState<RecipeBOM | null>(null);
  const [editPricing, setEditPricing] = useState({
    directLaborCost: '0',
    overheadCost: '0',
    wastePct: '0',
    packagingCost: '0',
    sellingPrice: '0',
  });
  const [savingEditRecipe, setSavingEditRecipe] = useState(false);

  // Add Recipe state
  const [rCode, setRCode] = useState('BOM-NEW-01');
  const [rName, setRName] = useState('');
  const [rScope, setRScope] = useState<RecipeScope>('factory_bom');
  const [rYieldQty, setRYieldQty] = useState('100');
  const [rYieldUnit, setRYieldUnit] = useState('كجم');
  const [rLabor, setRLabor] = useState('1000');
  const [rOverhead, setROverhead] = useState('600');
  const [rWastePct, setRWastePct] = useState('3');
  const [rPackaging, setRPackaging] = useState('10');
  const [rSellingPrice, setRSellingPrice] = useState('0');
  const [rIngredients, setRIngredients] = useState<RecipeIngredient[]>([]);
  const [savingRecipe, setSavingRecipe] = useState(false);

  // Add Batch state
  const [bRecipeId, setBRecipeId] = useState('');
  const [bPlanned, setBPlanned] = useState('100');
  const [bActualYield, setBActualYield] = useState('98');
  const [bActualMat, setBActualMat] = useState('');
  const [bActualLab, setBActualLab] = useState('');
  const [bNotes, setBNotes] = useState('');
  const [savingBatch, setSavingBatch] = useState(false);

  // Section A: Single Product Cost % What-If Simulator
  const [simRecipeId, setSimRecipeId] = useState<string>(() => recipes[0]?.id || 'custom');
  const [simName, setSimName] = useState<string>('');
  const [simBaseIngredientsUnit, setSimBaseIngredientsUnit] = useState<string>('45');
  const [simWastePct, setSimWastePct] = useState<string>('5');
  const [simManufacturingUnit, setSimManufacturingUnit] = useState<string>('12');
  const [simPackagingUnit, setSimPackagingUnit] = useState<string>('8');
  const [simRegularPrice, setSimRegularPrice] = useState<string>('175');
  const [simTargetPrice, setSimTargetPrice] = useState<string>('150');
  const [simFeedback, setSimFeedback] = useState<string | null>(null);
  const [savingSimToCard, setSavingSimToCard] = useState(false);

  // Section B: Multi-Product Offer / Bundle Builder
  const [offerName, setOfferName] = useState('');
  const [offerType, setOfferType] = useState<'bundle' | 'single'>('bundle');
  const [offerPrice, setOfferPrice] = useState('');
  const [regularPrice, setRegularPrice] = useState('');
  const [extraWastePct, setExtraWastePct] = useState('0');
  const [extraManufacturingCost, setExtraManufacturingCost] = useState('0');
  const [extraPackagingCost, setExtraPackagingCost] = useState('10');
  const [offerNotes, setOfferNotes] = useState('');
  const [offerLines, setOfferLines] = useState<DraftOfferLine[]>([]);
  const [selectedAddRecipeId, setSelectedAddRecipeId] = useState<string>(
    () => recipes.find((r) => r.scope === 'restaurant_dish')?.id || recipes[0]?.id || ''
  );
  const [savingOffer, setSavingOffer] = useState(false);
  const [offerError, setOfferError] = useState<string | null>(null);
  const [offerFeedback, setOfferFeedback] = useState<string | null>(null);

  const itemsMap = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const it of items) map.set(it.id, it);
    return map;
  }, [items]);

  const computedRecipes = useMemo(() => {
    return recipes.map((rec) => computeRecipeCost(rec, itemsMap));
  }, [recipes, itemsMap]);

  const computedRecipeMap = useMemo(
    () => new Map(computedRecipes.map((c) => [c.recipe.id, c])),
    [computedRecipes]
  );

  const factoryRecipes = useMemo(
    () => computedRecipes.filter((c) => c.recipe.scope === 'factory_bom'),
    [computedRecipes]
  );

  const dishRecipes = useMemo(
    () => computedRecipes.filter((c) => c.recipe.scope === 'restaurant_dish'),
    [computedRecipes]
  );

  // Sync What-If Simulator when selecting a recipe
  const handleSelectSimRecipe = (nextId: string) => {
    setSimRecipeId(nextId);
    setSimFeedback(null);
    if (nextId === 'custom') return;
    const comp = computedRecipeMap.get(nextId);
    if (!comp) return;
    const yieldQty = Math.max(1, comp.recipe.batchYieldQty || 1);
    setSimName(comp.recipe.name);
    setSimBaseIngredientsUnit((comp.ingredientsCost / yieldQty).toFixed(2));
    setSimWastePct(String(comp.recipe.wastePct ?? 0));
    setSimManufacturingUnit((comp.manufacturingCost / yieldQty).toFixed(2));
    setSimPackagingUnit((comp.packagingCost / yieldQty).toFixed(2));
    const sell = comp.recipe.sellingPrice > 0 ? comp.recipe.sellingPrice : Math.round(comp.unitCost * 2.5);
    setSimRegularPrice(String(sell));
    setSimTargetPrice(String(sell));
  };

  // Initial sync if simulator is still unpopulated and recipes exist
  const simSelectedComp =
    simRecipeId !== 'custom' ? computedRecipeMap.get(simRecipeId) : undefined;

  const simEffectiveValues = useMemo(() => {
    const ingCost = Math.max(0, Number(simBaseIngredientsUnit) || 0);
    const wastePct = Math.max(0, Number(simWastePct) || 0);
    const wasteValue = ingCost * (wastePct / 100);
    const mfg = Math.max(0, Number(simManufacturingUnit) || 0);
    const pkg = Math.max(0, Number(simPackagingUnit) || 0);
    const totalCost = ingCost + wasteValue + mfg + pkg;
    const targetP = Math.max(0, Number(simTargetPrice) || 0);
    const regularP = Math.max(0, Number(simRegularPrice) || 0);
    const costPct = targetP > 0 ? (totalCost / targetP) * 100 : 0;
    const netProfit = targetP - totalCost;
    const isLoss = targetP <= 0 || totalCost >= targetP;
    const isTight = !isLoss && costPct > 55;
    const priceAt35Pct = totalCost > 0 ? totalCost / 0.35 : 0;
    const priceAt45Pct = totalCost > 0 ? totalCost / 0.45 : 0;
    return {
      ingCost,
      wastePct,
      wasteValue,
      mfg,
      pkg,
      totalCost,
      targetP,
      regularP,
      costPct,
      netProfit,
      isLoss,
      isTight,
      priceAt35Pct,
      priceAt45Pct,
    };
  }, [
    simBaseIngredientsUnit,
    simWastePct,
    simManufacturingUnit,
    simPackagingUnit,
    simTargetPrice,
    simRegularPrice,
  ]);

  const handleSaveSimulatorToRecipe = async () => {
    if (!simSelectedComp) return;
    setSavingSimToCard(true);
    setSimFeedback(null);
    try {
      const yieldQty = Math.max(1, simSelectedComp.recipe.batchYieldQty || 1);
      const totalMfg = Number(simManufacturingUnit) * yieldQty;
      const totalPkg = Number(simPackagingUnit) * yieldQty;
      await onUpdateRecipe(simSelectedComp.recipe.id, {
        wastePct: Math.max(0, Number(simWastePct) || 0),
        directLaborCost: Math.round(totalMfg * 0.65 * 100) / 100,
        overheadCost: Math.round(totalMfg * 0.35 * 100) / 100,
        packagingCost: Math.round(totalPkg * 100) / 100,
        sellingPrice: Math.max(0, Number(simTargetPrice) || 0),
      });
      setSimFeedback(
        `تم تحديث بطاقة (${simSelectedComp.recipe.name}) بنسبة الهدر والتصنيع والباكدينج وسعر البيع بنجاح.`
      );
    } finally {
      setSavingSimToCard(false);
    }
  };

  const handlePushSimulatorToOffer = () => {
    const label =
      simSelectedComp?.recipe.name || simName.trim() || 'منتج مخصص من المحاكي';
    const nextLine: DraftOfferLine = {
      localId: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceType: simSelectedComp ? 'recipe' : 'custom',
      recipeId: simSelectedComp?.recipe.id,
      name: label,
      qty: 1,
      unitIngredientsCost: Number(simEffectiveValues.ingCost.toFixed(2)),
      unitWasteCost: Number(simEffectiveValues.wasteValue.toFixed(2)),
      unitManufacturingCost: Number(simEffectiveValues.mfg.toFixed(2)),
      unitPackagingCost: Number(simEffectiveValues.pkg.toFixed(2)),
      unitSellingPrice: Number(simEffectiveValues.regularP.toFixed(2)),
    };
    setOfferLines((prev) => {
      const updated = [...prev, nextLine];
      const regSum = updated.reduce((s, l) => s + l.unitSellingPrice * l.qty, 0);
      if (regSum > 0 && !regularPrice) {
        setRegularPrice(String(Math.round(regSum)));
      }
      return updated;
    });
    if (!offerName) setOfferName(`عرض ${label}`);
  };

  const handleAddRecipeLineToOffer = () => {
    const targetId = selectedAddRecipeId || recipes[0]?.id;
    const comp = targetId ? computedRecipeMap.get(targetId) : undefined;
    if (!comp) return;
    const yieldQty = Math.max(1, comp.recipe.batchYieldQty || 1);
    const nextLine: DraftOfferLine = {
      localId: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceType: 'recipe',
      recipeId: comp.recipe.id,
      name: comp.recipe.name,
      qty: 1,
      unitIngredientsCost: Number((comp.ingredientsCost / yieldQty).toFixed(2)),
      unitWasteCost: Number((comp.wasteCost / yieldQty).toFixed(2)),
      unitManufacturingCost: Number((comp.manufacturingCost / yieldQty).toFixed(2)),
      unitPackagingCost: Number((comp.packagingCost / yieldQty).toFixed(2)),
      unitSellingPrice: comp.recipe.sellingPrice,
    };
    setOfferLines((prev) => {
      const next = [...prev, nextLine];
      const regSum = next.reduce((s, l) => s + l.unitSellingPrice * l.qty, 0);
      setRegularPrice(String(Math.round(regSum)));
      return next;
    });
  };

  const handleAddCustomLineToOffer = () => {
    const nextLine: DraftOfferLine = {
      localId: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceType: 'custom',
      name: 'صنف إضافي بالعرض',
      qty: 1,
      unitIngredientsCost: 10,
      unitWasteCost: 0.5,
      unitManufacturingCost: 2,
      unitPackagingCost: 2,
      unitSellingPrice: 30,
    };
    setOfferLines((prev) => [...prev, nextLine]);
  };

  const offerLiveMetrics = useMemo(() => {
    const linesCostSum = offerLines.reduce((sum, l) => {
      const unitTot =
        l.unitIngredientsCost +
        l.unitWasteCost +
        l.unitManufacturingCost +
        l.unitPackagingCost;
      return sum + unitTot * Math.max(0.01, l.qty);
    }, 0);
    const autoRegular = offerLines.reduce(
      (sum, l) => sum + l.unitSellingPrice * Math.max(0.01, l.qty),
      0
    );
    const effectiveRegular = Math.max(0, Number(regularPrice) || autoRegular);
    const metrics = computeOfferMetrics({
      offerPrice: Number(offerPrice) || 0,
      linesCostSum,
      extraWastePct: Number(extraWastePct) || 0,
      extraManufacturingCost: Number(extraManufacturingCost) || 0,
      extraPackagingCost: Number(extraPackagingCost) || 0,
    });
    const discountPct =
      effectiveRegular > 0 && Number(offerPrice) > 0
        ? Math.max(0, ((effectiveRegular - Number(offerPrice)) / effectiveRegular) * 100)
        : 0;
    return {
      linesCostSum,
      effectiveRegular,
      discountPct,
      ...metrics,
    };
  }, [
    offerLines,
    offerPrice,
    regularPrice,
    extraWastePct,
    extraManufacturingCost,
    extraPackagingCost,
  ]);

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfferError(null);
    setOfferFeedback(null);
    if (!offerName.trim()) {
      setOfferError('يرجى إدخال اسم العرض');
      return;
    }
    if (offerLines.length === 0) {
      setOfferError('يرجى إضافة منتج واحد على الأقل داخل العرض');
      return;
    }
    const priceNum = Number(offerPrice);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setOfferError('يرجى إدخال سعر العرض');
      return;
    }

    setSavingOffer(true);
    try {
      await onCreateProductOffer({
        name: offerName.trim(),
        periodKey,
        offerType,
        offerPrice: priceNum,
        regularPrice: offerLiveMetrics.effectiveRegular,
        extraWastePct: Math.max(0, Number(extraWastePct) || 0),
        extraManufacturingCost: Math.max(0, Number(extraManufacturingCost) || 0),
        extraPackagingCost: Math.max(0, Number(extraPackagingCost) || 0),
        lines: offerLines.map((l) => {
          const unitTotalCost = Number(
            (
              l.unitIngredientsCost +
              l.unitWasteCost +
              l.unitManufacturingCost +
              l.unitPackagingCost
            ).toFixed(2)
          );
          return {
            sourceType: l.sourceType,
            recipeId: l.recipeId,
            name: l.name.trim() || 'منتج',
            qty: Math.max(0.01, l.qty),
            unitIngredientsCost: l.unitIngredientsCost,
            unitWasteCost: l.unitWasteCost,
            unitManufacturingCost: l.unitManufacturingCost,
            unitPackagingCost: l.unitPackagingCost,
            unitTotalCost,
          };
        }),
        notes: offerNotes.trim(),
      });
      setOfferFeedback(
        offerLiveMetrics.isLoss
          ? 'تم حفظ دراسة العرض — تحذير: العرض الحالي يسجل خسارة أو بدون هامش ربح.'
          : 'تم حفظ العرض المربح في القائمة بنجاح.'
      );
      setOfferName('');
      setOfferPrice('');
      setRegularPrice('');
      setExtraWastePct('0');
      setExtraManufacturingCost('0');
      setExtraPackagingCost('10');
      setOfferNotes('');
      setOfferLines([]);
    } catch (err) {
      setOfferError(err instanceof Error ? err.message : 'تعذر حفظ العرض');
    } finally {
      setSavingOffer(false);
    }
  };

  const openAddRecipeModal = (scope: RecipeScope) => {
    setRScope(scope);
    setRCode(
      scope === 'factory_bom'
        ? `BOM-FAC-${recipes.length + 1}`
        : `MNU-RES-${recipes.length + 1}`
    );
    setRName('');
    setRYieldQty(scope === 'factory_bom' ? '100' : '1');
    setRYieldUnit(scope === 'factory_bom' ? 'كجم' : 'وجبة');
    setRLabor(scope === 'factory_bom' ? '1200' : '12');
    setROverhead(scope === 'factory_bom' ? '700' : '8');
    setRWastePct(scope === 'factory_bom' ? '3' : '4');
    setRPackaging(scope === 'factory_bom' ? '80' : '10');
    setRSellingPrice(scope === 'factory_bom' ? '0' : '160');
    const firstItem = items[0];
    setRIngredients(
      firstItem
        ? [
            {
              itemId: firstItem.id,
              itemName: firstItem.name,
              qty: 1,
              unit: firstItem.unit,
              unitCost: firstItem.actualAvgCost,
            },
          ]
        : []
    );
    setShowRecipeModal(true);
  };

  const openEditPricingModal = (rec: RecipeBOM) => {
    setEditingRecipe(rec);
    setEditPricing({
      directLaborCost: String(rec.directLaborCost ?? 0),
      overheadCost: String(rec.overheadCost ?? 0),
      wastePct: String(rec.wastePct ?? 0),
      packagingCost: String(rec.packagingCost ?? 0),
      sellingPrice: String(rec.sellingPrice ?? 0),
    });
  };

  const editModalPreview = useMemo(() => {
    if (!editingRecipe) return null;
    return computeRecipeCost(
      {
        ...editingRecipe,
        directLaborCost: Math.max(0, Number(editPricing.directLaborCost) || 0),
        overheadCost: Math.max(0, Number(editPricing.overheadCost) || 0),
        wastePct: Math.max(0, Number(editPricing.wastePct) || 0),
        packagingCost: Math.max(0, Number(editPricing.packagingCost) || 0),
        sellingPrice: Math.max(0, Number(editPricing.sellingPrice) || 0),
      },
      itemsMap
    );
  }, [editingRecipe, editPricing, itemsMap]);

  const handleSaveEditPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecipe) return;
    setSavingEditRecipe(true);
    try {
      await onUpdateRecipe(editingRecipe.id, {
        directLaborCost: Math.max(0, Number(editPricing.directLaborCost) || 0),
        overheadCost: Math.max(0, Number(editPricing.overheadCost) || 0),
        wastePct: Math.max(0, Number(editPricing.wastePct) || 0),
        packagingCost: Math.max(0, Number(editPricing.packagingCost) || 0),
        sellingPrice: Math.max(0, Number(editPricing.sellingPrice) || 0),
      });
      setEditingRecipe(null);
    } finally {
      setSavingEditRecipe(false);
    }
  };

  const openAddBatchModal = () => {
    const firstFactory = factoryRecipes[0];
    if (firstFactory) {
      setBRecipeId(firstFactory.recipe.id);
      setBPlanned(String(firstFactory.recipe.batchYieldQty));
      setBActualYield(String(firstFactory.recipe.batchYieldQty));
      setBActualMat(String(Math.round(firstFactory.ingredientsCost)));
      setBActualLab(
        String(
          Math.round(
            firstFactory.recipe.directLaborCost + firstFactory.recipe.overheadCost
          )
        )
      );
    }
    setBNotes('');
    setShowBatchModal(true);
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim() || rIngredients.length === 0) return;
    setSavingRecipe(true);
    try {
      await onCreateRecipe({
        code: rCode.trim().slice(0, 40),
        name: rName.trim().slice(0, 120),
        scope: rScope,
        outputItemId: '',
        batchYieldQty: Math.max(0.01, Number(rYieldQty) || 1),
        yieldUnit: rYieldUnit.trim().slice(0, 20) || 'كجم',
        directLaborCost: Math.max(0, Number(rLabor) || 0),
        overheadCost: Math.max(0, Number(rOverhead) || 0),
        wastePct: Math.max(0, Number(rWastePct) || 0),
        packagingCost: Math.max(0, Number(rPackaging) || 0),
        sellingPrice: Math.max(0, Number(rSellingPrice) || 0),
        ingredients: rIngredients.slice(0, 25),
      });
      setShowRecipeModal(false);
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = computedRecipes.find((c) => c.recipe.id === bRecipeId);
    if (!chosen) return;
    setSavingBatch(true);
    const planned = Math.max(0.1, Number(bPlanned) || chosen.recipe.batchYieldQty);
    const ratio = planned / chosen.recipe.batchYieldQty;
    const stdBatchCost = chosen.totalBatchCost * ratio;

    try {
      await onCreateBatch({
        batchCode: `PRD-${periodKey.replace('-', '').slice(2)}-${batches.length + 1}`,
        periodKey,
        recipeId: chosen.recipe.id,
        recipeName: chosen.recipe.name,
        plannedQty: planned,
        actualYieldQty: Math.max(0, Number(bActualYield) || 0),
        standardBatchCost: Math.round(stdBatchCost),
        actualMaterialCost: Math.max(0, Number(bActualMat) || 0),
        actualLaborOverhead: Math.max(0, Number(bActualLab) || 0),
        batchDate: new Date().toISOString().slice(0, 10),
        status: 'in_progress',
        notes: bNotes.trim().slice(0, 240),
      });
      setShowBatchModal(false);
    } finally {
      setSavingBatch(false);
    }
  };

  return (
    <>
    <div className="no-print space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900">
              هندسة الوصفات، التكلفة الشاملة (خامات + هدر + تصنيع + باكدينج)، وحاسبة العروض
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              احسب تكلفة كل منتج كام في المية بدقة مع إضافة نسبة الهدر والتصنيع والباكدينج وسعر البيع، واختبر العروض المجمعة قبل إطلاقها للتأكد هل العرض مربح أم يحقق خسارة.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                onClick={() => setSubTab('factory_bom')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === 'factory_bom'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Factory className="w-3.5 h-3.5" />
                <span>وصفات المصنع ({factoryRecipes.length})</span>
              </button>
              <button
                onClick={() => setSubTab('restaurant_dish')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === 'restaurant_dish'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ChefHat className="w-3.5 h-3.5" />
                <span>أطباق المطاعم ({dishRecipes.length})</span>
              </button>
              <button
                onClick={() => setSubTab('offers')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === 'offers'
                    ? 'bg-amber-600 text-white shadow-xs font-semibold'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Percent className="w-3.5 h-3.5" />
                <span>حاسبة العروض وتكلفة المنتج % ({productOffers.length})</span>
              </button>
              <button
                onClick={() => setSubTab('batches')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === 'batches'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>تشغيلات الإنتاج ({batches.length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {subTab === 'offers' ? (
                <>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة دراسة التكلفة والعروض</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportProductOffersExcel({
                        periodKey,
                        currency,
                        items,
                        recipes,
                        offers: productOffers,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>تصدير Excel للعروض والمنتجات</span>
                  </button>
                </>
              ) : subTab === 'batches' ? (
                <button
                  onClick={openAddBatchModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>تسجيل تشغيلة إنتاج</span>
                </button>
              ) : (
                <button
                  onClick={() =>
                    openAddRecipeModal(
                      subTab === 'factory_bom' ? 'factory_bom' : 'restaurant_dish'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {subTab === 'factory_bom'
                      ? 'إضافة وصفة مصنع'
                      : 'إضافة وجبة مطعم'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 min-h-[180px] bg-slate-900 relative">
          <img
            src="/src/assets/images/syrian_culinary_craft_1795626593581.jpg"
            alt="مكونات وتوابل المطبخ السوري"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {subTab === 'offers' ? (
        <div className="space-y-6">
          {/* A. Single Product What-If Cost % & Price Simulator */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <Calculator className="w-5 h-5 text-amber-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    محاكي تكلفة المنتج % (السعر + الهدر + التصنيع + الباكدينج)
                  </h3>
                  <p className="text-xs text-slate-500">
                    اختر أي منتج أو أدخل التكاليف يدوياً لتعرف تكلفة المنتج كام في المية قبل تعديل السعر أو عمل عرض
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {simSelectedComp && (
                  <button
                    type="button"
                    disabled={savingSimToCard}
                    onClick={handleSaveSimulatorToRecipe}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    {savingSimToCard ? 'جاري الحفظ...' : 'حفظ القيم ببطاقة المنتج'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePushSimulatorToOffer}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  + إرسال لباني العروض
                </button>
              </div>
            </div>

            {simFeedback && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium">
                {simFeedback}
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      اختر المنتج / الوصفة للمحاكاة
                    </label>
                    <select
                      value={simRecipeId}
                      onChange={(e) => handleSelectSimRecipe(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg font-medium"
                    >
                      {computedRecipes.map((c) => (
                        <option key={c.recipe.id} value={c.recipe.id}>
                          {c.recipe.name} ({c.recipe.yieldUnit})
                        </option>
                      ))}
                      <option value="custom">منتج جديد مخصص (إدخال حر)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      اسم المنتج (للعرض المخصص)
                    </label>
                    <input
                      type="text"
                      value={simName}
                      onChange={(e) => setSimName(e.target.value)}
                      placeholder="مثال: وجبة شاورما سوري دوبل"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تكلفة الخامات للوحدة ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={simBaseIngredientsUnit}
                      onChange={(e) => setSimBaseIngredientsUnit(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      نسبة الهدر (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      dir="ltr"
                      value={simWastePct}
                      onChange={(e) => setSimWastePct(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تكلفة التصنيع للوحدة ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={simManufacturingUnit}
                      onChange={(e) => setSimManufacturingUnit(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تكلفة الباكدينج للوحدة ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={simPackagingUnit}
                      onChange={(e) => setSimPackagingUnit(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      سعر البيع العادي ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={simRegularPrice}
                      onChange={(e) => setSimRegularPrice(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-amber-800 mb-1">
                      سعر البيع / العرض المستهدف ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={simTargetPrice}
                      onChange={(e) => setSimTargetPrice(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num font-bold bg-amber-50 border border-amber-400 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="xl:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <span className="font-bold text-slate-900">نتيجة تحليل تكلفة المنتج</span>
                  {simEffectiveValues.isLoss ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-100 text-red-800 border border-red-300 font-bold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>تحذير: السعر ده هيخسرك!</span>
                    </span>
                  ) : simEffectiveValues.isTight ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-100 text-amber-800 border border-amber-300 font-bold">
                      <span>هامش ضيق (حذر)</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>مربح ومناسب للتشغيل</span>
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">الخامات الأساسية:</span>
                    <span className="font-mono-num" dir="ltr">
                      {formatCurrency(simEffectiveValues.ingCost, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      قيمة الهدر ({formatNumber(simEffectiveValues.wastePct, 1)}%):
                    </span>
                    <span className="font-mono-num text-amber-700" dir="ltr">
                      +{formatCurrency(simEffectiveValues.wasteValue, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">التصنيع والتشغيل:</span>
                    <span className="font-mono-num" dir="ltr">
                      +{formatCurrency(simEffectiveValues.mfg, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">الباكدينج والتغليف:</span>
                    <span className="font-mono-num" dir="ltr">
                      +{formatCurrency(simEffectiveValues.pkg, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-slate-900">
                    <span>إجمالي التكلفة عليا (نقطة التعادل):</span>
                    <span className="font-mono-num text-sm" dir="ltr">
                      {formatCurrency(simEffectiveValues.totalCost, currency)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                    <div className="text-[11px] text-slate-500">التكلفة كام في المية %</div>
                    <div
                      className={`text-lg font-bold font-mono-num ${
                        simEffectiveValues.costPct >= 100
                          ? 'text-red-600'
                          : simEffectiveValues.costPct > 55
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                      dir="ltr"
                    >
                      {simEffectiveValues.targetP > 0
                        ? `${formatNumber(simEffectiveValues.costPct, 1)}%`
                        : '—'}
                    </div>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                    <div className="text-[11px] text-slate-500">صافي الربح / الخسارة</div>
                    <div
                      className={`text-lg font-bold font-mono-num ${
                        simEffectiveValues.netProfit > 0
                          ? 'text-emerald-700'
                          : 'text-red-600'
                      }`}
                      dir="ltr"
                    >
                      {formatCurrency(simEffectiveValues.netProfit, currency)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg p-2.5 flex flex-wrap justify-between gap-2">
                  <span>
                    سعر مقترح (35% تكلفة):{' '}
                    <strong className="font-mono-num text-slate-900" dir="ltr">
                      {formatCurrency(simEffectiveValues.priceAt35Pct, currency)}
                    </strong>
                  </span>
                  <span>
                    سعر مقترح (45% تكلفة):{' '}
                    <strong className="font-mono-num text-slate-900" dir="ltr">
                      {formatCurrency(simEffectiveValues.priceAt45Pct, currency)}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* B. Bundle / Multi-Product Promotional Offer Builder */}
          <form
            onSubmit={handleSaveOffer}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                باني وحاسبة العروض الترويجية (هل العرض مربح أم هيخسرني؟)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                جمّع عدة منتجات أو وجبات داخل عرض واحد وأضف هدر وتصنيع وباكدينج العرض لمعرفة التكلفة الإجمالية وصافي الربح أو الخسارة قبل الإعلان
              </p>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-8 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      اسم العرض الترويجي
                    </label>
                    <input
                      required
                      value={offerName}
                      onChange={(e) => setOfferName(e.target.value)}
                      placeholder="مثال: عرض اللمة السوري — 3 وجبات + مشروبات"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      نوع العرض
                    </label>
                    <select
                      value={offerType}
                      onChange={(e) =>
                        setOfferType(e.target.value as 'bundle' | 'single')
                      }
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="bundle">عرض مجمع (كومبو)</option>
                      <option value="single">عرض على منتج مفرد</option>
                    </select>
                  </div>
                </div>

                {/* Add products into the offer */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      مكونات وأصناف العرض ({offerLines.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedAddRecipeId}
                        onChange={(e) => setSelectedAddRecipeId(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {computedRecipes.map((c) => (
                          <option key={c.recipe.id} value={c.recipe.id}>
                            {c.recipe.name} (تكلفة {formatCurrency(c.unitCost, currency)})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAddRecipeLineToOffer}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                      >
                        + إضافة من البطاقات
                      </button>
                      <button
                        type="button"
                        onClick={handleAddCustomLineToOffer}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        + بند مخصص
                      </button>
                    </div>
                  </div>

                  {offerLines.length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-500">
                      لم تُضف أصناف بعد — اختر من بطاقات التصنيع/المطعم أو أضف بنداً مخصصاً.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {offerLines.map((ln, idx) => {
                        const unitTot =
                          ln.unitIngredientsCost +
                          ln.unitWasteCost +
                          ln.unitManufacturingCost +
                          ln.unitPackagingCost;
                        return (
                          <div
                            key={ln.localId}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 grid grid-cols-12 gap-2 items-center text-xs"
                          >
                            <input
                              value={ln.name}
                              onChange={(e) => {
                                const copy = [...offerLines];
                                copy[idx] = { ...copy[idx], name: e.target.value };
                                setOfferLines(copy);
                              }}
                              className="col-span-4 px-2 py-1 border border-slate-300 rounded"
                            />
                            <div className="col-span-2">
                              <input
                                type="number"
                                step="0.1"
                                min="0.1"
                                dir="ltr"
                                title="الكمية"
                                value={ln.qty}
                                onChange={(e) => {
                                  const copy = [...offerLines];
                                  copy[idx] = {
                                    ...copy[idx],
                                    qty: Math.max(0.1, Number(e.target.value) || 0.1),
                                  };
                                  setOfferLines(copy);
                                }}
                                className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num"
                              />
                            </div>
                            <div className="col-span-2">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                dir="ltr"
                                title="خامات"
                                value={ln.unitIngredientsCost}
                                onChange={(e) => {
                                  const copy = [...offerLines];
                                  copy[idx] = {
                                    ...copy[idx],
                                    unitIngredientsCost: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  };
                                  setOfferLines(copy);
                                }}
                                className="w-full px-2 py-1 border border-slate-300 rounded font-mono-num"
                              />
                            </div>
                            <div
                              className="col-span-3 text-left font-mono-num font-semibold text-slate-900"
                              dir="ltr"
                            >
                              {formatCurrency(unitTot * ln.qty, currency)}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setOfferLines(
                                  offerLines.filter((_, i) => i !== idx)
                                )
                              }
                              className="col-span-1 text-slate-400 hover:text-red-600 cursor-pointer flex justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      السعر الأصلي ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={regularPrice}
                      onChange={(e) => setRegularPrice(e.target.value)}
                      placeholder={String(Math.round(offerLiveMetrics.effectiveRegular))}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-amber-800 mb-1">
                      سعر العرض ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      dir="ltr"
                      value={offerPrice}
                      onChange={(e) => setOfferPrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-xs font-mono-num font-bold bg-amber-50 border border-amber-400 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      هدر إضافي (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      dir="ltr"
                      value={extraWastePct}
                      onChange={(e) => setExtraWastePct(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تصنيع إضافي ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={extraManufacturingCost}
                      onChange={(e) => setExtraManufacturingCost(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      باكدينج العرض ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={extraPackagingCost}
                      onChange={(e) => setExtraPackagingCost(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <input
                  type="text"
                  maxLength={240}
                  value={offerNotes}
                  onChange={(e) => setOfferNotes(e.target.value)}
                  placeholder="ملاحظات الحملة أو شروط العرض..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="xl:col-span-4 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4 text-xs">
                <div className="space-y-3">
                  <div className="font-bold text-slate-900 border-b border-slate-200 pb-2">
                    قرار ربحية العرض التلقائي
                  </div>

                  {offerLines.length > 0 && Number(offerPrice) > 0 ? (
                    offerLiveMetrics.isLoss ? (
                      <div className="p-3 bg-red-50 border border-red-300 rounded-lg text-red-800 font-bold flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>تحذير: العرض ده هيخسرك! التكلفة أكبر من سعر العرض</span>
                      </div>
                    ) : (
                      <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg text-emerald-800 font-bold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>العرض مربح ويحقق هامش صافي موجب</span>
                      </div>
                    )
                  ) : (
                    <div className="p-3 bg-white border border-slate-200 rounded-lg text-slate-500">
                      أضف المنتجات وسعر العرض ليظهر القرار الفوري.
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-600">تكلفة مكونات العرض:</span>
                      <span className="font-mono-num" dir="ltr">
                        {formatCurrency(offerLiveMetrics.linesCostSum, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">تكلفة الهدر الإضافي:</span>
                      <span className="font-mono-num" dir="ltr">
                        {formatCurrency(offerLiveMetrics.extraWasteCost, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">تصنيع وباكدينج إضافي:</span>
                      <span className="font-mono-num" dir="ltr">
                        {formatCurrency(
                          (Number(extraManufacturingCost) || 0) +
                            (Number(extraPackagingCost) || 0),
                          currency
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-200">
                      <span>إجمالي التكلفة عليا للعرض:</span>
                      <span className="font-mono-num text-sm" dir="ltr">
                        {formatCurrency(offerLiveMetrics.totalCost, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold pt-1">
                      <span>نسبة التكلفة %:</span>
                      <span
                        className={`font-mono-num text-base ${
                          offerLiveMetrics.costPct >= 100
                            ? 'text-red-600'
                            : offerLiveMetrics.costPct > 55
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                        dir="ltr"
                      >
                        {Number(offerPrice) > 0
                          ? `${formatNumber(offerLiveMetrics.costPct, 1)}%`
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold">
                      <span>صافي ربح / خسارة العرض:</span>
                      <span
                        className={`font-mono-num text-base ${
                          offerLiveMetrics.netProfit > 0
                            ? 'text-emerald-700'
                            : 'text-red-600'
                        }`}
                        dir="ltr"
                      >
                        {Number(offerPrice) > 0
                          ? formatCurrency(offerLiveMetrics.netProfit, currency)
                          : '—'}
                      </span>
                    </div>
                    {offerLiveMetrics.discountPct > 0 && (
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>نسبة الخصم للعميل:</span>
                        <span className="font-mono-num" dir="ltr">
                          {formatNumber(offerLiveMetrics.discountPct, 1)}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {offerError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded text-red-700">
                    {offerError}
                  </div>
                )}
                {offerFeedback && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-800">
                    {offerFeedback}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingOffer}
                  className="w-full py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {savingOffer ? 'جاري الحفظ...' : 'حفظ العرض في سجل العروض'}
                </button>
              </div>
            </div>
          </form>

          {/* C. Saved Product Offers List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  سجل العروض المحفوظة وتقييم الربحية ({productOffers.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  مقارنة فورية بين العروض المربحة والعروض الخاسرة
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse min-w-[960px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">العرض ومكوناته</th>
                    <th className="py-3 px-3 text-left">السعر الأصلي</th>
                    <th className="py-3 px-3 text-left">سعر العرض</th>
                    <th className="py-3 px-3 text-left">هدر وتصنيع وباكدينج</th>
                    <th className="py-3 px-3 text-left">إجمالي التكلفة عليا</th>
                    <th className="py-3 px-3 text-left">نسبة التكلفة %</th>
                    <th className="py-3 px-3 text-left">صافي الربح / الخسارة</th>
                    <th className="py-3 px-3 text-center">القرار</th>
                    <th className="py-3 px-4 text-center">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productOffers.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        لا توجد عروض محفوظة حتى الآن.
                      </td>
                    </tr>
                  ) : (
                    productOffers.map((off) => (
                      <tr key={off.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{off.name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {off.lines.map((l) => `${l.name} × ${l.qty}`).join(' + ')}
                          </div>
                          {off.notes && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {off.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-left font-mono-num text-slate-600" dir="ltr">
                          {formatCurrency(off.regularPrice, currency)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono-num font-bold text-slate-900" dir="ltr">
                          {formatCurrency(off.offerPrice, currency)}
                        </td>
                        <td className="py-3 px-3 text-left font-mono-num text-slate-600" dir="ltr">
                          +{formatCurrency(
                            off.extraWasteCost +
                              off.extraManufacturingCost +
                              off.extraPackagingCost,
                            currency
                          )}
                        </td>
                        <td className="py-3 px-3 text-left font-mono-num font-bold text-slate-900" dir="ltr">
                          {formatCurrency(off.totalCost, currency)}
                        </td>
                        <td
                          className={`py-3 px-3 text-left font-mono-num font-bold ${
                            off.costPct >= 100
                              ? 'text-red-600'
                              : off.costPct > 55
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                          dir="ltr"
                        >
                          {formatNumber(off.costPct, 1)}%
                        </td>
                        <td
                          className={`py-3 px-3 text-left font-mono-num font-bold ${
                            off.netProfit > 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                          dir="ltr"
                        >
                          {formatCurrency(off.netProfit, currency)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {off.isLoss ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold">
                              <AlertTriangle className="w-3 h-3" />
                              <span>خسارة — مرفوض</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>مربح</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => onDeleteProductOffer(off.id)}
                            title="حذف العرض"
                            className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : subTab !== 'batches' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {(subTab === 'factory_bom' ? factoryRecipes : dishRecipes).map((item) => {
            const { recipe } = item;
            return (
              <div
                key={recipe.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 font-mono-num">
                        {recipe.code} · كمية الإنتاج: {recipe.batchYieldQty} {recipe.yieldUnit}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-0.5">
                        {recipe.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditPricingModal(recipe)}
                        title="تعديل السعر والهدر والتصنيع والباكدينج"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>السعر والهدر</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectSimRecipe(recipe.id);
                          setSubTab('offers');
                        }}
                        title="محاكاة في حاسبة العروض"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg cursor-pointer"
                      >
                        <Percent className="w-3 h-3" />
                        <span>اختبار عرض</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecipe(recipe.id)}
                        title="حذف الوصفة"
                        className="p-1.5 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="border border-slate-100 rounded-lg overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="bg-slate-50 text-slate-600 border-b border-slate-100">
                          <th className="py-2 px-3">المكون / الخامة</th>
                          <th className="py-2 px-2 text-left">الكمية</th>
                          <th className="py-2 px-2 text-left">تكلفة الوحدة</th>
                          <th className="py-2 px-3 text-left">الإجمالي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recipe.ingredients.map((ing, idx) => {
                          const live = itemsMap.get(ing.itemId);
                          const effectiveUnitCost = live ? live.actualAvgCost : ing.unitCost;
                          return (
                            <tr key={`${ing.itemId}-${idx}`}>
                              <td className="py-2 px-3 font-medium text-slate-800">
                                {live?.name || ing.itemName}
                              </td>
                              <td className="py-2 px-2 text-left font-mono-num tabular-nums text-slate-600" dir="ltr">
                                {formatNumber(ing.qty)} {ing.unit}
                              </td>
                              <td className="py-2 px-2 text-left font-mono-num tabular-nums text-slate-600" dir="ltr">
                                {formatCurrency(effectiveUnitCost, currency)}
                              </td>
                              <td className="py-2 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900" dir="ltr">
                                {formatCurrency(ing.qty * effectiveUnitCost, currency)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">خامات</div>
                    <div className="font-mono-num tabular-nums font-semibold text-slate-900 mt-0.5" dir="ltr">
                      {formatCurrency(item.ingredientsCost, currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">
                      هدر ({formatNumber(recipe.wastePct ?? 0, 1)}%)
                    </div>
                    <div className="font-mono-num tabular-nums font-semibold text-amber-700 mt-0.5" dir="ltr">
                      {formatCurrency(item.wasteCost, currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">تصنيع وتشغيل</div>
                    <div className="font-mono-num tabular-nums font-semibold text-slate-900 mt-0.5" dir="ltr">
                      {formatCurrency(item.manufacturingCost, currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">باكدينج</div>
                    <div className="font-mono-num tabular-nums font-semibold text-slate-900 mt-0.5" dir="ltr">
                      {formatCurrency(item.packagingCost, currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">
                      تكلفة {recipe.scope === 'factory_bom' ? `الـ ${recipe.yieldUnit}` : 'الوجبة'}
                    </div>
                    <div className="font-mono-num tabular-nums font-bold text-amber-700 text-sm mt-0.5" dir="ltr">
                      {formatCurrency(item.unitCost, currency)}
                    </div>
                  </div>
                  {recipe.sellingPrice > 0 ? (
                    <div>
                      <div className="text-slate-500">
                        البيع ({formatNumber(item.foodCostPct, 1)}% تكلفة)
                      </div>
                      <div className="font-mono-num tabular-nums font-bold text-emerald-700 text-sm mt-0.5" dir="ltr">
                        {formatCurrency(recipe.sellingPrice, currency)}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-slate-500">إجمالي التشغيلة</div>
                      <div className="font-mono-num tabular-nums font-bold text-slate-900 text-sm mt-0.5" dir="ltr">
                        {formatCurrency(item.totalBatchCost, currency)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">كود التشغيلة والمنتج</th>
                  <th className="py-3 px-3 text-left">الكمية المخططة</th>
                  <th className="py-3 px-3 text-left">الإنتاج الفعلي (التصافي)</th>
                  <th className="py-3 px-3 text-left">التكلفة المعيارية</th>
                  <th className="py-3 px-3 text-left">التكلفة الفعلية</th>
                  <th className="py-3 px-3 text-left">انحراف التشغيلة</th>
                  <th className="py-3 px-4 text-center">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {batches.map((b) => {
                  const actualTotal = b.actualMaterialCost + b.actualLaborOverhead;
                  const variance = actualTotal - b.standardBatchCost;
                  const yieldPct = b.plannedQty > 0 ? (b.actualYieldQty / b.plannedQty) * 100 : 0;
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{b.recipeName}</div>
                        <div className="text-xs text-slate-500">
                          {b.batchCode} · {b.batchDate} · {b.notes || 'بدون ملاحظات'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                        {formatNumber(b.plannedQty)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num tabular-nums font-medium text-slate-900" dir="ltr">
                        {formatNumber(b.actualYieldQty)}{' '}
                        <span className="text-xs text-slate-500">({formatNumber(yieldPct, 1)}%)</span>
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num tabular-nums text-slate-700" dir="ltr">
                        {formatCurrency(b.standardBatchCost, currency)}
                      </td>
                      <td className="py-3 px-3 text-left font-mono-num tabular-nums font-semibold text-slate-900" dir="ltr">
                        {formatCurrency(actualTotal, currency)}
                      </td>
                      <td
                        className={`py-3 px-3 text-left font-mono-num tabular-nums font-semibold ${
                          variance > 0 ? 'text-red-600' : 'text-emerald-600'
                        }`}
                        dir="ltr"
                      >
                        {variance > 0 ? '+' : ''}
                        {formatCurrency(variance, currency)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {b.status === 'completed' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>مكتملة</span>
                          </span>
                        ) : (
                          <button
                            onClick={() => onCompleteBatch(b.id)}
                            className="px-3 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                          >
                            إغلاق التشغيلة
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quick Edit Cost & Pricing Modal */}
      {editingRecipe && editModalPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  تعديل تكاليف وتسعير: {editingRecipe.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingRecipe.code} · الناتج: {editingRecipe.batchYieldQty}{' '}
                  {editingRecipe.yieldUnit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRecipe(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditPricing} className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    نسبة الهدر (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    dir="ltr"
                    value={editPricing.wastePct}
                    onChange={(e) =>
                      setEditPricing({ ...editPricing, wastePct: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    تكلفة الباكدينج الإجمالية ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={editPricing.packagingCost}
                    onChange={(e) =>
                      setEditPricing({
                        ...editPricing,
                        packagingCost: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    عمالة التصنيع المباشرة ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={editPricing.directLaborCost}
                    onChange={(e) =>
                      setEditPricing({
                        ...editPricing,
                        directLaborCost: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    مصاريف التشغيل ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={editPricing.overheadCost}
                    onChange={(e) =>
                      setEditPricing({
                        ...editPricing,
                        overheadCost: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-semibold text-amber-800 mb-1">
                    سعر بيع الوحدة ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={editPricing.sellingPrice}
                    onChange={(e) =>
                      setEditPricing({
                        ...editPricing,
                        sellingPrice: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-amber-300 bg-amber-50/40 rounded-lg font-mono-num font-bold"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">تكلفة الوحدة</div>
                  <div className="font-mono-num font-bold text-slate-900" dir="ltr">
                    {formatCurrency(editModalPreview.unitCost, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">التكلفة %</div>
                  <div className="font-mono-num font-bold text-amber-700" dir="ltr">
                    {editModalPreview.recipe.sellingPrice > 0
                      ? `${formatNumber(editModalPreview.foodCostPct, 1)}%`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">ربح الوحدة</div>
                  <div
                    className={`font-mono-num font-bold ${
                      editModalPreview.grossMarginValue >= 0
                        ? 'text-emerald-700'
                        : 'text-red-600'
                    }`}
                    dir="ltr"
                  >
                    {editModalPreview.recipe.sellingPrice > 0
                      ? formatCurrency(editModalPreview.grossMarginValue, currency)
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRecipe(null)}
                  className="px-4 py-2 text-xs text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingEditRecipe}
                  className="px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  {savingEditRecipe ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showRecipeModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                {rScope === 'factory_bom' ? 'إضافة وصفة تصنيع بالمصنع' : 'إضافة وصفة طبق للمطعم'}
              </h3>
              <button
                onClick={() => setShowRecipeModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRecipe} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">الكود</label>
                  <input
                    required
                    value={rCode}
                    onChange={(e) => setRCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم الوصفة / الطبق
                  </label>
                  <input
                    required
                    placeholder="مثال: تشغيلة صوص ثومية 25 كجم"
                    value={rName}
                    onChange={(e) => setRName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    كمية الناتج
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={rYieldQty}
                    onChange={(e) => setRYieldQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">الوحدة</label>
                  <input
                    required
                    value={rYieldUnit}
                    onChange={(e) => setRYieldUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    نسبة الهدر (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={rWastePct}
                    onChange={(e) => setRWastePct(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الباكدينج والتغليف
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rPackaging}
                    onChange={(e) => setRPackaging(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    عمالة مباشرة
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rLabor}
                    onChange={(e) => setRLabor(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    مصاريف تشغيل
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rOverhead}
                    onChange={(e) => setROverhead(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    سعر البيع
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rSellingPrice}
                    onChange={(e) => setRSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">المكونات والخامات</span>
                  <button
                    type="button"
                    onClick={() => {
                      const first = items[0];
                      if (!first) return;
                      setRIngredients([
                        ...rIngredients,
                        {
                          itemId: first.id,
                          itemName: first.name,
                          qty: 1,
                          unit: first.unit,
                          unitCost: first.actualAvgCost,
                        },
                      ]);
                    }}
                    className="text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
                  >
                    + إضافة مكون
                  </button>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {rIngredients.map((ing, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        value={ing.itemId}
                        onChange={(e) => {
                          const found = items.find((i) => i.id === e.target.value);
                          if (!found) return;
                          const copy = [...rIngredients];
                          copy[idx] = {
                            itemId: found.id,
                            itemName: found.name,
                            qty: copy[idx].qty,
                            unit: found.unit,
                            unitCost: found.actualAvgCost,
                          };
                          setRIngredients(copy);
                        }}
                        className="col-span-6 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      >
                        {items.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} ({it.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={ing.qty}
                        onChange={(e) => {
                          const copy = [...rIngredients];
                          copy[idx] = {
                            ...copy[idx],
                            qty: Math.max(0.001, Number(e.target.value) || 0.001),
                          };
                          setRIngredients(copy);
                        }}
                        className="col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-num"
                      />
                      <span className="col-span-2 text-xs text-slate-500 truncate">
                        {ing.unit}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (rIngredients.length <= 1) return;
                          setRIngredients(rIngredients.filter((_, i) => i !== idx));
                        }}
                        className="col-span-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRecipeModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingRecipe}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  {savingRecipe ? 'جاري الحفظ...' : 'حفظ الوصفة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">تسجيل تشغيلة إنتاج بالمصنع</h3>
              <button
                onClick={() => setShowBatchModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBatch} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  وصفة التصنيع (BOM)
                </label>
                <select
                  required
                  value={bRecipeId}
                  onChange={(e) => setBRecipeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {factoryRecipes.map((f) => (
                    <option key={f.recipe.id} value={f.recipe.id}>
                      {f.recipe.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الكمية المخططة
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={bPlanned}
                    onChange={(e) => setBPlanned(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الناتج الفعلي (التصافي)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={bActualYield}
                    onChange={(e) => setBActualYield(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    تكلفة الخامات الفعلية
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={bActualMat}
                    onChange={(e) => setBActualMat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    العمالة والمصاريف الفعلية
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={bActualLab}
                    onChange={(e) => setBActualLab(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ملاحظات</label>
                <input
                  type="text"
                  maxLength={240}
                  value={bNotes}
                  onChange={(e) => setBNotes(e.target.value)}
                  placeholder="تفاصيل التصافي أو أسباب الهدر..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowBatchModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingBatch}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  {savingBatch ? 'جاري التسجيل...' : 'حفظ التشغيلة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>

    {/* Dedicated Print-Only Costing & Offers Study */}
    <div className="print-only bg-white text-black p-6 space-y-5" dir="rtl">
      <div className="flex items-center justify-between border-b-2 border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
            alt="شعار أبو فارس السوري"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-lg object-cover border border-slate-300"
          />
          <div>
            <h2 className="text-lg font-bold">
              كشف تسعير المنتجات والعروض وتكلفة كل منتج % — {periodKey}
            </h2>
            <p className="text-xs text-slate-600">
              مصنع ومطاعم أبو فارس السوري · خامات + هدر + تصنيع + باكدينج
            </p>
          </div>
        </div>
        <div className="text-xs text-left text-slate-600">
          <div>تاريخ الطباعة: {new Date().toLocaleDateString('ar-EG')}</div>
          <div>العملة: {currency}</div>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-bold">1) تكلفة المنتجات المفردة (خامات + هدر + تصنيع + باكدينج)</h3>
        <table className="w-full text-right text-[11px] border-collapse border border-slate-400">
          <thead>
            <tr className="bg-slate-100">
              <th className="p-1.5 border border-slate-400">المنتج</th>
              <th className="p-1.5 border border-slate-400">خامات</th>
              <th className="p-1.5 border border-slate-400">هدر (%)</th>
              <th className="p-1.5 border border-slate-400">تصنيع</th>
              <th className="p-1.5 border border-slate-400">باكدينج</th>
              <th className="p-1.5 border border-slate-400">تكلفة الوحدة</th>
              <th className="p-1.5 border border-slate-400">سعر البيع</th>
              <th className="p-1.5 border border-slate-400">التكلفة %</th>
            </tr>
          </thead>
          <tbody>
            {computedRecipes.map((c) => (
              <tr key={c.recipe.id}>
                <td className="p-1.5 border border-slate-400">{c.recipe.name}</td>
                <td className="p-1.5 border border-slate-400 font-mono-num">{formatCurrency(c.ingredientsCost, currency)}</td>
                <td className="p-1.5 border border-slate-400 font-mono-num">
                  {formatNumber(c.recipe.wastePct ?? 0, 1)}% ({formatCurrency(c.wasteCost, currency)})
                </td>
                <td className="p-1.5 border border-slate-400 font-mono-num">{formatCurrency(c.manufacturingCost, currency)}</td>
                <td className="p-1.5 border border-slate-400 font-mono-num">{formatCurrency(c.packagingCost, currency)}</td>
                <td className="p-1.5 border border-slate-400 font-mono-num font-bold">{formatCurrency(c.unitCost, currency)}</td>
                <td className="p-1.5 border border-slate-400 font-mono-num">{c.recipe.sellingPrice > 0 ? formatCurrency(c.recipe.sellingPrice, currency) : 'داخلي'}</td>
                <td className="p-1.5 border border-slate-400 font-mono-num font-bold">
                  {c.recipe.sellingPrice > 0 ? `${formatNumber(c.foodCostPct, 1)}%` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {productOffers.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-bold">2) دراسة العروض الترويجية وقرار الربحية</h3>
          <table className="w-full text-right text-[11px] border-collapse border border-slate-400">
            <thead>
              <tr className="bg-slate-100">
                <th className="p-1.5 border border-slate-400">العرض</th>
                <th className="p-1.5 border border-slate-400">المكونات</th>
                <th className="p-1.5 border border-slate-400">سعر العرض</th>
                <th className="p-1.5 border border-slate-400">إجمالي التكلفة عليا</th>
                <th className="p-1.5 border border-slate-400">نسبة التكلفة %</th>
                <th className="p-1.5 border border-slate-400">الربح / الخسارة</th>
                <th className="p-1.5 border border-slate-400">القرار</th>
              </tr>
            </thead>
            <tbody>
              {productOffers.map((off) => (
                <tr key={off.id}>
                  <td className="p-1.5 border border-slate-400 font-bold">{off.name}</td>
                  <td className="p-1.5 border border-slate-400">{off.lines.map((l) => `${l.name} × ${l.qty}`).join(' + ')}</td>
                  <td className="p-1.5 border border-slate-400 font-mono-num">{formatCurrency(off.offerPrice, currency)}</td>
                  <td className="p-1.5 border border-slate-400 font-mono-num">{formatCurrency(off.totalCost, currency)}</td>
                  <td className="p-1.5 border border-slate-400 font-mono-num font-bold">{formatNumber(off.costPct, 1)}%</td>
                  <td className="p-1.5 border border-slate-400 font-mono-num">{formatCurrency(off.netProfit, currency)}</td>
                  <td className="p-1.5 border border-slate-400 font-bold">{off.isLoss ? 'خسارة — مرفوض' : 'مربح'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </>
  );
};
