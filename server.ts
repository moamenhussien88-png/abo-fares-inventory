import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import {
  buildInitialFactoryData,
  hashPassword,
  loadServerDb,
  saveServerDb,
  verifyPassword,
} from './server/db.ts';
import type {
  ServerBranchAdditionType,
  ServerBranchOrder,
  ServerBranchOrderLine,
  ServerBranchStockAddition,
  ServerBranchStocktake,
  ServerBranchStocktakeFrequency,
  ServerBranchStocktakeLine,
  ServerDbSchema,
  ServerInventoryCountRecord,
  ServerInventoryItem,
  ServerOverloadEntry,
  ServerProductOffer,
  ServerProductOfferLine,
  ServerProductionBatch,
  ServerPurchaseInvoice,
  ServerRecipeBOM,
  ServerUserRecord,
  ServerUserRole,
  ServerWarehouse,
  ServerWarehouseTransfer,
} from './server/db.ts';

const PORT = 3000;
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface SessionPayload {
  uid: string;
  username: string;
  role: ServerUserRole;
  assignedWarehouseId?: string;
  tokenVersion: number;
  iat: number;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: {
    id: string;
    username: string;
    displayName: string;
    role: ServerUserRole;
    assignedWarehouseId?: string;
  };
}

let db: ServerDbSchema = loadServerDb();

function persistDb() {
  saveServerDb(db);
}

function stripOuterQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getEnvOwnerConfig() {
  const passcode = stripOuterQuotes(process.env.OWNER_PASSCODE || '');
  const username = sanitizeUsername(
    stripOuterQuotes(process.env.OWNER_USERNAME || 'owner')
  );
  return {
    configured: passcode.length > 0,
    username: username || 'owner',
    passcode,
  };
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function verifyPasswordForLogin(inputPassword: string, storedHash: string): boolean {
  if (verifyPassword(inputPassword, storedHash)) return true;
  const trimmed = inputPassword.trim();
  if (trimmed.length > 0 && trimmed !== inputPassword) {
    return verifyPassword(trimmed, storedHash);
  }
  return false;
}

function createSessionToken(payload: Omit<SessionPayload, 'iat' | 'exp'>): string {
  const now = Date.now();
  const fullPayload: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  try {
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const decoded = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!decoded || typeof decoded.uid !== 'string' || decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

// Simple in-memory login rate limiter (10 attempts per 5 minutes per IP + username)
const loginAttempts = new Map<string, number[]>();
function isLoginRateLimited(key: string): boolean {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < windowMs);
  loginAttempts.set(key, recent);
  return recent.length >= 10;
}
function recordFailedLogin(key: string) {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < windowMs);
  recent.push(now);
  loginAttempts.set(key, recent);
}
function clearLoginAttempts(key: string) {
  loginAttempts.delete(key);
}

function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'انتهت الجلسة، يرجى إعادة تسجيل الدخول' });
    return;
  }

  const envOwner = getEnvOwnerConfig();
  if (decoded.uid === 'env_owner' && envOwner.configured) {
    req.authUser = {
      id: 'env_owner',
      username: envOwner.username,
      displayName: 'الأونر — الإدارة العليا',
      role: 'owner',
    };
    next();
    return;
  }

  const user = db.users.find((u) => u.id === decoded.uid);
  if (!user || !user.isActive || user.tokenVersion !== decoded.tokenVersion) {
    res.status(401).json({ error: 'الحساب موقوف أو تم تحديث بيانات الدخول' });
    return;
  }

  req.authUser = {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    assignedWarehouseId: user.assignedWarehouseId,
  };
  next();
}

function isBranchScopedRole(role: ServerUserRole): boolean {
  return role === 'warehouse_staff' || role === 'branch_manager';
}

function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const u = req.authUser;
  if (!u || (u.role !== 'owner' && u.role !== 'accountant')) {
    res.status(403).json({ error: 'هذه الصلاحية مخصصة للأونر ومدير الحسابات فقط' });
    return;
  }
  next();
}

function toSafeStaffSummary(u: ServerUserRecord) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    assignedWarehouseId: u.assignedWarehouseId,
    isActive: u.isActive,
    createdAt: u.createdAt,
  };
}

function toAsciiDigits(str: string): string {
  return str
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function sanitizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return toAsciiDigits(raw).trim().replace(/^@+/, '').toLowerCase();
}

function isValidUsernameFormat(username: string): boolean {
  return /^[a-z0-9._-]{3,40}$/.test(username);
}

const VALID_CATEGORIES = new Set([
  'لحوم ودواجن',
  'حبوب وبقوليات',
  'زيوت وطحينة',
  'بهارات وإضافات',
  'منتجات مصنعة',
  'تغليف ومستهلكات',
]);

const VALID_VARIANCE_REASONS = new Set([
  'none',
  'prep_waste',
  'spoilage',
  'count_error',
  'unrecorded_issue',
  'evaporation',
]);

const VALID_OVERLOAD_CATEGORIES = new Set([
  'material_excess',
  'labor_overtime',
  'utilities_energy',
  'maintenance_emergency',
  'logistics_extra',
]);

const FACTORY_MAIN_WAREHOUSE_ID = 'wh_abufares_abis';

function sanitizeBranchOrderForBranch(order: ServerBranchOrder): ServerBranchOrder {
  const isFinished =
    order.status === 'received' || order.status === 'shortage_reported';
  return {
    ...order,
    status: isFinished ? 'received' : order.status,
    lines: order.lines.map(({ factoryAvailableSnapshot: _omit, ...rest }) => ({
      ...rest,
      dispatchedQty: 0,
    })),
  };
}

function sanitizeInvoiceImageData(
  raw: unknown
): { ok: true; value?: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'صيغة صورة الفاتورة غير صالحة' };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (trimmed.length > 2_000_000) {
    return { ok: false, error: 'حجم صورة الفاتورة يتجاوز الحد المسموح (1.5 ميجابايت)' };
  }
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return { ok: false, error: 'يجب أن تكون صورة الفاتورة بصيغة JPG أو PNG أو WebP' };
  }
  return { ok: true, value: trimmed };
}

function computePurchaseMetrics(params: {
  quantity: number;
  purchaseUnitPrice: number;
  extraExpenses: number;
  sellingUnitPrice: number;
}) {
  const qty = Math.max(0, params.quantity);
  const purUnit = Math.max(0, params.purchaseUnitPrice);
  const extra = Math.max(0, params.extraExpenses);
  const sellUnit = Math.max(0, params.sellingUnitPrice);

  const totalPurchaseCost = Number((qty * purUnit + extra).toFixed(2));
  const totalSellingValue = Number((qty * sellUnit).toFixed(2));
  const effectiveUnitCost =
    qty > 0 ? Number((totalPurchaseCost / qty).toFixed(2)) : 0;
  const costPct =
    totalSellingValue > 0
      ? Number(((totalPurchaseCost / totalSellingValue) * 100).toFixed(2))
      : 0;
  const netMarginValue = Number((totalSellingValue - totalPurchaseCost).toFixed(2));

  return {
    totalPurchaseCost,
    totalSellingValue,
    effectiveUnitCost,
    costPct,
    netMarginValue,
  };
}

function getFactoryWarehouseId(): string {
  const main = db.warehouses.find((w) => w.id === FACTORY_MAIN_WAREHOUSE_ID);
  if (main) return main.id;
  const anyFactory = db.warehouses.find(
    (w) => w.type === 'factory_finished' || w.type === 'factory_raw'
  );
  return anyFactory?.id || db.warehouses[0]?.id || FACTORY_MAIN_WAREHOUSE_ID;
}

function applyCountInventoryDelta(params: {
  warehouseId: string;
  periodKey: string;
  itemId: string;
  purchasesInDelta?: number;
  transfersOutDelta?: number;
  actualEndingDelta?: number;
  setActualEndingIfCreated?: number;
  updatedBy: string;
}) {
  const {
    warehouseId,
    periodKey,
    itemId,
    purchasesInDelta = 0,
    transfersOutDelta = 0,
    actualEndingDelta = 0,
    setActualEndingIfCreated,
    updatedBy,
  } = params;

  const existingIdx = db.counts.findIndex(
    (c) =>
      c.warehouseId === warehouseId &&
      c.periodKey === periodKey &&
      c.itemId === itemId
  );

  if (existingIdx >= 0) {
    const existing = db.counts[existingIdx];
    if (existing.status !== 'open') return;
    db.counts[existingIdx] = {
      ...existing,
      purchasesInQty: Math.max(0, existing.purchasesInQty + purchasesInDelta),
      transfersOutQty: Math.max(0, existing.transfersOutQty + transfersOutDelta),
      actualEndingQty: Math.max(0, existing.actualEndingQty + actualEndingDelta),
      lastUpdatedBy: updatedBy,
    };
    return;
  }

  const catalogItem = db.items.find((i) => i.id === itemId);
  if (!catalogItem) return;

  db.counts.push({
    id: `cnt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ownerId: 'abufares_factory',
    periodKey,
    warehouseId,
    itemId,
    unitCost: catalogItem.actualAvgCost || catalogItem.standardCost || 0,
    openingQty: 0,
    purchasesInQty: Math.max(0, purchasesInDelta),
    transfersOutQty: Math.max(0, transfersOutDelta),
    theoreticalUsageQty: 0,
    actualEndingQty:
      setActualEndingIfCreated !== undefined
        ? Math.max(0, setActualEndingIfCreated)
        : Math.max(0, actualEndingDelta),
    varianceReason: 'none',
    notes: '',
    status: 'open',
    lastUpdatedBy: updatedBy,
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // ------------------------------------------------------------------
  // Auth Routes
  // ------------------------------------------------------------------
  app.get('/api/auth/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const envOwner = getEnvOwnerConfig();
    const hasOwner = db.users.some((u) => u.role === 'owner' && u.isActive);
    res.json({
      initialized: envOwner.configured || hasOwner,
      envOwnerConfigured: envOwner.configured,
      ownerUsernameHint: envOwner.configured ? envOwner.username : undefined,
    });
  });

  app.post('/api/auth/bootstrap-owner', (req, res) => {
    const envOwner = getEnvOwnerConfig();
    const hasOwner = db.users.some((u) => u.role === 'owner');
    if (envOwner.configured || hasOwner) {
      res.status(409).json({ error: 'تم إعداد حساب الأونر مسبقاً' });
      return;
    }

    const username = sanitizeUsername(req.body?.username);
    const displayName =
      typeof req.body?.displayName === 'string'
        ? req.body.displayName.trim().slice(0, 80)
        : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidUsernameFormat(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون بالإنجليزية (3–40 حرفاً: حروف أو أرقام أو . _ -)',
      });
      return;
    }
    if (!displayName || displayName.length < 2) {
      res.status(400).json({ error: 'يرجى كتابة الاسم الكامل للأونر أو مدير الحسابات' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 6 أحرف' });
      return;
    }

    const ownerRecord: ServerUserRecord = {
      id: `usr_owner_${crypto.randomBytes(6).toString('hex')}`,
      username,
      displayName,
      passwordHash: hashPassword(password),
      role: 'owner',
      isActive: true,
      tokenVersion: 1,
      createdAt: new Date().toISOString(),
    };
    db.users.push(ownerRecord);
    persistDb();

    const token = createSessionToken({
      uid: ownerRecord.id,
      username: ownerRecord.username,
      role: ownerRecord.role,
      tokenVersion: ownerRecord.tokenVersion,
    });

    res.status(201).json({
      token,
      user: {
        id: ownerRecord.id,
        username: ownerRecord.username,
        displayName: ownerRecord.displayName,
        role: ownerRecord.role,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = sanitizeUsername(req.body?.username);
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    const attemptKey = `${req.ip || 'unknown'}:${username}`;

    if (isLoginRateLimited(attemptKey)) {
      res
        .status(429)
        .json({ error: 'محاولات دخول متكررة، يرجى الانتظار 5 دقائق' });
      return;
    }

    if (!username || !password) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
      return;
    }

    const envOwner = getEnvOwnerConfig();
    if (
      envOwner.configured &&
      username === envOwner.username &&
      (constantTimeStringMatch(password, envOwner.passcode) ||
        (password.trim().length > 0 &&
          constantTimeStringMatch(password.trim(), envOwner.passcode)))
    ) {
      clearLoginAttempts(attemptKey);
      const token = createSessionToken({
        uid: 'env_owner',
        username: envOwner.username,
        role: 'owner',
        tokenVersion: 1,
      });
      res.json({
        token,
        user: {
          id: 'env_owner',
          username: envOwner.username,
          displayName: 'الأونر — الإدارة العليا',
          role: 'owner',
        },
      });
      return;
    }

    const user = db.users.find((u) => sanitizeUsername(u.username) === username);
    if (!user || !verifyPasswordForLogin(password, user.passwordHash)) {
      recordFailedLogin(attemptKey);
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({
        error: 'تم إيقاف هذا الحساب من قبل الأونر أو مدير الحسابات',
      });
      return;
    }

    clearLoginAttempts(attemptKey);
    const token = createSessionToken({
      uid: user.id,
      username: user.username,
      role: user.role,
      assignedWarehouseId: user.assignedWarehouseId,
      tokenVersion: user.tokenVersion,
    });

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        assignedWarehouseId: user.assignedWarehouseId,
      },
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // ------------------------------------------------------------------
  // Workspace Data (Strict Server-Side Role & Warehouse Isolation)
  // ------------------------------------------------------------------
  app.get('/api/workspace', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const periodKey =
      typeof req.query.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(req.query.periodKey)
        ? req.query.periodKey
        : '2026-11';

    if (user.role === 'owner' || user.role === 'accountant') {
      res.json({
        role: user.role,
        warehouses: db.warehouses,
        items: db.items,
        counts: db.counts,
        recipes: db.recipes,
        transfers: db.transfers,
        batches: db.batches,
        overloadEntries: db.overloadEntries,
        branchStocktakes: db.branchStocktakes,
        branchOrders: db.branchOrders,
        branchAdditions: db.branchAdditions,
        purchases: db.purchases,
        productOffers: db.productOffers,
        staffUsers: db.users.map(toSafeStaffSummary),
      });
      return;
    }

    // Strict Upload-Only Accounting Clerk Projection:
    // ZERO existing invoices, ZERO invoice images, ZERO selling prices/margins,
    // ZERO cost comparisons, ZERO stocktakes/recipes/offers.
    if (user.role === 'accounting_clerk') {
      res.json({
        role: user.role,
        warehouses: db.warehouses.map((w) => ({
          id: w.id,
          code: w.code,
          name: w.name,
          type: w.type,
        })),
        items: db.items.map((it) => ({
          id: it.id,
          sku: it.sku,
          name: it.name,
          category: it.category,
          unit: it.unit,
          itemKind: it.itemKind,
        })),
        purchases: [],
      });
      return;
    }

    // Strict Branch / Warehouse Staff & Branch Manager Projection:
    // ZERO costs, ZERO unit prices, ZERO theoretical standards, ZERO recipes,
    // ZERO overload costs, ZERO shortages/book balances, ZERO other warehouses' counts.
    const assignedId = user.assignedWarehouseId || '';
    const assignedWarehouse = db.warehouses.find((w) => w.id === assignedId);
    const warehouseNames: Record<string, string> = {};
    for (const w of db.warehouses) {
      warehouseNames[w.id] = w.name;
    }

    const sanitizedItems = db.items.map((it) => ({
      id: it.id,
      sku: it.sku,
      name: it.name,
      category: it.category,
      unit: it.unit,
      itemKind: it.itemKind,
      addedByName: it.addedByName,
      addedByWarehouseId: it.addedByWarehouseId,
    }));

    const sanitizedCounts = db.counts
      .filter((c) => c.warehouseId === assignedId && c.periodKey === periodKey)
      .map((c) => ({
        id: c.id,
        periodKey: c.periodKey,
        warehouseId: c.warehouseId,
        itemId: c.itemId,
        purchasesInQty: c.purchasesInQty,
        transfersOutQty: c.transfersOutQty,
        actualEndingQty: c.actualEndingQty,
        // Mask admin-audited variance reasons so staff/branch cannot infer shortages
        varianceReason: c.status === 'audited' ? 'none' : c.varianceReason,
        notes: c.notes,
        status: c.status,
      }));

    // Exclude auto-created ORD-* order transfers from branch/warehouse view so dispatchedQty stays hidden
    const sanitizedTransfers = db.transfers
      .filter(
        (t) =>
          t.periodKey === periodKey &&
          !t.referenceNo.startsWith('ORD-') &&
          (t.fromWarehouseId === assignedId || t.toWarehouseId === assignedId)
      )
      .map((t) => ({
        id: t.id,
        referenceNo: t.referenceNo,
        periodKey: t.periodKey,
        fromWarehouseId: t.fromWarehouseId,
        toWarehouseId: t.toWarehouseId,
        itemId: t.itemId,
        quantity: t.quantity,
        transferDate: t.transferDate,
        status: t.status,
        notes: t.notes,
      }));

    const sanitizedBranchOrders = db.branchOrders
      .filter((o) => o.warehouseId === assignedId)
      .map(sanitizeBranchOrderForBranch);

    res.json({
      role: user.role,
      assignedWarehouse: assignedWarehouse || null,
      warehouseNames,
      items: sanitizedItems,
      counts: sanitizedCounts,
      transfers: sanitizedTransfers,
      branchOrders: sanitizedBranchOrders,
      ...(user.role === 'branch_manager'
        ? {
            branchStocktakes: db.branchStocktakes.filter(
              (s) => s.warehouseId === assignedId
            ),
            branchAdditions: db.branchAdditions.filter(
              (a) => a.warehouseId === assignedId
            ),
          }
        : {}),
    });
  });

  // ------------------------------------------------------------------
  // Inventory Counts (Role-Checked)
  // ------------------------------------------------------------------
  app.post(
    '/api/counts',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const body = req.body || {};
      const periodKey =
        typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
          ? body.periodKey
          : '2026-11';
      const itemId = typeof body.itemId === 'string' ? body.itemId : '';
      const catalogItem = db.items.find((i) => i.id === itemId);
      if (!catalogItem) {
        res.status(400).json({ error: 'الصنف غير موجود في الكتالوج' });
        return;
      }

      const targetWarehouseId =
        typeof body.warehouseId === 'string' ? body.warehouseId : '';

      const wh = db.warehouses.find((w) => w.id === targetWarehouseId);
      if (!wh) {
        res.status(400).json({ error: 'المخزن غير صالح' });
        return;
      }

      const reason = VALID_VARIANCE_REASONS.has(body.varianceReason)
        ? body.varianceReason
        : 'none';
      const notes = typeof body.notes === 'string' ? body.notes.slice(0, 300) : '';

      const toNonNeg = (v: unknown) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      };

      const newRecord: ServerInventoryCountRecord = {
        id: `cnt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        ownerId: 'abufares_factory',
        periodKey,
        warehouseId: targetWarehouseId,
        itemId,
        unitCost:
          body.unitCost !== undefined
            ? toNonNeg(body.unitCost)
            : catalogItem.actualAvgCost,
        openingQty: toNonNeg(body.openingQty),
        purchasesInQty: toNonNeg(body.purchasesInQty),
        transfersOutQty: toNonNeg(body.transfersOutQty),
        theoreticalUsageQty: toNonNeg(body.theoreticalUsageQty),
        actualEndingQty: toNonNeg(body.actualEndingQty),
        varianceReason: reason,
        notes,
        status: 'open',
        lastUpdatedBy: user.displayName,
      };

      db.counts.push(newRecord);
      persistDb();
      res.status(201).json({ ok: true, id: newRecord.id });
    }
  );

  app.patch('/api/counts/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const idx = db.counts.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'بند الجرد غير موجود' });
      return;
    }

    const existing = db.counts[idx];
    const body = req.body || {};
    const toNonNeg = (v: unknown, fallback: number) => {
      if (v === undefined) return fallback;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };

    if (isBranchScopedRole(user.role)) {
      if (existing.warehouseId !== user.assignedWarehouseId) {
        res.status(403).json({ error: 'لا يمكنك تعديل فرع أو مخزن غير مخصص لك' });
        return;
      }
      if (existing.status === 'audited') {
        res.status(403).json({ error: 'تم اعتماد وإغلاق هذا الجرد من الإدارة ولا يمكن تعديله' });
        return;
      }

      db.counts[idx] = {
        ...existing,
        purchasesInQty: toNonNeg(body.purchasesInQty, existing.purchasesInQty),
        transfersOutQty: toNonNeg(body.transfersOutQty, existing.transfersOutQty),
        actualEndingQty: toNonNeg(body.actualEndingQty, existing.actualEndingQty),
        varianceReason: VALID_VARIANCE_REASONS.has(body.varianceReason)
          ? body.varianceReason
          : existing.varianceReason,
        notes:
          typeof body.notes === 'string'
            ? body.notes.slice(0, 300)
            : existing.notes,
        lastUpdatedBy: user.displayName,
      };
      persistDb();
      res.json({ ok: true });
      return;
    }

    // Owner / Accountant ONLY can update all fields & audit/lock
    if (user.role !== 'owner' && user.role !== 'accountant') {
      res.status(403).json({ error: 'هذه الصلاحية مخصصة للأونر ومدير الحسابات فقط' });
      return;
    }
    if (existing.status === 'audited' && body.status !== 'open' && user.role !== 'owner') {
      res.status(403).json({ error: 'البند مغلق ومعتمد' });
      return;
    }

    db.counts[idx] = {
      ...existing,
      unitCost: toNonNeg(body.unitCost, existing.unitCost),
      openingQty: toNonNeg(body.openingQty, existing.openingQty),
      purchasesInQty: toNonNeg(body.purchasesInQty, existing.purchasesInQty),
      transfersOutQty: toNonNeg(body.transfersOutQty, existing.transfersOutQty),
      theoreticalUsageQty: toNonNeg(
        body.theoreticalUsageQty,
        existing.theoreticalUsageQty
      ),
      actualEndingQty: toNonNeg(body.actualEndingQty, existing.actualEndingQty),
      varianceReason: VALID_VARIANCE_REASONS.has(body.varianceReason)
        ? body.varianceReason
        : existing.varianceReason,
      notes:
        typeof body.notes === 'string'
          ? body.notes.slice(0, 300)
          : existing.notes,
      status:
        body.status === 'audited' || body.status === 'open'
          ? body.status
          : existing.status,
      lastUpdatedBy: user.displayName,
    };
    persistDb();
    res.json({ ok: true });
  });

  app.delete(
    '/api/counts/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      db.counts = db.counts.filter((c) => c.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  // ------------------------------------------------------------------
  // Branch Manager Daily / Weekly / Monthly Stocktakes (Strictly Scoped)
  // ------------------------------------------------------------------
  app.post('/api/branch-stocktakes', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'warehouse_staff' || user.role === 'accounting_clerk') {
      res.status(403).json({
        error: 'تسجيل الجرد اليومي والأسبوعي والشهري مخصص لمدير الفرع أو الإدارة فقط',
      });
      return;
    }

    const body = req.body || {};
    // Enforce server-side branch confinement: branch managers can NEVER target another branch
    const targetWarehouseId =
      user.role === 'branch_manager'
        ? user.assignedWarehouseId || ''
        : typeof body.warehouseId === 'string'
        ? body.warehouseId
        : '';

    const wh = db.warehouses.find((w) => w.id === targetWarehouseId);
    if (!wh) {
      res.status(400).json({ error: 'الفرع غير صالح أو غير مخصص للحساب' });
      return;
    }

    const frequency: ServerBranchStocktakeFrequency =
      body.frequency === 'daily' ||
      body.frequency === 'weekly' ||
      body.frequency === 'monthly'
        ? body.frequency
        : 'daily';

    const countDate =
      typeof body.countDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.countDate)
        ? body.countDate
        : new Date().toISOString().slice(0, 10);

    const periodKey =
      typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
        ? body.periodKey
        : countDate.slice(0, 7);

    const rawEntries = Array.isArray(body.entries) ? body.entries.slice(0, 200) : [];
    const validItemIds = new Set(db.items.map((i) => i.id));
    const toNonNeg = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    const sanitizedEntries: ServerBranchStocktakeLine[] = [];
    const seenItems = new Set<string>();
    for (const raw of rawEntries) {
      if (!raw || typeof raw.itemId !== 'string' || !validItemIds.has(raw.itemId)) {
        continue;
      }
      if (seenItems.has(raw.itemId)) continue;
      seenItems.add(raw.itemId);
      sanitizedEntries.push({
        itemId: raw.itemId,
        countedQty: toNonNeg(raw.countedQty),
        purchasesInQty: toNonNeg(raw.purchasesInQty),
        wasteOrOutQty: toNonNeg(raw.wasteOrOutQty),
        varianceReason: VALID_VARIANCE_REASONS.has(raw.varianceReason)
          ? raw.varianceReason
          : 'none',
        notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 200) : '',
      });
    }

    if (sanitizedEntries.length === 0) {
      res.status(400).json({ error: 'يرجى إدخال صنف واحد على الأقل في كشف الجرد' });
      return;
    }

    const freqLabel =
      frequency === 'daily'
        ? 'جرد يومي'
        : frequency === 'weekly'
        ? 'جرد أسبوعي'
        : 'جرد شهري';
    const title =
      typeof body.title === 'string' && body.title.trim().length > 0
        ? body.title.trim().slice(0, 120)
        : `${freqLabel} — ${wh.name} (${countDate})`;
    const notes =
      typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

    const syncToMonthly = Boolean(body.syncToMonthly);
    if (syncToMonthly) {
      const entryByItem = new Map(sanitizedEntries.map((e) => [e.itemId, e]));
      db.counts = db.counts.map((c) => {
        if (
          c.warehouseId === targetWarehouseId &&
          c.periodKey === periodKey &&
          c.status === 'open'
        ) {
          const matched = entryByItem.get(c.itemId);
          if (!matched) return c;
          return {
            ...c,
            actualEndingQty: matched.countedQty,
            ...(matched.purchasesInQty > 0 ? { purchasesInQty: matched.purchasesInQty } : {}),
            ...(matched.wasteOrOutQty > 0 ? { transfersOutQty: matched.wasteOrOutQty } : {}),
            varianceReason:
              matched.varianceReason !== 'none'
                ? matched.varianceReason
                : c.varianceReason,
            notes: matched.notes || c.notes,
            lastUpdatedBy: user.displayName,
          };
        }
        return c;
      });
    }

    const record: ServerBranchStocktake = {
      id: `bst_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      warehouseId: targetWarehouseId,
      periodKey,
      frequency,
      countDate,
      title,
      notes,
      submittedById: user.id,
      submittedByName: user.displayName,
      submittedAt: new Date().toISOString(),
      status: 'submitted',
      syncedToMonthly: syncToMonthly,
      entries: sanitizedEntries,
    };

    db.branchStocktakes.unshift(record);
    persistDb();
    res.status(201).json({ ok: true, stocktake: record });
  });

  app.patch(
    '/api/branch-stocktakes/:id/review',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const idx = db.branchStocktakes.findIndex((s) => s.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'كشف الجرد غير موجود' });
        return;
      }

      const existing = db.branchStocktakes[idx];
      const body = req.body || {};
      const applyToMonthly = Boolean(body.applyToMonthly);

      if (applyToMonthly) {
        const entryByItem = new Map(existing.entries.map((e) => [e.itemId, e]));
        db.counts = db.counts.map((c) => {
          if (
            c.warehouseId === existing.warehouseId &&
            c.periodKey === existing.periodKey &&
            c.status === 'open'
          ) {
            const matched = entryByItem.get(c.itemId);
            if (!matched) return c;
            return {
              ...c,
              actualEndingQty: matched.countedQty,
              ...(matched.purchasesInQty > 0
                ? { purchasesInQty: matched.purchasesInQty }
                : {}),
              ...(matched.wasteOrOutQty > 0
                ? { transfersOutQty: matched.wasteOrOutQty }
                : {}),
              varianceReason:
                matched.varianceReason !== 'none'
                  ? matched.varianceReason
                  : c.varianceReason,
              notes: matched.notes || c.notes,
              lastUpdatedBy: `${existing.submittedByName} (اعتماد ${actor.displayName})`,
            };
          }
          return c;
        });
      }

      const nextStatus =
        body.status === 'submitted' || body.status === 'reviewed'
          ? body.status
          : applyToMonthly
          ? 'reviewed'
          : existing.status === 'reviewed'
          ? 'submitted'
          : 'reviewed';

      db.branchStocktakes[idx] = {
        ...existing,
        status: nextStatus,
        syncedToMonthly: existing.syncedToMonthly || applyToMonthly,
      };
      persistDb();
      res.json({ ok: true, stocktake: db.branchStocktakes[idx] });
    }
  );

  app.delete('/api/branch-stocktakes/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'warehouse_staff' || user.role === 'accounting_clerk') {
      res.status(403).json({ error: 'غير مصرح لك بحذف كشوف الجرد' });
      return;
    }

    const existing = db.branchStocktakes.find((s) => s.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'كشف الجرد غير موجود' });
      return;
    }

    if (user.role === 'branch_manager') {
      if (existing.warehouseId !== user.assignedWarehouseId) {
        res.status(403).json({ error: 'لا يمكنك حذف جرد فرع آخر' });
        return;
      }
      if (existing.status === 'reviewed') {
        res.status(403).json({ error: 'تمت مراجعة هذا الجرد من الإدارة ولا يمكن حذفه' });
        return;
      }
    }

    db.branchStocktakes = db.branchStocktakes.filter((s) => s.id !== req.params.id);
    persistDb();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // Branch Manager Item Creation (For Stocktake / External Purchase / Order Surplus)
  // ------------------------------------------------------------------
  app.post('/api/branch-items', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'warehouse_staff' || user.role === 'accounting_clerk') {
      res.status(403).json({ error: 'إضافة الأصناف مخصصة لمدير الفرع أو الإدارة فقط' });
      return;
    }

    const body = req.body || {};
    const targetWarehouseId =
      user.role === 'branch_manager'
        ? user.assignedWarehouseId || ''
        : typeof body.warehouseId === 'string'
        ? body.warehouseId
        : '';

    const wh = db.warehouses.find((w) => w.id === targetWarehouseId);
    if (!wh) {
      res.status(400).json({ error: 'الفرع غير صالح أو غير مخصص للحساب' });
      return;
    }

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const unit = typeof body.unit === 'string' ? body.unit.trim().slice(0, 20) : 'كجم';
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال اسم الصنف أو المنتج' });
      return;
    }

    const rawSku = typeof body.sku === 'string' ? body.sku.trim().slice(0, 40) : '';
    const generatedSku =
      rawSku ||
      `BR-${Date.now().toString().slice(-5)}-${crypto
        .randomBytes(1)
        .toString('hex')
        .toUpperCase()}`;

    const newItem: ServerInventoryItem = {
      id: `item_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ownerId: 'abufares_factory',
      sku: generatedSku,
      name,
      category: VALID_CATEGORIES.has(body.category)
        ? body.category
        : 'منتجات مصنعة',
      unit: unit || 'كجم',
      standardCost: 0,
      actualAvgCost: 0,
      minStockLevel: 0,
      itemKind:
        body.itemKind === 'raw' ||
        body.itemKind === 'semi_finished' ||
        body.itemKind === 'finished' ||
        body.itemKind === 'packaging'
          ? body.itemKind
          : 'finished',
      addedByName: user.displayName,
      addedByWarehouseId: targetWarehouseId,
    };

    db.items.push(newItem);

    const periodKey =
      typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
        ? body.periodKey
        : '2026-11';
    const additionDate =
      typeof body.additionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.additionDate)
        ? body.additionDate
        : new Date().toISOString().slice(0, 10);
    const qtyNum = Number(body.initialQty);
    const initialQty = Number.isFinite(qtyNum) && qtyNum >= 0 ? qtyNum : 0;

    const additionType: ServerBranchAdditionType =
      body.additionType === 'external_purchase' ||
      body.additionType === 'order_surplus' ||
      body.additionType === 'stocktake_new_item'
        ? body.additionType
        : 'stocktake_new_item';

    const sourceNote =
      typeof body.sourceNote === 'string' ? body.sourceNote.trim().slice(0, 140) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

    const imgCheck = sanitizeInvoiceImageData(body.invoiceImageData);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }

    const rawInvAmount = Number(body.invoiceAmount);
    const invoiceAmount =
      Number.isFinite(rawInvAmount) && rawInvAmount >= 0
        ? Number(rawInvAmount.toFixed(2))
        : undefined;
    const invoiceNo =
      typeof body.invoiceNo === 'string' && body.invoiceNo.trim()
        ? body.invoiceNo.trim().slice(0, 50)
        : undefined;
    const invoiceImageName =
      typeof body.invoiceImageName === 'string' && body.invoiceImageName.trim()
        ? body.invoiceImageName.trim().slice(0, 100)
        : undefined;

    let addition: ServerBranchStockAddition | undefined;
    if (initialQty > 0 || additionType === 'stocktake_new_item' || imgCheck.value) {
      const isPurchaseOrSurplus =
        additionType === 'external_purchase' || additionType === 'order_surplus';
      if (initialQty > 0) {
        applyCountInventoryDelta({
          warehouseId: targetWarehouseId,
          periodKey,
          itemId: newItem.id,
          purchasesInDelta: isPurchaseOrSurplus ? initialQty : 0,
          actualEndingDelta: isPurchaseOrSurplus ? initialQty : 0,
          setActualEndingIfCreated: initialQty,
          updatedBy: user.displayName,
        });
      }

      const addId = `add_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      let linkedPurchaseId: string | undefined;

      if (
        additionType === 'external_purchase' ||
        Boolean(imgCheck.value) ||
        (invoiceAmount !== undefined && invoiceAmount > 0)
      ) {
        const purId = `pur_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const safeQty = Math.max(0, initialQty);
        const totalCost = invoiceAmount ?? 0;
        const unitPur =
          safeQty > 0 && totalCost > 0
            ? Number((totalCost / safeQty).toFixed(2))
            : 0;
        const metrics = computePurchaseMetrics({
          quantity: safeQty,
          purchaseUnitPrice: unitPur,
          extraExpenses: 0,
          sellingUnitPrice: 0,
        });
        const newPur: ServerPurchaseInvoice = {
          id: purId,
          invoiceNo:
            invoiceNo ||
            `BR-INV-${String(db.purchases.length + 1).padStart(3, '0')}`,
          periodKey,
          purchaseDate: additionDate,
          warehouseId: targetWarehouseId,
          itemId: newItem.id,
          supplierName: sourceNote || 'شراء خارجي من الفرع',
          quantity: safeQty,
          purchaseUnitPrice: unitPur,
          extraExpenses: 0,
          totalPurchaseCost: totalCost > 0 ? totalCost : metrics.totalPurchaseCost,
          sellingUnitPrice: 0,
          totalSellingValue: 0,
          effectiveUnitCost: unitPur,
          costPct: 0,
          netMarginValue: -(totalCost > 0 ? totalCost : metrics.totalPurchaseCost),
          invoiceImageData: imgCheck.value,
          invoiceImageName,
          sourceType: 'branch_purchase',
          linkedBranchAdditionId: addId,
          submittedByName: user.displayName,
          notes,
          status: 'pending_review',
          syncToWarehouseCount: initialQty > 0,
          createdAt: new Date().toISOString(),
        };
        db.purchases.unshift(newPur);
        linkedPurchaseId = purId;
      }

      addition = {
        id: addId,
        warehouseId: targetWarehouseId,
        periodKey,
        additionDate,
        type: additionType,
        itemId: newItem.id,
        quantity: initialQty,
        sourceNote:
          sourceNote ||
          (additionType === 'external_purchase'
            ? 'شراء خارجي من السوق للمطعم'
            : additionType === 'order_surplus'
            ? 'زيادة واردة مع الطلبية احتاجها الفرع'
            : 'صنف جديد مضاف للجرد'),
        notes,
        invoiceNo,
        invoiceAmount,
        invoiceImageData: imgCheck.value,
        invoiceImageName,
        linkedPurchaseId,
        submittedById: user.id,
        submittedByName: user.displayName,
        createdAt: new Date().toISOString(),
        status: 'recorded',
        syncedToBranchCount: initialQty > 0,
      };
      db.branchAdditions.unshift(addition);
    }

    persistDb();
    const safeItem =
      user.role === 'branch_manager'
        ? {
            id: newItem.id,
            sku: newItem.sku,
            name: newItem.name,
            category: newItem.category,
            unit: newItem.unit,
            itemKind: newItem.itemKind,
            addedByName: newItem.addedByName,
            addedByWarehouseId: newItem.addedByWarehouseId,
          }
        : newItem;
    res.status(201).json({ ok: true, item: safeItem, addition });
  });

  // ------------------------------------------------------------------
  // Branch Factory Orders (Requisition -> Factory Dispatch -> Blind Branch/Warehouse Receipt)
  // ------------------------------------------------------------------
  app.post('/api/branch-orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'accounting_clerk') {
      res.status(403).json({ error: 'صلاحيات موظف الحسابات مقصورة على رفع فواتير المشتريات فقط' });
      return;
    }
    const body = req.body || {};
    const targetWarehouseId = isBranchScopedRole(user.role)
      ? user.assignedWarehouseId || ''
      : typeof body.warehouseId === 'string'
      ? body.warehouseId
      : '';

    const wh = db.warehouses.find((w) => w.id === targetWarehouseId);
    if (!wh) {
      res.status(400).json({ error: 'الفرع أو المخزن غير صالح أو غير مخصص للحساب' });
      return;
    }

    const orderDate =
      typeof body.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.orderDate)
        ? body.orderDate
        : new Date().toISOString().slice(0, 10);
    const neededByDate =
      typeof body.neededByDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(body.neededByDate)
        ? body.neededByDate
        : orderDate;
    const periodKey =
      typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
        ? body.periodKey
        : orderDate.slice(0, 7);

    const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, 150) : [];
    const validItemIds = new Set(db.items.map((i) => i.id));
    const toNonNeg = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    const sanitizedLines: ServerBranchOrderLine[] = [];
    const seen = new Set<string>();
    for (const raw of rawLines) {
      if (!raw || typeof raw.itemId !== 'string' || !validItemIds.has(raw.itemId)) {
        continue;
      }
      if (seen.has(raw.itemId)) continue;
      const requestedQty = toNonNeg(raw.requestedQty);
      if (requestedQty <= 0) continue;
      seen.add(raw.itemId);
      sanitizedLines.push({
        itemId: raw.itemId,
        branchOnHandQty: toNonNeg(raw.branchOnHandQty),
        requestedQty,
        dispatchedQty: 0,
        receivedQty: 0,
        notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 200) : '',
      });
    }

    if (sanitizedLines.length === 0) {
      res
        .status(400)
        .json({ error: 'يرجى إدخال الكمية المطلوبة لصنف واحد على الأقل' });
      return;
    }

    const orderNo = `ORD-${periodKey.replace('-', '')}-${String(
      db.branchOrders.length + 1
    ).padStart(3, '0')}`;

    const order: ServerBranchOrder = {
      id: `ord_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      orderNo,
      warehouseId: targetWarehouseId,
      periodKey,
      orderDate,
      neededByDate,
      status: 'pending',
      notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '',
      adminNotes: '',
      requestedById: user.id,
      requestedByName: user.displayName,
      createdAt: new Date().toISOString(),
      factorySynced: false,
      branchSynced: false,
      lines: sanitizedLines,
    };

    db.branchOrders.unshift(order);
    persistDb();
    res.status(201).json({
      ok: true,
      order: isBranchScopedRole(user.role)
        ? sanitizeBranchOrderForBranch(order)
        : order,
    });
  });

  app.patch(
    '/api/branch-orders/:id/dispatch',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const idx = db.branchOrders.findIndex((o) => o.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'الطلبية غير موجودة' });
        return;
      }

      const existing = db.branchOrders[idx];
      if (existing.status === 'received' || existing.status === 'shortage_reported') {
        res.status(400).json({ error: 'تم استلام هذه الطلبية بالفعل ولا يمكن إعادة صرفها' });
        return;
      }

      const body = req.body || {};
      const incomingLines = Array.isArray(body.lines) ? body.lines : [];
      const dispatchedByItem = new Map<
        string,
        { dispatchedQty: number; notes?: string }
      >();
      for (const l of incomingLines) {
        if (!l || typeof l.itemId !== 'string') continue;
        const n = Number(l.dispatchedQty);
        dispatchedByItem.set(l.itemId, {
          dispatchedQty: Number.isFinite(n) && n >= 0 ? n : 0,
          notes: typeof l.notes === 'string' ? l.notes.trim().slice(0, 200) : undefined,
        });
      }

      const factoryWhId = getFactoryWarehouseId();
      const updatedLines: ServerBranchOrderLine[] = existing.lines.map((line) => {
        const override = dispatchedByItem.get(line.itemId);
        const factoryCount = db.counts.find(
          (c) =>
            c.warehouseId === factoryWhId &&
            c.periodKey === existing.periodKey &&
            c.itemId === line.itemId
        );
        const factoryAvail = factoryCount ? factoryCount.actualEndingQty : 0;
        const nextDispatched =
          override !== undefined
            ? override.dispatchedQty
            : line.dispatchedQty > 0
            ? line.dispatchedQty
            : line.requestedQty;
        return {
          ...line,
          dispatchedQty: nextDispatched,
          factoryAvailableSnapshot:
            line.factoryAvailableSnapshot !== undefined
              ? line.factoryAvailableSnapshot
              : factoryAvail,
          notes: override?.notes !== undefined ? override.notes : line.notes,
        };
      });

      const syncFactoryStock = body.syncFactoryStock !== false;
      let nextFactorySynced = existing.factorySynced;

      if (syncFactoryStock && !existing.factorySynced) {
        const itemsMap = new Map(db.items.map((i) => [i.id, i]));
        for (const line of updatedLines) {
          if (line.dispatchedQty <= 0) continue;
          applyCountInventoryDelta({
            warehouseId: factoryWhId,
            periodKey: existing.periodKey,
            itemId: line.itemId,
            transfersOutDelta: line.dispatchedQty,
            actualEndingDelta: -line.dispatchedQty,
            updatedBy: `${actor.displayName} (صرف ${existing.orderNo})`,
          });

          const item = itemsMap.get(line.itemId);
          db.transfers.push({
            id: `trf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            ownerId: 'abufares_factory',
            referenceNo: `${existing.orderNo}`,
            periodKey: existing.periodKey,
            fromWarehouseId: factoryWhId,
            toWarehouseId: existing.warehouseId,
            itemId: line.itemId,
            quantity: line.dispatchedQty,
            unitCost: item?.actualAvgCost || item?.standardCost || 0,
            transferDate: new Date().toISOString().slice(0, 10),
            status: 'pending',
            notes: `صرف طلبية فرع رقم ${existing.orderNo}`,
          });
        }
        nextFactorySynced = true;
      }

      db.branchOrders[idx] = {
        ...existing,
        status: 'dispatched',
        adminNotes:
          typeof body.adminNotes === 'string'
            ? body.adminNotes.trim().slice(0, 300)
            : existing.adminNotes,
        dispatchedByName: actor.displayName,
        dispatchedAt: new Date().toISOString(),
        factorySynced: nextFactorySynced,
        lines: updatedLines,
      };

      persistDb();
      res.json({ ok: true, order: db.branchOrders[idx] });
    }
  );

  app.patch(
    '/api/branch-orders/:id/receive',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      if (user.role === 'accounting_clerk') {
        res.status(403).json({ error: 'صلاحيات موظف الحسابات مقصورة على رفع فواتير المشتريات فقط' });
        return;
      }

      const idx = db.branchOrders.findIndex((o) => o.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'الطلبية غير موجودة' });
        return;
      }

      const existing = db.branchOrders[idx];
      if (
        isBranchScopedRole(user.role) &&
        existing.warehouseId !== user.assignedWarehouseId
      ) {
        res.status(403).json({ error: 'لا يمكنك تأكيد استلام طلبية تخص فرعاً أو مخزناً آخر' });
        return;
      }

      if (existing.status === 'pending') {
        res.status(400).json({
          error: 'يرجى انتظار صرف الطلبية من المصنع أولاً قبل تأكيد الاستلام',
        });
        return;
      }
      if (existing.status === 'received' || existing.status === 'shortage_reported') {
        res.status(400).json({ error: 'تم تأكيد استلام هذه الطلبية مسبقاً' });
        return;
      }

      const body = req.body || {};
      const incomingLines = Array.isArray(body.lines) ? body.lines : [];
      const receivedMap = new Map<
        string,
        { receivedQty: number; notes?: string }
      >();
      for (const l of incomingLines) {
        if (!l || typeof l.itemId !== 'string') continue;
        const n = Number(l.receivedQty);
        receivedMap.set(l.itemId, {
          receivedQty: Number.isFinite(n) && n >= 0 ? n : 0,
          notes: typeof l.notes === 'string' ? l.notes.trim().slice(0, 200) : undefined,
        });
      }

      let hasShortageOrMismatch = false;
      const updatedLines: ServerBranchOrderLine[] = existing.lines.map((line) => {
        const match = receivedMap.get(line.itemId);
        const recQty =
          match !== undefined ? match.receivedQty : line.dispatchedQty;
        if (
          recQty + 0.001 < line.requestedQty ||
          recQty + 0.001 < line.dispatchedQty
        ) {
          hasShortageOrMismatch = true;
        }
        return {
          ...line,
          receivedQty: recQty,
          notes: match?.notes !== undefined ? match.notes : line.notes,
        };
      });

      // Handle surplus or extra unrequested items that came in the shipment and branch needed them
      const validItemIds = new Set(db.items.map((i) => i.id));
      const existingLineIds = new Set(updatedLines.map((l) => l.itemId));
      const extraItems = Array.isArray(body.extraItems)
        ? body.extraItems.slice(0, 50)
        : [];
      const today = new Date().toISOString().slice(0, 10);

      for (const line of updatedLines) {
        const expectedBaseline = Math.max(line.requestedQty, line.dispatchedQty);
        const surplusQty = line.receivedQty - expectedBaseline;
        if (surplusQty > 0.001) {
          hasShortageOrMismatch = true;
          db.branchAdditions.unshift({
            id: `add_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            warehouseId: existing.warehouseId,
            periodKey: existing.periodKey,
            additionDate: today,
            type: 'order_surplus',
            itemId: line.itemId,
            quantity: Number(surplusQty.toFixed(2)),
            sourceNote: `زيادة واردة مع طلبية ${existing.orderNo}`,
            notes: line.notes || 'زيادة جاءت مع الطلبية واحتاجها الفرع',
            relatedOrderId: existing.id,
            submittedById: user.id,
            submittedByName: user.displayName,
            createdAt: new Date().toISOString(),
            status: 'recorded',
            syncedToBranchCount: true,
          });
        }
      }

      for (const extra of extraItems) {
        if (!extra || typeof extra.itemId !== 'string' || !validItemIds.has(extra.itemId)) {
          continue;
        }
        const qty = Number(extra.receivedQty);
        if (!Number.isFinite(qty) || qty <= 0) continue;
        const extraNote =
          typeof extra.notes === 'string' ? extra.notes.trim().slice(0, 200) : '';

        if (!existingLineIds.has(extra.itemId)) {
          existingLineIds.add(extra.itemId);
          updatedLines.push({
            itemId: extra.itemId,
            branchOnHandQty: 0,
            requestedQty: 0,
            dispatchedQty: 0,
            receivedQty: qty,
            notes: extraNote || 'صنف زائد جاء مع الطلبية واحتاجه الفرع',
          });
        }
        hasShortageOrMismatch = true;
        db.branchAdditions.unshift({
          id: `add_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          warehouseId: existing.warehouseId,
          periodKey: existing.periodKey,
          additionDate: today,
          type: 'order_surplus',
          itemId: extra.itemId,
          quantity: qty,
          sourceNote: `زيادة صنف مع طلبية ${existing.orderNo}`,
          notes: extraNote || 'صنف زائد وصل مع الطلبية واحتاجه الفرع',
          relatedOrderId: existing.id,
          submittedById: user.id,
          submittedByName: user.displayName,
          createdAt: new Date().toISOString(),
          status: 'recorded',
          syncedToBranchCount: true,
        });
      }

      if (!existing.branchSynced) {
        for (const line of updatedLines) {
          if (line.receivedQty <= 0) continue;
          applyCountInventoryDelta({
            warehouseId: existing.warehouseId,
            periodKey: existing.periodKey,
            itemId: line.itemId,
            purchasesInDelta: line.receivedQty,
            actualEndingDelta: line.receivedQty,
            updatedBy: `${user.displayName} (استلام ${existing.orderNo})`,
          });
        }

        // Mark linked pending warehouse transfers from this order as completed
        db.transfers = db.transfers.map((t) => {
          if (
            t.referenceNo === existing.orderNo &&
            t.toWarehouseId === existing.warehouseId &&
            t.status === 'pending'
          ) {
            return { ...t, status: 'completed' };
          }
          return t;
        });
      }

      db.branchOrders[idx] = {
        ...existing,
        status: hasShortageOrMismatch ? 'shortage_reported' : 'received',
        notes:
          typeof body.notes === 'string' && body.notes.trim().length > 0
            ? body.notes.trim().slice(0, 300)
            : existing.notes,
        receivedByName: user.displayName,
        receivedAt: new Date().toISOString(),
        branchSynced: true,
        lines: updatedLines,
      };

      persistDb();
      res.json({
        ok: true,
        order: isBranchScopedRole(user.role)
          ? sanitizeBranchOrderForBranch(db.branchOrders[idx])
          : db.branchOrders[idx],
      });
    }
  );

  app.delete('/api/branch-orders/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'accounting_clerk') {
      res.status(403).json({ error: 'غير مصرح لموظف الحسابات بحذف الطلبيات' });
      return;
    }

    const existing = db.branchOrders.find((o) => o.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'الطلبية غير موجودة' });
      return;
    }

    if (isBranchScopedRole(user.role)) {
      if (existing.warehouseId !== user.assignedWarehouseId) {
        res.status(403).json({ error: 'لا يمكنك حذف طلبية فرع أو مخزن آخر' });
        return;
      }
      if (existing.status !== 'pending') {
        res.status(403).json({ error: 'لا يمكن حذف طلبية تم صرفها أو استلامها بالفعل' });
        return;
      }
    }

    db.branchOrders = db.branchOrders.filter((o) => o.id !== req.params.id);
    persistDb();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // Branch Additions (External Purchases / Order Surplus / New Stocktake Items)
  // ------------------------------------------------------------------
  app.post('/api/branch-additions', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'warehouse_staff' || user.role === 'accounting_clerk') {
      res.status(403).json({
        error: 'تسجيل المشتريات الخارجية والزيادات مخصص لمدير الفرع أو الإدارة فقط',
      });
      return;
    }

    const body = req.body || {};
    const targetWarehouseId =
      user.role === 'branch_manager'
        ? user.assignedWarehouseId || ''
        : typeof body.warehouseId === 'string'
        ? body.warehouseId
        : '';

    const wh = db.warehouses.find((w) => w.id === targetWarehouseId);
    if (!wh) {
      res.status(400).json({ error: 'الفرع غير صالح أو غير مخصص للحساب' });
      return;
    }

    const itemId = typeof body.itemId === 'string' ? body.itemId : '';
    if (!db.items.some((i) => i.id === itemId)) {
      res.status(400).json({ error: 'الصنف غير موجود في الكتالوج' });
      return;
    }

    const qty = Number(body.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      res.status(400).json({ error: 'يرجى إدخال كمية موجبة صالحة' });
      return;
    }

    const additionDate =
      typeof body.additionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.additionDate)
        ? body.additionDate
        : new Date().toISOString().slice(0, 10);
    const periodKey =
      typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
        ? body.periodKey
        : additionDate.slice(0, 7);

    const additionType: ServerBranchAdditionType =
      body.type === 'external_purchase' ||
      body.type === 'order_surplus' ||
      body.type === 'stocktake_new_item'
        ? body.type
        : 'external_purchase';

    const imgCheck = sanitizeInvoiceImageData(body.invoiceImageData);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }

    const rawInvAmount = Number(body.invoiceAmount);
    const invoiceAmount =
      Number.isFinite(rawInvAmount) && rawInvAmount >= 0
        ? Number(rawInvAmount.toFixed(2))
        : undefined;
    const invoiceNo =
      typeof body.invoiceNo === 'string' && body.invoiceNo.trim()
        ? body.invoiceNo.trim().slice(0, 50)
        : undefined;
    const invoiceImageName =
      typeof body.invoiceImageName === 'string' && body.invoiceImageName.trim()
        ? body.invoiceImageName.trim().slice(0, 100)
        : undefined;

    const syncToBranchCount = body.syncToBranchCount !== false;
    if (syncToBranchCount) {
      const isPurchaseOrSurplus =
        additionType === 'external_purchase' || additionType === 'order_surplus';
      applyCountInventoryDelta({
        warehouseId: targetWarehouseId,
        periodKey,
        itemId,
        purchasesInDelta: isPurchaseOrSurplus ? qty : 0,
        actualEndingDelta: qty,
        setActualEndingIfCreated: qty,
        updatedBy: user.displayName,
      });
    }

    const addId = `add_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const sourceNote =
      typeof body.sourceNote === 'string' ? body.sourceNote.trim().slice(0, 140) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

    let linkedPurchaseId: string | undefined;
    if (
      additionType === 'external_purchase' ||
      Boolean(imgCheck.value) ||
      (invoiceAmount !== undefined && invoiceAmount > 0)
    ) {
      const purId = `pur_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const totalCost = invoiceAmount ?? 0;
      const unitPur =
        qty > 0 && totalCost > 0 ? Number((totalCost / qty).toFixed(2)) : 0;
      const newPur: ServerPurchaseInvoice = {
        id: purId,
        invoiceNo:
          invoiceNo ||
          `BR-INV-${String(db.purchases.length + 1).padStart(3, '0')}`,
        periodKey,
        purchaseDate: additionDate,
        warehouseId: targetWarehouseId,
        itemId,
        supplierName: sourceNote || 'شراء خارجي من الفرع',
        quantity: qty,
        purchaseUnitPrice: unitPur,
        extraExpenses: 0,
        totalPurchaseCost: totalCost,
        sellingUnitPrice: 0,
        totalSellingValue: 0,
        effectiveUnitCost: unitPur,
        costPct: 0,
        netMarginValue: -totalCost,
        invoiceImageData: imgCheck.value,
        invoiceImageName,
        sourceType: 'branch_purchase',
        linkedBranchAdditionId: addId,
        submittedByName: user.displayName,
        notes,
        status: 'pending_review',
        syncToWarehouseCount: syncToBranchCount,
        createdAt: new Date().toISOString(),
      };
      db.purchases.unshift(newPur);
      linkedPurchaseId = purId;
    }

    const record: ServerBranchStockAddition = {
      id: addId,
      warehouseId: targetWarehouseId,
      periodKey,
      additionDate,
      type: additionType,
      itemId,
      quantity: qty,
      sourceNote,
      notes,
      invoiceNo,
      invoiceAmount,
      invoiceImageData: imgCheck.value,
      invoiceImageName,
      linkedPurchaseId,
      relatedOrderId:
        typeof body.relatedOrderId === 'string' && body.relatedOrderId
          ? body.relatedOrderId
          : undefined,
      submittedById: user.id,
      submittedByName: user.displayName,
      createdAt: new Date().toISOString(),
      status: 'recorded',
      syncedToBranchCount: syncToBranchCount,
    };

    db.branchAdditions.unshift(record);
    persistDb();
    res.status(201).json({ ok: true, addition: record });
  });

  app.patch(
    '/api/branch-additions/:id/review',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const idx = db.branchAdditions.findIndex((a) => a.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'السجل غير موجود' });
        return;
      }
      const prev = db.branchAdditions[idx];
      db.branchAdditions[idx] = {
        ...prev,
        status: prev.status === 'reviewed' ? 'recorded' : 'reviewed',
      };
      persistDb();
      res.json({ ok: true, addition: db.branchAdditions[idx] });
    }
  );

  app.delete('/api/branch-additions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.role === 'warehouse_staff' || user.role === 'accounting_clerk') {
      res.status(403).json({ error: 'غير مصرح لك بالحذف' });
      return;
    }
    const existing = db.branchAdditions.find((a) => a.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'السجل غير موجود' });
      return;
    }
    if (user.role === 'branch_manager') {
      if (existing.warehouseId !== user.assignedWarehouseId) {
        res.status(403).json({ error: 'لا يمكنك حذف سجل فرع آخر' });
        return;
      }
      if (existing.status === 'reviewed') {
        res.status(403).json({ error: 'تمت مراجعة هذا السجل من الإدارة ولا يمكن حذفه' });
        return;
      }
    }
    if (existing.linkedPurchaseId) {
      db.purchases = db.purchases.filter((p) => p.id !== existing.linkedPurchaseId);
    }
    db.branchAdditions = db.branchAdditions.filter((a) => a.id !== req.params.id);
    persistDb();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // Purchases & Cost-vs-Selling Analysis + Invoices
  // Create: Owner, Accountant, and Accounting Clerk (upload-only)
  // View / Compare / Print / Edit / Approve / Delete: Owner & Accountant ONLY
  // ------------------------------------------------------------------
  app.post('/api/purchases', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    if (
      actor.role !== 'owner' &&
      actor.role !== 'accountant' &&
      actor.role !== 'accounting_clerk'
    ) {
      res.status(403).json({
        error: 'تسجيل فواتير المشتريات متاح للأونر ومدير الحسابات وموظف الحسابات فقط',
      });
      return;
    }

    const isClerk = actor.role === 'accounting_clerk';
    const body = req.body || {};

    const warehouseId = typeof body.warehouseId === 'string' ? body.warehouseId : '';
    if (!db.warehouses.some((w) => w.id === warehouseId)) {
      res.status(400).json({ error: 'يرجى اختيار مخزن أو فرع صالح' });
      return;
    }

    const itemId = typeof body.itemId === 'string' ? body.itemId : '';
    const itemIdx = db.items.findIndex((i) => i.id === itemId);
    if (itemIdx === -1) {
      res.status(400).json({ error: 'الصنف المحدد غير موجود في الكتالوج' });
      return;
    }

    const quantity = Number(body.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      res.status(400).json({ error: 'يرجى إدخال كمية مشتراة موجبة' });
      return;
    }

    const purUnitRaw = Number(body.purchaseUnitPrice);
    const purchaseUnitPrice =
      Number.isFinite(purUnitRaw) && purUnitRaw >= 0 ? purUnitRaw : 0;
    const extraRaw = Number(body.extraExpenses);
    const extraExpenses =
      Number.isFinite(extraRaw) && extraRaw >= 0 ? extraRaw : 0;
    const sellRaw = Number(body.sellingUnitPrice);
    // Clerks cannot view or set selling prices
    const sellingUnitPrice =
      !isClerk && Number.isFinite(sellRaw) && sellRaw >= 0 ? sellRaw : 0;

    const imgCheck = sanitizeInvoiceImageData(body.invoiceImageData);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }

    const purchaseDate =
      typeof body.purchaseDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(body.purchaseDate)
        ? body.purchaseDate
        : new Date().toISOString().slice(0, 10);
    const periodKey =
      typeof body.periodKey === 'string' &&
      /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
        ? body.periodKey
        : purchaseDate.slice(0, 7);

    const metrics = computePurchaseMetrics({
      quantity,
      purchaseUnitPrice,
      extraExpenses,
      sellingUnitPrice,
    });

    const syncToWarehouseCount = !isClerk && body.syncToWarehouseCount !== false;
    if (syncToWarehouseCount) {
      applyCountInventoryDelta({
        warehouseId,
        periodKey,
        itemId,
        purchasesInDelta: quantity,
        actualEndingDelta: quantity,
        setActualEndingIfCreated: quantity,
        updatedBy: `${actor.displayName} (فاتورة شراء)`,
      });
      if (metrics.effectiveUnitCost > 0) {
        db.items[itemIdx] = {
          ...db.items[itemIdx],
          actualAvgCost: metrics.effectiveUnitCost,
        };
        db.counts = db.counts.map((c) =>
          c.warehouseId === warehouseId &&
          c.periodKey === periodKey &&
          c.itemId === itemId &&
          c.status === 'open'
            ? { ...c, unitCost: metrics.effectiveUnitCost }
            : c
        );
      }
    }

    const invoice: ServerPurchaseInvoice = {
      id: `pur_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      invoiceNo:
        typeof body.invoiceNo === 'string' && body.invoiceNo.trim()
          ? body.invoiceNo.trim().slice(0, 50)
          : `INV-${periodKey.replace('-', '')}-${String(
              db.purchases.length + 1
            ).padStart(3, '0')}`,
      periodKey,
      purchaseDate,
      warehouseId,
      itemId,
      supplierName:
        typeof body.supplierName === 'string'
          ? body.supplierName.trim().slice(0, 120)
          : '',
      quantity,
      purchaseUnitPrice,
      extraExpenses,
      totalPurchaseCost: metrics.totalPurchaseCost,
      sellingUnitPrice,
      totalSellingValue: metrics.totalSellingValue,
      effectiveUnitCost: metrics.effectiveUnitCost,
      costPct: metrics.costPct,
      netMarginValue: metrics.netMarginValue,
      invoiceImageData: imgCheck.value,
      invoiceImageName:
        typeof body.invoiceImageName === 'string' && body.invoiceImageName.trim()
          ? body.invoiceImageName.trim().slice(0, 100)
          : undefined,
      sourceType: 'admin_purchase',
      submittedByName: actor.displayName,
      notes:
        typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '',
      status: isClerk ? 'pending_review' : 'approved',
      syncToWarehouseCount,
      createdAt: new Date().toISOString(),
    };

    db.purchases.unshift(invoice);
    persistDb();

    if (isClerk) {
      res.status(201).json({
        ok: true,
        receipt: {
          id: invoice.id,
          invoiceNo: invoice.invoiceNo,
          purchaseDate: invoice.purchaseDate,
          warehouseId: invoice.warehouseId,
          itemId: invoice.itemId,
          supplierName: invoice.supplierName,
          quantity: invoice.quantity,
          purchaseUnitPrice: invoice.purchaseUnitPrice,
          extraExpenses: invoice.extraExpenses,
          totalPurchaseCost: invoice.totalPurchaseCost,
        },
      });
      return;
    }

    res.status(201).json({ ok: true, purchase: invoice });
  });

  app.patch(
    '/api/purchases/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const idx = db.purchases.findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'الفاتورة غير موجودة' });
        return;
      }

      const existing = db.purchases[idx];
      const body = req.body || {};

      const quantity =
        body.quantity !== undefined
          ? Math.max(0.01, Number(body.quantity) || existing.quantity)
          : existing.quantity;
      const purchaseUnitPrice =
        body.purchaseUnitPrice !== undefined
          ? Math.max(0, Number(body.purchaseUnitPrice) || 0)
          : existing.purchaseUnitPrice;
      const extraExpenses =
        body.extraExpenses !== undefined
          ? Math.max(0, Number(body.extraExpenses) || 0)
          : existing.extraExpenses;
      const sellingUnitPrice =
        body.sellingUnitPrice !== undefined
          ? Math.max(0, Number(body.sellingUnitPrice) || 0)
          : existing.sellingUnitPrice;

      let nextImageData = existing.invoiceImageData;
      if (body.invoiceImageData !== undefined) {
        const imgCheck = sanitizeInvoiceImageData(body.invoiceImageData);
        if (!imgCheck.ok) {
          res.status(400).json({ error: imgCheck.error });
          return;
        }
        nextImageData = imgCheck.value;
      }

      const metrics = computePurchaseMetrics({
        quantity,
        purchaseUnitPrice,
        extraExpenses,
        sellingUnitPrice,
      });

      const nextStatus =
        body.status === 'pending_review' || body.status === 'approved'
          ? body.status
          : 'approved';

      const syncNow = Boolean(body.syncToWarehouseCount) && !existing.syncToWarehouseCount;
      if (syncNow) {
        applyCountInventoryDelta({
          warehouseId: existing.warehouseId,
          periodKey: existing.periodKey,
          itemId: existing.itemId,
          purchasesInDelta: quantity,
          actualEndingDelta: quantity,
          setActualEndingIfCreated: quantity,
          updatedBy: `${actor.displayName} (اعتماد فاتورة)`,
        });
      }

      if (body.updateItemCost && metrics.effectiveUnitCost > 0) {
        const itemIdx = db.items.findIndex((i) => i.id === existing.itemId);
        if (itemIdx >= 0) {
          db.items[itemIdx] = {
            ...db.items[itemIdx],
            actualAvgCost: metrics.effectiveUnitCost,
          };
        }
      }

      const updated: ServerPurchaseInvoice = {
        ...existing,
        invoiceNo:
          typeof body.invoiceNo === 'string' && body.invoiceNo.trim()
            ? body.invoiceNo.trim().slice(0, 50)
            : existing.invoiceNo,
        supplierName:
          typeof body.supplierName === 'string'
            ? body.supplierName.trim().slice(0, 120)
            : existing.supplierName,
        notes:
          typeof body.notes === 'string'
            ? body.notes.trim().slice(0, 240)
            : existing.notes,
        quantity,
        purchaseUnitPrice,
        extraExpenses,
        totalPurchaseCost: metrics.totalPurchaseCost,
        sellingUnitPrice,
        totalSellingValue: metrics.totalSellingValue,
        effectiveUnitCost: metrics.effectiveUnitCost,
        costPct: metrics.costPct,
        netMarginValue: metrics.netMarginValue,
        invoiceImageData: nextImageData,
        status: nextStatus,
        syncToWarehouseCount: existing.syncToWarehouseCount || syncNow,
      };

      db.purchases[idx] = updated;

      if (updated.linkedBranchAdditionId && nextStatus === 'approved') {
        db.branchAdditions = db.branchAdditions.map((a) =>
          a.id === updated.linkedBranchAdditionId
            ? { ...a, status: 'reviewed' }
            : a
        );
      }

      persistDb();
      res.json({ ok: true, purchase: updated });
    }
  );

  app.delete(
    '/api/purchases/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      db.purchases = db.purchases.filter((p) => p.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  // ------------------------------------------------------------------
  // Transfers (Create = Admin Only, Complete Receipt = Admin OR Destination Warehouse Staff)
  // ------------------------------------------------------------------
  app.post(
    '/api/transfers',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const qty = Math.max(0, Number(body.quantity) || 0);
      if (qty <= 0 || body.fromWarehouseId === body.toWarehouseId) {
        res.status(400).json({ error: 'بيانات التحويل غير صالحة' });
        return;
      }

      const newTransfer: ServerWarehouseTransfer = {
        id: `trf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        ownerId: 'abufares_factory',
        referenceNo: String(body.referenceNo || `TR-${Date.now()}`).slice(0, 40),
        periodKey:
          typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
            ? body.periodKey
            : '2026-11',
        fromWarehouseId: String(body.fromWarehouseId || ''),
        toWarehouseId: String(body.toWarehouseId || ''),
        itemId: String(body.itemId || ''),
        quantity: qty,
        unitCost: Math.max(0, Number(body.unitCost) || 0),
        transferDate: String(body.transferDate || new Date().toISOString().slice(0, 10)).slice(
          0,
          32
        ),
        status:
          body.status === 'completed' || body.status === 'cancelled'
            ? body.status
            : 'pending',
        notes: String(body.notes || '').slice(0, 240),
      };

      db.transfers.push(newTransfer);

      if (body.syncCounts) {
        db.counts = db.counts.map((c) => {
          if (c.status !== 'open' || c.periodKey !== newTransfer.periodKey) return c;
          if (
            c.warehouseId === newTransfer.fromWarehouseId &&
            c.itemId === newTransfer.itemId
          ) {
            return { ...c, transfersOutQty: c.transfersOutQty + newTransfer.quantity };
          }
          if (
            c.warehouseId === newTransfer.toWarehouseId &&
            c.itemId === newTransfer.itemId
          ) {
            return { ...c, purchasesInQty: c.purchasesInQty + newTransfer.quantity };
          }
          return c;
        });
      }

      persistDb();
      res.status(201).json({ ok: true, transfer: newTransfer });
    }
  );

  app.post(
    '/api/transfers/:id/complete',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      if (user.role === 'accounting_clerk') {
        res.status(403).json({ error: 'صلاحيات موظف الحسابات مقصورة على رفع فواتير المشتريات فقط' });
        return;
      }
      const idx = db.transfers.findIndex((t) => t.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'إذن التحويل غير موجود' });
        return;
      }
      const trf = db.transfers[idx];
      if (
        isBranchScopedRole(user.role) &&
        trf.toWarehouseId !== user.assignedWarehouseId
      ) {
        res.status(403).json({ error: 'يمكنك تأكيد استلام التحويلات المرسلة لفرعك فقط' });
        return;
      }
      if (trf.status !== 'pending') {
        res.status(400).json({ error: 'هذا التحويل مكتمل أو ملغى بالفعل' });
        return;
      }
      db.transfers[idx] = { ...trf, status: 'completed' };
      persistDb();
      res.json({ ok: true });
    }
  );

  // ------------------------------------------------------------------
  // Owner & Accountant Only Management Endpoints
  // ------------------------------------------------------------------
  app.post(
    '/api/warehouses',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const wh: ServerWarehouse = {
        id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        ownerId: 'abufares_factory',
        code: String(body.code || '').trim().slice(0, 40),
        name: String(body.name || '').trim().slice(0, 120),
        type:
          body.type === 'factory_raw' ||
          body.type === 'factory_finished' ||
          body.type === 'restaurant_branch'
            ? body.type
            : 'restaurant_branch',
        location: String(body.location || '').trim().slice(0, 120),
        managerName: String(body.managerName || '').trim().slice(0, 80),
      };
      if (!wh.code || !wh.name) {
        res.status(400).json({ error: 'يرجى إدخال كود واسم المخزن' });
        return;
      }
      db.warehouses.push(wh);
      persistDb();
      res.status(201).json({ ok: true, warehouse: wh });
    }
  );

  app.post(
    '/api/items',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const imgCheck = sanitizeInvoiceImageData(body.imageData);
      if (!imgCheck.ok) {
        res.status(400).json({ error: imgCheck.error });
        return;
      }
      const item: ServerInventoryItem = {
        id: `item_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        ownerId: 'abufares_factory',
        sku: String(body.sku || '').trim().slice(0, 40),
        name: String(body.name || '').trim().slice(0, 120),
        category: VALID_CATEGORIES.has(body.category)
          ? body.category
          : 'لحوم ودواجن',
        unit: String(body.unit || 'كجم').trim().slice(0, 20),
        standardCost: Math.max(0, Number(body.standardCost) || 0),
        actualAvgCost: Math.max(0, Number(body.actualAvgCost) || 0),
        minStockLevel: Math.max(0, Number(body.minStockLevel) || 0),
        itemKind:
          body.itemKind === 'raw' ||
          body.itemKind === 'semi_finished' ||
          body.itemKind === 'finished' ||
          body.itemKind === 'packaging'
            ? body.itemKind
            : 'raw',
        imageData: imgCheck.value,
        imageName:
          imgCheck.value && typeof body.imageName === 'string'
            ? body.imageName.trim().slice(0, 120)
            : undefined,
      };
      if (!item.sku || !item.name) {
        res.status(400).json({ error: 'يرجى إدخال كود واسم الصنف' });
        return;
      }
      db.items.push(item);
      persistDb();
      res.status(201).json({ ok: true, item });
    }
  );

  app.post(
    '/api/items/extract-from-image',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const imgCheck = sanitizeInvoiceImageData(body.imageData);
      if (!imgCheck.ok || !imgCheck.value) {
        res.status(400).json({
          error: !imgCheck.ok
            ? imgCheck.error
            : 'يرجى إرفاق صورة قائمة الأصناف أو الفاتورة أولاً',
        });
        return;
      }

      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          code: 'GEMINI_KEY_MISSING',
          error:
            'القراءة التلقائية بالذكاء الاصطناعي غير مفعلة حالياً لعدم ضبط GEMINI_API_KEY في الإعدادات — يمكنك إدخال أو تعديل الأصناف يدوياً في الجدول بجانب الصورة مباشرة.',
        });
        return;
      }

      const match = imgCheck.value.match(
        /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i
      );
      if (!match) {
        res.status(400).json({ error: 'صيغة الصورة غير مدعومة' });
        return;
      }
      const mimeType = match[1].toLowerCase().replace('image/jpg', 'image/jpeg');
      const base64Data = match[2];

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
              {
                text:
                  'استخرج جميع الأصناف والبنود الظاهرة في هذه الصورة (سواء كانت فاتورة شراء أو قائمة أسعار أو كشف أصناف مكتوب أو مطبوع). ' +
                  'لكل صنف استخرج: name (اسم الصنف بالعربي كما يظهر بدقة)، unit (الوحدة مثل قطعة أو كجم أو لتر أو علبة أو باكت أو لفة)، ' +
                  'unitPrice (سعر الوحدة أو التكلفة رقم فقط، أو 0 إذا لم يوجد سعر)، quantity (الكمية رقم فقط أو 1 إذا لم توجد)، ' +
                  'sku (الكود إن وجد وإلا اتركه فارغاً)، ' +
                  'category (اختر الأنسب فقط من: لحوم ودواجن | حبوب وبقوليات | زيوت وطحينة | بهارات وإضافات | منتجات مصنعة | تغليف ومستهلكات)، ' +
                  'itemKind (اختر من: raw | semi_finished | finished | packaging). ' +
                  'واستخرج إن وجد: supplierName (اسم المورد) و invoiceNo (رقم الفاتورة).',
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                supplierName: { type: Type.STRING },
                invoiceNo: { type: Type.STRING },
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      sku: { type: Type.STRING },
                      category: { type: Type.STRING },
                      unit: { type: Type.STRING },
                      unitPrice: { type: Type.NUMBER },
                      quantity: { type: Type.NUMBER },
                      itemKind: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        });

        const rawText = (response.text ?? '{}').trim();
        const parsed = JSON.parse(rawText) as {
          supplierName?: string;
          invoiceNo?: string;
          items?: Array<Record<string, unknown>>;
        };

        const rawList = Array.isArray(parsed.items) ? parsed.items : [];
        const itemsOut = rawList
          .map((row, idx) => {
            const name = String(row?.name || '').trim().slice(0, 120);
            if (!name) return null;
            const unitPrice = Math.max(0, Number(row?.unitPrice) || 0);
            const quantity = Math.max(0, Number(row?.quantity) || 1);
            const category: ServerInventoryItem['category'] = VALID_CATEGORIES.has(
              String(row?.category || '')
            )
              ? (String(row.category) as ServerInventoryItem['category'])
              : 'تغليف ومستهلكات';
            const itemKind: ServerInventoryItem['itemKind'] =
              row?.itemKind === 'raw' ||
              row?.itemKind === 'semi_finished' ||
              row?.itemKind === 'finished' ||
              row?.itemKind === 'packaging'
                ? row.itemKind
                : category === 'تغليف ومستهلكات'
                ? 'packaging'
                : 'raw';
            const sku =
              String(row?.sku || '').trim().slice(0, 40) ||
              `IMG-${String(idx + 1).padStart(3, '0')}`;
            return {
              sku,
              name,
              category,
              unit: String(row?.unit || 'قطعة').trim().slice(0, 20) || 'قطعة',
              standardCost: Number(unitPrice.toFixed(2)),
              actualAvgCost: Number(unitPrice.toFixed(2)),
              minStockLevel: 50,
              itemKind,
              quantity: Number(quantity.toFixed(2)),
            };
          })
          .filter(Boolean);

        res.json({
          ok: true,
          supplierName: String(parsed.supplierName || '').trim().slice(0, 120),
          invoiceNo: String(parsed.invoiceNo || '').trim().slice(0, 60),
          items: itemsOut,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({
          error: `تعذر قراءة الصورة تلقائياً: ${message.slice(0, 140)}`,
        });
      }
    }
  );

  app.post(
    '/api/items/bulk-import',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const mode: 'merge' | 'replace' =
        body.mode === 'replace' ? 'replace' : 'merge';
      const rawItems = Array.isArray(body.items) ? body.items : null;

      if (!rawItems || rawItems.length === 0) {
        res.status(400).json({ error: 'لا توجد أصناف صالحة للاستيراد' });
        return;
      }
      if (rawItems.length > 1500) {
        res.status(400).json({ error: 'الحد الأقصى للاستيراد في المرة الواحدة هو 1500 صنف' });
        return;
      }

      const sharedImgCheck = sanitizeInvoiceImageData(body.sharedImageData);
      if (!sharedImgCheck.ok) {
        res.status(400).json({ error: sharedImgCheck.error });
        return;
      }
      const sharedImageData = sharedImgCheck.value;
      const sharedImageName =
        sharedImageData && typeof body.sharedImageName === 'string'
          ? body.sharedImageName.trim().slice(0, 120)
          : undefined;

      const existingBySku = new Map<string, ServerInventoryItem>();
      const existingByName = new Map<string, ServerInventoryItem>();
      for (const existing of db.items) {
        const s = existing.sku.trim().toLowerCase();
        const n = existing.name.trim().toLowerCase();
        if (s && !existingBySku.has(s)) existingBySku.set(s, existing);
        if (n && !existingByName.has(n)) existingByName.set(n, existing);
      }

      const usedSkus = new Set<string>();
      const usedIds = new Set<string>();
      const importedItems: ServerInventoryItem[] = [];
      let created = 0;
      let updated = 0;

      for (let i = 0; i < rawItems.length; i++) {
        const row = rawItems[i];
        if (!row || typeof row !== 'object') continue;

        const name = String(row.name || '').trim().slice(0, 120);
        if (!name) continue;

        let sku = String(row.sku || '').trim().slice(0, 40);
        if (!sku) {
          sku = `ITM-${String(importedItems.length + 1).padStart(3, '0')}`;
        }

        const skuKey = sku.toLowerCase();
        const nameKey = name.toLowerCase();

        let matched = existingBySku.get(skuKey) || existingByName.get(nameKey);
        if (matched && usedIds.has(matched.id)) {
          matched = undefined;
        }

        while (usedSkus.has(sku.toLowerCase())) {
          sku = `${sku.slice(0, 32)}-${importedItems.length + 1}`;
        }
        usedSkus.add(sku.toLowerCase());

        const stdRaw = Number(row.standardCost);
        const actRaw = Number(row.actualAvgCost);
        const minRaw = Number(row.minStockLevel);
        const standardCost =
          Number.isFinite(stdRaw) && stdRaw >= 0
            ? Number(stdRaw.toFixed(2))
            : 0;
        const actualAvgCost =
          Number.isFinite(actRaw) && actRaw >= 0
            ? Number(actRaw.toFixed(2))
            : standardCost;
        const minStockLevel =
          Number.isFinite(minRaw) && minRaw >= 0
            ? Number(minRaw.toFixed(2))
            : 10;

        const itemKind: ServerInventoryItem['itemKind'] =
          row.itemKind === 'raw' ||
          row.itemKind === 'semi_finished' ||
          row.itemKind === 'finished' ||
          row.itemKind === 'packaging'
            ? row.itemKind
            : 'raw';

        const category: ServerInventoryItem['category'] = VALID_CATEGORIES.has(
          row.category
        )
          ? (row.category as ServerInventoryItem['category'])
          : 'لحوم ودواجن';
        const unit = String(row.unit || 'كجم').trim().slice(0, 20) || 'كجم';

        const id = matched
          ? matched.id
          : `item_${Date.now()}_${i}_${crypto.randomBytes(2).toString('hex')}`;
        usedIds.add(id);

        if (matched) {
          updated++;
        } else {
          created++;
        }

        const itemImgCheck = sanitizeInvoiceImageData(row.imageData);
        if (!itemImgCheck.ok) {
          res.status(400).json({ error: itemImgCheck.error });
          return;
        }
        const itemImageData = itemImgCheck.value ?? sharedImageData;
        const itemImageName = itemImgCheck.value
          ? typeof row.imageName === 'string'
            ? row.imageName.trim().slice(0, 120)
            : undefined
          : sharedImageData
          ? sharedImageName
          : matched?.imageName;

        importedItems.push({
          id,
          ownerId: 'abufares_factory',
          sku,
          name,
          category,
          unit,
          standardCost: standardCost > 0 ? standardCost : actualAvgCost,
          actualAvgCost: actualAvgCost > 0 ? actualAvgCost : standardCost,
          minStockLevel,
          itemKind,
          imageData: itemImageData ?? matched?.imageData,
          imageName: itemImageName,
        });
      }

      if (importedItems.length === 0) {
        res.status(400).json({ error: 'لم يتم العثور على أي صنف يحمل اسماً صالحاً في الملف' });
        return;
      }

      if (mode === 'replace') {
        db.items = importedItems;
      } else {
        const merged = [...db.items];
        const idxById = new Map<string, number>();
        merged.forEach((it, idx) => idxById.set(it.id, idx));

        for (const nextItem of importedItems) {
          const existingIdx = idxById.get(nextItem.id);
          if (existingIdx !== undefined) {
            merged[existingIdx] = nextItem;
          } else {
            idxById.set(nextItem.id, merged.length);
            merged.push(nextItem);
          }
        }
        db.items = merged;
      }

      persistDb();
      res.json({
        ok: true,
        mode,
        created,
        updated,
        total: db.items.length,
        savedItems: importedItems.map((it) => ({
          id: it.id,
          sku: it.sku,
          name: it.name,
        })),
      });
    }
  );

  app.put(
    '/api/items/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const idx = db.items.findIndex((i) => i.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'الصنف غير موجود' });
        return;
      }
      const body = req.body || {};
      const prev = db.items[idx];
      let nextImageData = prev.imageData;
      let nextImageName = prev.imageName;
      if (body.imageData !== undefined) {
        const imgCheck = sanitizeInvoiceImageData(body.imageData);
        if (!imgCheck.ok) {
          res.status(400).json({ error: imgCheck.error });
          return;
        }
        nextImageData = imgCheck.value;
        nextImageName =
          imgCheck.value && typeof body.imageName === 'string'
            ? body.imageName.trim().slice(0, 120)
            : undefined;
      }
      db.items[idx] = {
        ...prev,
        sku: String(body.sku || prev.sku).trim().slice(0, 40),
        name: String(body.name || prev.name).trim().slice(0, 120),
        category: VALID_CATEGORIES.has(body.category) ? body.category : prev.category,
        unit: String(body.unit || prev.unit).trim().slice(0, 20),
        standardCost: Math.max(0, Number(body.standardCost ?? prev.standardCost) || 0),
        actualAvgCost: Math.max(
          0,
          Number(body.actualAvgCost ?? prev.actualAvgCost) || 0
        ),
        minStockLevel: Math.max(
          0,
          Number(body.minStockLevel ?? prev.minStockLevel) || 0
        ),
        itemKind:
          body.itemKind === 'raw' ||
          body.itemKind === 'semi_finished' ||
          body.itemKind === 'finished' ||
          body.itemKind === 'packaging'
            ? body.itemKind
            : prev.itemKind,
        imageData: nextImageData,
        imageName: nextImageName,
      };
      persistDb();
      res.json({ ok: true, item: db.items[idx] });
    }
  );

  app.delete(
    '/api/items/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      db.items = db.items.filter((i) => i.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/recipes',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const recipe: ServerRecipeBOM = {
        id: `rec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        ownerId: 'abufares_factory',
        code: String(body.code || '').trim().slice(0, 40),
        name: String(body.name || '').trim().slice(0, 120),
        scope: body.scope === 'restaurant_dish' ? 'restaurant_dish' : 'factory_bom',
        outputItemId: String(body.outputItemId || '').slice(0, 128),
        batchYieldQty: Math.max(0.01, Number(body.batchYieldQty) || 1),
        yieldUnit: String(body.yieldUnit || 'كجم').trim().slice(0, 20),
        directLaborCost: Math.max(0, Number(body.directLaborCost) || 0),
        overheadCost: Math.max(0, Number(body.overheadCost) || 0),
        wastePct: Math.min(200, Math.max(0, Number(body.wastePct) || 0)),
        packagingCost: Math.max(0, Number(body.packagingCost) || 0),
        sellingPrice: Math.max(0, Number(body.sellingPrice) || 0),
        ingredients: Array.isArray(body.ingredients) ? body.ingredients.slice(0, 25) : [],
      };
      db.recipes.push(recipe);
      persistDb();
      res.status(201).json({ ok: true, recipe });
    }
  );

  app.put(
    '/api/recipes/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const idx = db.recipes.findIndex((r) => r.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'الوصفة غير موجودة' });
        return;
      }
      const prev = db.recipes[idx];
      const body = req.body || {};
      const updated: ServerRecipeBOM = {
        ...prev,
        code:
          typeof body.code === 'string' && body.code.trim()
            ? body.code.trim().slice(0, 40)
            : prev.code,
        name:
          typeof body.name === 'string' && body.name.trim()
            ? body.name.trim().slice(0, 120)
            : prev.name,
        scope:
          body.scope === 'restaurant_dish' || body.scope === 'factory_bom'
            ? body.scope
            : prev.scope,
        batchYieldQty:
          body.batchYieldQty !== undefined
            ? Math.max(0.01, Number(body.batchYieldQty) || prev.batchYieldQty)
            : prev.batchYieldQty,
        yieldUnit:
          typeof body.yieldUnit === 'string' && body.yieldUnit.trim()
            ? body.yieldUnit.trim().slice(0, 20)
            : prev.yieldUnit,
        directLaborCost:
          body.directLaborCost !== undefined
            ? Math.max(0, Number(body.directLaborCost) || 0)
            : prev.directLaborCost,
        overheadCost:
          body.overheadCost !== undefined
            ? Math.max(0, Number(body.overheadCost) || 0)
            : prev.overheadCost,
        wastePct:
          body.wastePct !== undefined
            ? Math.min(200, Math.max(0, Number(body.wastePct) || 0))
            : prev.wastePct ?? 0,
        packagingCost:
          body.packagingCost !== undefined
            ? Math.max(0, Number(body.packagingCost) || 0)
            : prev.packagingCost ?? 0,
        sellingPrice:
          body.sellingPrice !== undefined
            ? Math.max(0, Number(body.sellingPrice) || 0)
            : prev.sellingPrice,
        ingredients: Array.isArray(body.ingredients)
          ? body.ingredients.slice(0, 25)
          : prev.ingredients,
      };
      db.recipes[idx] = updated;
      persistDb();
      res.json({ ok: true, recipe: updated });
    }
  );

  app.delete(
    '/api/recipes/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      db.recipes = db.recipes.filter((r) => r.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  // ------------------------------------------------------------------
  // Product Offers & Menu Profitability Calculator (Owner & Accountant ONLY)
  // ------------------------------------------------------------------
  app.post(
    '/api/product-offers',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const body = req.body || {};

      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 140) : '';
      if (!name || name.length < 2) {
        res.status(400).json({ error: 'يرجى إدخال اسم العرض الترويجي' });
        return;
      }

      const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, 25) : [];
      const sanitizedLines: ServerProductOfferLine[] = [];
      for (let i = 0; i < rawLines.length; i++) {
        const l = rawLines[i];
        if (!l || typeof l.name !== 'string' || !l.name.trim()) continue;
        const qty = Math.max(0.01, Number(l.qty) || 1);
        const unitIng = Math.max(0, Number(l.unitIngredientsCost) || 0);
        const unitWaste = Math.max(0, Number(l.unitWasteCost) || 0);
        const unitMfg = Math.max(0, Number(l.unitManufacturingCost) || 0);
        const unitPkg = Math.max(0, Number(l.unitPackagingCost) || 0);
        const unitTotal = Number((unitIng + unitWaste + unitMfg + unitPkg).toFixed(2));
        sanitizedLines.push({
          id: `ol_${Date.now()}_${i}`,
          sourceType: l.sourceType === 'recipe' ? 'recipe' : 'custom',
          recipeId: typeof l.recipeId === 'string' ? l.recipeId : undefined,
          name: l.name.trim().slice(0, 120),
          qty,
          unitIngredientsCost: Number(unitIng.toFixed(2)),
          unitWasteCost: Number(unitWaste.toFixed(2)),
          unitManufacturingCost: Number(unitMfg.toFixed(2)),
          unitPackagingCost: Number(unitPkg.toFixed(2)),
          unitTotalCost: unitTotal,
        });
      }

      if (sanitizedLines.length === 0) {
        res.status(400).json({ error: 'يرجى إضافة منتج واحد على الأقل داخل العرض' });
        return;
      }

      const offerPrice = Math.max(0, Number(body.offerPrice) || 0);
      const regularPrice = Math.max(0, Number(body.regularPrice) || 0);
      const extraWastePct = Math.min(200, Math.max(0, Number(body.extraWastePct) || 0));
      const extraManufacturingCost = Math.max(0, Number(body.extraManufacturingCost) || 0);
      const extraPackagingCost = Math.max(0, Number(body.extraPackagingCost) || 0);

      const linesCostSum = sanitizedLines.reduce(
        (sum, l) => sum + l.qty * l.unitTotalCost,
        0
      );
      const extraWasteCost = Number(((linesCostSum * extraWastePct) / 100).toFixed(2));
      const totalCost = Number(
        (linesCostSum + extraWasteCost + extraManufacturingCost + extraPackagingCost).toFixed(2)
      );
      const netProfit = Number((offerPrice - totalCost).toFixed(2));
      const costPct =
        offerPrice > 0 ? Number(((totalCost / offerPrice) * 100).toFixed(2)) : 0;
      const isLoss = offerPrice <= 0 || netProfit < 0 || totalCost >= offerPrice;

      const offer: ServerProductOffer = {
        id: `off_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        name,
        periodKey:
          typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
            ? body.periodKey
            : '2026-11',
        offerType: body.offerType === 'single' ? 'single' : 'bundle',
        offerPrice: Number(offerPrice.toFixed(2)),
        regularPrice: Number(regularPrice.toFixed(2)),
        extraWastePct,
        extraWasteCost,
        extraManufacturingCost: Number(extraManufacturingCost.toFixed(2)),
        extraPackagingCost: Number(extraPackagingCost.toFixed(2)),
        lines: sanitizedLines,
        totalCost,
        costPct,
        netProfit,
        isLoss,
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '',
        createdByName: actor.displayName,
        createdAt: new Date().toISOString(),
      };

      db.productOffers.unshift(offer);
      persistDb();
      res.status(201).json({ ok: true, offer });
    }
  );

  app.delete(
    '/api/product-offers/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      db.productOffers = db.productOffers.filter((o) => o.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/batches',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const batch: ServerProductionBatch = {
        id: `bat_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        ownerId: 'abufares_factory',
        batchCode: String(body.batchCode || '').trim().slice(0, 40),
        periodKey:
          typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
            ? body.periodKey
            : '2026-11',
        recipeId: String(body.recipeId || ''),
        recipeName: String(body.recipeName || '').slice(0, 120),
        plannedQty: Math.max(0.01, Number(body.plannedQty) || 1),
        actualYieldQty: Math.max(0, Number(body.actualYieldQty) || 0),
        standardBatchCost: Math.max(0, Number(body.standardBatchCost) || 0),
        actualMaterialCost: Math.max(0, Number(body.actualMaterialCost) || 0),
        actualLaborOverhead: Math.max(0, Number(body.actualLaborOverhead) || 0),
        batchDate: String(body.batchDate || new Date().toISOString().slice(0, 10)).slice(
          0,
          32
        ),
        status: body.status === 'completed' ? 'completed' : 'in_progress',
        notes: String(body.notes || '').slice(0, 240),
      };
      db.batches.push(batch);
      persistDb();
      res.status(201).json({ ok: true, batch });
    }
  );

  app.post(
    '/api/batches/:id/complete',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const idx = db.batches.findIndex((b) => b.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'التشغيلة غير موجودة' });
        return;
      }
      db.batches[idx] = { ...db.batches[idx], status: 'completed' };
      persistDb();
      res.json({ ok: true });
    }
  );

  // Overload Endpoints (Admin Only)
  app.post(
    '/api/overload',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const body = req.body || {};
      const qty = Math.max(0, Number(body.quantity) || 0);
      const unitPrice = Math.max(0, Number(body.unitPrice) || 0);
      const entry: ServerOverloadEntry = {
        id: `ovl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        periodKey:
          typeof body.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(body.periodKey)
            ? body.periodKey
            : '2026-11',
        title: String(body.title || '').trim().slice(0, 140),
        category: VALID_OVERLOAD_CATEGORIES.has(body.category)
          ? body.category
          : 'material_excess',
        warehouseId: String(body.warehouseId || ''),
        itemId: typeof body.itemId === 'string' && body.itemId ? body.itemId : undefined,
        quantity: qty,
        unit: String(body.unit || 'وحدة').trim().slice(0, 20),
        unitPrice,
        totalCost: qty * unitPrice,
        entryDate: String(body.entryDate || new Date().toISOString().slice(0, 10)).slice(
          0,
          32
        ),
        status: 'pending',
        notes: String(body.notes || '').trim().slice(0, 300),
      };
      if (!entry.title) {
        res.status(400).json({ error: 'يرجى إدخال وصف بند الأوفرلود' });
        return;
      }
      db.overloadEntries.unshift(entry);
      persistDb();
      res.status(201).json({ ok: true, entry });
    }
  );

  app.patch(
    '/api/overload/:id/toggle',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const idx = db.overloadEntries.findIndex((e) => e.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'البند غير موجود' });
        return;
      }
      const prev = db.overloadEntries[idx];
      db.overloadEntries[idx] = {
        ...prev,
        status: prev.status === 'approved' ? 'pending' : 'approved',
      };
      persistDb();
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/overload/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      db.overloadEntries = db.overloadEntries.filter((e) => e.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/reseed',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const periodKey =
        typeof req.body?.periodKey === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(req.body.periodKey)
          ? req.body.periodKey
          : '2026-11';
      const seeded = buildInitialFactoryData(periodKey);
      db = {
        users: db.users,
        ...seeded,
      };
      persistDb();
      res.json({ ok: true });
    }
  );

  // ------------------------------------------------------------------
  // Staff Account Management (Owner & Accounting Manager Only)
  // ------------------------------------------------------------------
  app.get(
    '/api/staff',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res) => {
      res.json({ staffUsers: db.users.map(toSafeStaffSummary) });
    }
  );

  app.post(
    '/api/staff',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const body = req.body || {};
      const username = sanitizeUsername(body.username);
      const displayName =
        typeof body.displayName === 'string'
          ? body.displayName.trim().slice(0, 80)
          : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const requestedRole: ServerUserRole =
        body.role === 'accountant'
          ? 'accountant'
          : body.role === 'accounting_clerk'
          ? 'accounting_clerk'
          : body.role === 'branch_manager'
          ? 'branch_manager'
          : body.role === 'owner'
          ? 'owner'
          : 'warehouse_staff';
      const assignedWarehouseId =
        typeof body.assignedWarehouseId === 'string'
          ? body.assignedWarehouseId
          : undefined;

      if (requestedRole === 'owner' && actor.role !== 'owner') {
        res.status(403).json({ error: 'فقط الأونر يمكنه إنشاء حساب أونر' });
        return;
      }

      if (!isValidUsernameFormat(username)) {
        res.status(400).json({
          error: 'اسم المستخدم يجب أن يكون بالإنجليزية (3–40 حرفاً: حروف أو أرقام أو . _ -)',
        });
        return;
      }

      const envOwner = getEnvOwnerConfig();
      if (
        (envOwner.configured && username === envOwner.username) ||
        db.users.some((u) => u.username === username)
      ) {
        res.status(409).json({ error: 'اسم المستخدم مسجل بالفعل، اختر اسماً آخر' });
        return;
      }

      if (!displayName || displayName.length < 2) {
        res.status(400).json({ error: 'يرجى إدخال اسم الموظف الكامل' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 6 أحرف' });
        return;
      }

      if (isBranchScopedRole(requestedRole)) {
        const wh = db.warehouses.find((w) => w.id === assignedWarehouseId);
        if (!wh) {
          res.status(400).json({ error: 'يرجى اختيار الفرع أو المخزن المخصص للحساب' });
          return;
        }
      }

      const newUser: ServerUserRecord = {
        id: `usr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        username,
        displayName,
        passwordHash: hashPassword(password),
        role: requestedRole,
        assignedWarehouseId: isBranchScopedRole(requestedRole)
          ? assignedWarehouseId
          : undefined,
        isActive: true,
        tokenVersion: 1,
        createdAt: new Date().toISOString(),
      };
      db.users.push(newUser);
      persistDb();
      res.status(201).json({ ok: true, user: toSafeStaffSummary(newUser) });
    }
  );

  app.patch(
    '/api/staff/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const idx = db.users.findIndex((u) => u.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'المستخدم غير موجود' });
        return;
      }

      const target = db.users[idx];
      if (target.role === 'owner' && actor.role !== 'owner') {
        res.status(403).json({ error: 'لا يمكن تعديل حساب الأونر إلا من الأونر نفسه' });
        return;
      }

      const body = req.body || {};
      let nextTokenVersion = target.tokenVersion;

      let nextUsername = target.username;
      if (typeof body.username === 'string' && body.username.trim().length > 0) {
        const candidateUsername = sanitizeUsername(body.username);
        if (!isValidUsernameFormat(candidateUsername)) {
          res.status(400).json({
            error:
              'اسم المستخدم يجب أن يكون بالإنجليزية (3–40 حرفاً: حروف أو أرقام أو . _ -)',
          });
          return;
        }
        if (candidateUsername !== target.username) {
          const envOwner = getEnvOwnerConfig();
          if (
            (envOwner.configured && candidateUsername === envOwner.username) ||
            db.users.some((u) => u.id !== target.id && u.username === candidateUsername)
          ) {
            res.status(409).json({ error: 'اسم المستخدم مسجل بالفعل، اختر اسماً آخر' });
            return;
          }
          nextUsername = candidateUsername;
          nextTokenVersion += 1;
        }
      }

      let nextPasswordHash = target.passwordHash;
      if (typeof body.password === 'string' && body.password.length > 0) {
        if (body.password.length < 6 || body.password.length > 128) {
          res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن لا تقل عن 6 أحرف' });
          return;
        }
        nextPasswordHash = hashPassword(body.password);
        nextTokenVersion += 1;
      }

      let nextIsActive = target.isActive;
      if (typeof body.isActive === 'boolean') {
        if (target.id === actor.id && !body.isActive) {
          res.status(400).json({ error: 'لا يمكنك إيقاف حسابك الحالي' });
          return;
        }
        nextIsActive = body.isActive;
        if (!nextIsActive) nextTokenVersion += 1;
      }

      let nextRole = target.role;
      if (
        body.role === 'accountant' ||
        body.role === 'accounting_clerk' ||
        body.role === 'branch_manager' ||
        body.role === 'warehouse_staff'
      ) {
        if (target.role === 'owner') {
          res.status(400).json({ error: 'لا يمكن تغيير دور حساب الأونر الأساسي' });
          return;
        }
        nextRole = body.role;
        nextTokenVersion += 1;
      }

      let nextWarehouseId = target.assignedWarehouseId;
      if (isBranchScopedRole(nextRole)) {
        const candidateWh =
          typeof body.assignedWarehouseId === 'string'
            ? body.assignedWarehouseId
            : target.assignedWarehouseId;
        if (!db.warehouses.some((w) => w.id === candidateWh)) {
          res.status(400).json({ error: 'يرجى تحديد فرع أو مخزن صالح للحساب' });
          return;
        }
        nextWarehouseId = candidateWh;
      } else {
        nextWarehouseId = undefined;
      }

      const updated: ServerUserRecord = {
        ...target,
        username: nextUsername,
        displayName:
          typeof body.displayName === 'string' && body.displayName.trim().length >= 2
            ? body.displayName.trim().slice(0, 80)
            : target.displayName,
        passwordHash: nextPasswordHash,
        role: nextRole,
        assignedWarehouseId: nextWarehouseId,
        isActive: nextIsActive,
        tokenVersion: nextTokenVersion,
      };
      db.users[idx] = updated;
      persistDb();

      const selfAuth =
        target.id === actor.id
          ? {
              token: createSessionToken({
                uid: updated.id,
                username: updated.username,
                role: updated.role,
                assignedWarehouseId: updated.assignedWarehouseId,
                tokenVersion: updated.tokenVersion,
              }),
              user: {
                id: updated.id,
                username: updated.username,
                displayName: updated.displayName,
                role: updated.role,
                assignedWarehouseId: updated.assignedWarehouseId,
              },
            }
          : undefined;

      res.json({ ok: true, user: toSafeStaffSummary(updated), selfAuth });
    }
  );

  app.delete(
    '/api/staff/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const target = db.users.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'المستخدم غير موجود' });
        return;
      }
      if (target.id === actor.id) {
        res.status(400).json({ error: 'لا يمكنك حذف حسابك الحالي' });
        return;
      }
      if (target.role === 'owner') {
        res.status(403).json({ error: 'لا يمكن حذف حساب الأونر' });
        return;
      }
      db.users = db.users.filter((u) => u.id !== req.params.id);
      persistDb();
      res.json({ ok: true });
    }
  );

  // ------------------------------------------------------------------
  // Frontend Serving (Vite Dev Middleware or Production Static Dist)
  // ------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Abu Fares Factory Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
