# Security Specification — Abu Fares Al-Souri Costing & Inventory System

## 1. Data Invariants
1. **Strict Workspace Ownership**: Every document in `warehouses`, `items`, `inventoryCounts`, `recipes`, `transfers`, and `productionBatches` must belong to a verified authenticated user (`ownerId == request.auth.uid`), and `ownerId` is immutable after creation.
2. **Referential Integrity**:
   - An `inventoryCounts` record cannot be created unless both `warehouseId` and `itemId` exist in `warehouses` and `items` AND are owned by `request.auth.uid`.
   - A `transfers` record cannot be created unless `fromWarehouseId`, `toWarehouseId`, and `itemId` exist, are owned by `request.auth.uid`, and `fromWarehouseId != toWarehouseId`.
   - A `productionBatches` record cannot be created unless `recipeId` exists and is owned by `request.auth.uid`.
3. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation; `createdAt` is immutable on update and `updatedAt` must equal `request.time`.
4. **Terminal State Locking**:
   - Once an `inventoryCounts` document reaches `status == 'audited'`, non-admin clients cannot modify quantities or reopen it without admin privilege.
   - Once a `transfers` document reaches `status == 'completed'` or `'cancelled'`, it cannot be altered.
   - Once a `productionBatches` document reaches `status == 'completed'`, it cannot be altered.
5. **Bounded Types & Sizes**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), all strings enforce explicit `.size()` upper bounds, numeric quantities/costs are `>= 0` (or `> 0` where required), and `recipes.ingredients` is capped at `<= 25` elements.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Read/List**: `GET /warehouses` without `request.auth`.
2. **Unverified Email Write**: `CREATE /warehouses/w1` with `email_verified: false`.
3. **Identity Spoofing on Create**: `CREATE /items/i1` with `ownerId: "victim_uid"`.
4. **Shadow Ghost Field Injection**: `CREATE /warehouses/w2` with extra field `isVerified: true`.
5. **Owner Mutation on Update**: `UPDATE /items/i1` changing `ownerId` to another UID.
6. **Client-Forged Timestamp**: `CREATE /warehouses/w3` with `createdAt` set to a past date instead of serverTimestamp (`request.time`).
7. **Orphaned Count Record**: `CREATE /inventoryCounts/c1` referencing a nonexistent `warehouseId: "fake_wh"`.
8. **Cross-Tenant Reference Hijack**: `CREATE /inventoryCounts/c2` referencing a `warehouseId` owned by another user.
9. **ID Poisoning Attack**: `CREATE /items/${'a'.repeat(300)}` exceeding 128 characters or containing `/../`.
10. **Negative Cost / Quantity Poisoning**: `CREATE /inventoryCounts/c3` with `actualEndingQty: -50` or `unitCost: -10`.
11. **Terminal State Bypass**: `UPDATE /inventoryCounts/c_audited` (where existing `status == 'audited'`) modifying `actualEndingQty`.
12. **Blanket Query Scraping**: `LIST /inventoryCounts` without filtering by `ownerId == request.auth.uid`.
