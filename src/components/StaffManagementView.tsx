import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  Power,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AuthUser,
  InventoryCountRecord,
  InventoryItem,
  StaffUserSummary,
  UserRole,
  Warehouse,
  WarehouseTransfer,
} from '../types';
import { formatNumber, VARIANCE_REASON_LABELS } from '../utils/costing';

interface StaffManagementViewProps {
  currentUser: AuthUser;
  staffUsers: StaffUserSummary[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  counts: InventoryCountRecord[];
  transfers: WarehouseTransfer[];
  onCreateStaff: (payload: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    assignedWarehouseId?: string;
  }) => Promise<void>;
  onUpdateStaff: (
    id: string,
    patch: {
      username?: string;
      displayName?: string;
      password?: string;
      role?: UserRole;
      assignedWarehouseId?: string;
      isActive?: boolean;
    }
  ) => Promise<void>;
  onDeleteStaff: (id: string) => Promise<void>;
}

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'الأونر (المالك)',
  accountant: 'مدير حسابات (كامل الصلاحيات: فواتير ومقارنة وطباعة وتكاليف)',
  accounting_clerk: 'موظف حسابات (رفع فواتير وإدخال بيانات الشراء فقط)',
  branch_manager: 'مدير فرع / مطعم (جرد يومي / أسبوعي / شهري لفرعه فقط)',
  warehouse_staff: 'موظف مخزن (جرد وكميات فقط)',
};

export const StaffManagementView: React.FC<StaffManagementViewProps> = ({
  currentUser,
  staffUsers,
  warehouses,
  items,
  counts,
  transfers,
  onCreateStaff,
  onUpdateStaff,
  onDeleteStaff,
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editTarget, setEditTarget] = useState<StaffUserSummary | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('warehouse_staff');

  // Live preview of what a warehouse employee sees
  const [previewWarehouseId, setPreviewWarehouseId] = useState<string>(
    warehouses.find((w) => w.type === 'restaurant_branch')?.id ||
      warehouses[0]?.id ||
      ''
  );
  const [showLivePreview, setShowLivePreview] = useState(true);

  // Add form state
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [role, setRole] = useState<UserRole>('warehouse_staff');
  const [assignedWarehouseId, setAssignedWarehouseId] = useState(
    warehouses[0]?.id || ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Transient credential handoff card (held in memory briefly so Owner can copy & send)
  const [handoffCreds, setHandoffCreds] = useState<{
    displayName: string;
    username: string;
    password: string;
    roleLabel: string;
    warehouseName?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const whMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w.name])),
    [warehouses]
  );

  const itemsMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const stats = useMemo(() => {
    const activeStaff = staffUsers.filter(
      (u) =>
        (u.role === 'warehouse_staff' || u.role === 'branch_manager') &&
        u.isActive
    ).length;
    const accountants = staffUsers.filter(
      (u) =>
        (u.role === 'accountant' || u.role === 'accounting_clerk') &&
        u.isActive
    ).length;
    const suspended = staffUsers.filter((u) => !u.isActive).length;
    return {
      total: staffUsers.length,
      activeStaff,
      accountants,
      suspended,
    };
  }, [staffUsers]);

  const previewWarehouse = useMemo(
    () => warehouses.find((w) => w.id === previewWarehouseId) || warehouses[0],
    [warehouses, previewWarehouseId]
  );

  const previewCounts = useMemo(() => {
    if (!previewWarehouse) return [];
    return counts.filter((c) => c.warehouseId === previewWarehouse.id);
  }, [counts, previewWarehouse]);

  const previewTransfers = useMemo(() => {
    if (!previewWarehouse) return [];
    return transfers.filter(
      (t) =>
        t.fromWarehouseId === previewWarehouse.id ||
        t.toWarehouseId === previewWarehouse.id
    );
  }, [transfers, previewWarehouse]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const cleanUser = username.trim().toLowerCase();
      const cleanName = displayName.trim();
      const needsBranch =
        role === 'warehouse_staff' || role === 'branch_manager';
      const targetWh = needsBranch ? assignedWarehouseId : undefined;
      await onCreateStaff({
        username: cleanUser,
        displayName: cleanName,
        password,
        role,
        assignedWarehouseId: targetWh,
      });
      setHandoffCreds({
        displayName: cleanName,
        username: cleanUser,
        password,
        roleLabel: ROLE_LABELS[role],
        warehouseName: targetWh ? whMap.get(targetWh) : undefined,
      });
      setCopied(false);
      setShowAddModal(false);
      setDisplayName('');
      setUsername('');
      setPassword('');
      setRole('warehouse_staff');
      setFeedback('تم إنشاء الحساب بنجاح. يمكنك نسخ بيانات الدخول أدناه وإرسالها للموظف.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب');
    } finally {
      setSaving(false);
    }
  };

  const openEditCredentialsModal = (u: StaffUserSummary) => {
    setError(null);
    setEditDisplayName(u.displayName);
    setEditUsername(u.username);
    setEditPassword('');
    setEditRole(u.role);
    setShowEditPassword(false);
    setEditTarget(u);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const cleanUsername = editUsername.trim().toLowerCase();
      const cleanName = editDisplayName.trim();
      await onUpdateStaff(editTarget.id, {
        username: cleanUsername,
        displayName: cleanName,
        ...(editTarget.role !== 'owner' && editRole !== editTarget.role
          ? { role: editRole }
          : {}),
        ...(editPassword.length > 0 ? { password: editPassword } : {}),
      });
      if (editTarget.id !== currentUser.id) {
        setHandoffCreds({
          displayName: cleanName,
          username: cleanUsername,
          password: editPassword.length > 0 ? editPassword : '(كلمة المرور الحالية لم تتغير)',
          roleLabel: ROLE_LABELS[editRole],
          warehouseName:
            editRole === 'warehouse_staff' || editRole === 'branch_manager'
              ? editTarget.assignedWarehouseId
                ? whMap.get(editTarget.assignedWarehouseId)
                : undefined
              : undefined,
        });
        setCopied(false);
      } else {
        setHandoffCreds(null);
      }
      setEditTarget(null);
      setEditPassword('');
      setFeedback(
        editTarget.id === currentUser.id
          ? 'تم تحديث اسم المستخدم وكلمة المرور لحسابك بنجاح.'
          : `تم تحديث بيانات دخول ${cleanName} بنجاح.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث بيانات الدخول');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: StaffUserSummary) => {
    setError(null);
    try {
      await onUpdateStaff(u.id, { isActive: !u.isActive });
      setFeedback(
        !u.isActive
          ? `تم تفعيل حساب ${u.displayName}.`
          : `تم إيقاف حساب ${u.displayName} ومنعه من الدخول.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة الحساب');
    }
  };

  const handleChangeWarehouse = async (u: StaffUserSummary, whId: string) => {
    setError(null);
    try {
      await onUpdateStaff(u.id, { assignedWarehouseId: whId });
      setFeedback(`تم نقل ${u.displayName} إلى المخزن الجديد.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير المخزن');
    }
  };

  const handleCopyCredentials = async () => {
    if (!handoffCreds) return;
    const text = [
      `بيانات دخول منظومة أبو فارس السوري`,
      `الاسم: ${handoffCreds.displayName}`,
      `الصلاحية: ${handoffCreds.roleLabel}`,
      handoffCreds.warehouseName ? `المخزن: ${handoffCreds.warehouseName}` : '',
      `اسم المستخدم: ${handoffCreds.username}`,
      `كلمة المرور: ${handoffCreds.password}`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            إجمالي الحسابات المسجلة
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono-num tabular-nums">
            {stats.total}
          </div>
          <div className="text-xs text-slate-500">إدارة وموظفي مخازن وحسابات</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            مديرو الفروع وأمناء المخازن
          </div>
          <div className="text-2xl font-bold text-amber-700 font-mono-num tabular-nums">
            {stats.activeStaff}
          </div>
          <div className="text-xs text-slate-500">بوابات معزولة بالفرع بدون أسعار</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            مديرو وموظفو الحسابات
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono-num tabular-nums">
            {stats.accountants}
          </div>
          <div className="text-xs text-slate-500">صلاحية التكاليف واعتماد الجرد</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">حسابات موقوفة</div>
          <div className="text-2xl font-bold text-red-600 font-mono-num tabular-nums">
            {stats.suspended}
          </div>
          <div className="text-xs text-slate-500">محجوبة عن تسجيل الدخول</div>
        </div>
      </div>

      {/* Role Security Policy & Create CTA */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 max-w-3xl">
          <Shield className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900">
              التحكم المركزي في الحسابات وكلمات المرور (الأونر ومدير الحسابات فقط)
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              لا يوجد تسجيل ذاتي للموظفين؛ فقط الأونر أو مدير الحسابات ينشئ اسم
              المستخدم وكلمة المرور لكل موظف مخزن أو موظف حسابات ويتحكم في إيقافه أو
              تعديل كلمة مروره.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(() => {
            const selfRecord = staffUsers.find((u) => u.id === currentUser.id);
            if (!selfRecord) return null;
            return (
              <button
                type="button"
                onClick={() => openEditCredentialsModal(selfRecord)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-800 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-4 h-4 text-amber-700" />
                <span>تعديل اسم المستخدم وكلمة المرور لحسابي</span>
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => {
              setError(null);
              setAssignedWarehouseId(warehouses[0]?.id || '');
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4 text-amber-400" />
            <span>إضافة موظف جديد</span>
          </button>
        </div>
      </div>

      {/* Transient Credentials Copy Card */}
      {handoffCreds && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold text-amber-950">
              بيانات دخول جاهزة للإرسال للموظف: {handoffCreds.displayName} (
              {handoffCreds.roleLabel}
              {handoffCreds.warehouseName ? ` · ${handoffCreds.warehouseName}` : ''})
            </div>
            <div className="text-xs text-amber-900 flex flex-wrap items-center gap-3">
              <span>
                اسم المستخدم:{' '}
                <strong className="font-mono-num" dir="ltr">
                  {handoffCreds.username}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                كلمة المرور:{' '}
                <strong className="font-mono-num" dir="ltr">
                  {handoffCreds.password}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCredentials}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ البيانات للموظف</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setHandoffCreds(null)}
              className="p-1.5 text-amber-800 hover:text-amber-950 cursor-pointer"
              title="إخفاء"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Accounts Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">الاسم الكامل</th>
                <th className="py-3 px-3">اسم المستخدم للدخول</th>
                <th className="py-3 px-3">الصلاحية / الدور</th>
                <th className="py-3 px-3">المخزن المخصص</th>
                <th className="py-3 px-3">الحالة</th>
                <th className="py-3 px-4 text-center">إدارة وتحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {staffUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    لا توجد حسابات موظفين إضافية بعد. اضغط على «إضافة موظف جديد» لإنشاء
                    حساب أمين مخزن أو موظف حسابات.
                  </td>
                </tr>
              ) : (
                staffUsers.map((u) => {
                  const isOwnerRow = u.role === 'owner';
                  const isSelf = u.id === currentUser.id;
                  const canModify = !isOwnerRow || currentUser.role === 'owner';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {u.displayName}
                        {isSelf && (
                          <span className="text-xs font-normal text-amber-700 mr-1.5">
                            (الحساب الحالي)
                          </span>
                        )}
                      </td>
                      <td
                        className="py-3 px-3 font-mono-num text-xs text-slate-700"
                        dir="ltr"
                      >
                        {u.username}
                      </td>
                      <td className="py-3 px-3 text-xs font-medium text-slate-700">
                        {ROLE_LABELS[u.role]}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {u.role === 'warehouse_staff' ||
                        u.role === 'branch_manager' ? (
                          <select
                            value={u.assignedWarehouseId || ''}
                            disabled={!canModify}
                            onChange={(e) => handleChangeWarehouse(u, e.target.value)}
                            className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
                          >
                            {warehouses.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.name}
                              </option>
                            ))}
                          </select>
                        ) : u.role === 'accounting_clerk' ? (
                          <span className="text-amber-700 font-medium">
                            بوابة رفع الفواتير والمشتريات فقط
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            جميع المخازن والحسابات ({whMap.size})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold">
                        {u.isActive ? (
                          <span className="text-emerald-700">نشط</span>
                        ) : (
                          <span className="text-red-600">موقوف</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="inline-flex items-center gap-2">
                          {(u.role === 'warehouse_staff' ||
                            u.role === 'branch_manager') &&
                            u.assignedWarehouseId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewWarehouseId(u.assignedWarehouseId!);
                                  setShowLivePreview(true);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-md cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>معاينة فرعه</span>
                              </button>
                            )}

                          {canModify && (
                            <button
                              type="button"
                              onClick={() => openEditCredentialsModal(u)}
                              title="تعديل اسم المستخدم وكلمة المرور"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>{isSelf ? 'تعديل حسابي' : 'اسم المستخدم / الباسورد'}</span>
                            </button>
                          )}

                          {canModify && !isSelf && !isOwnerRow && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(u)}
                                title={u.isActive ? 'إيقاف الحساب' : 'تفعيل الحساب'}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                                  u.isActive
                                    ? 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                                    : 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                                <span>{u.isActive ? 'إيقاف' : 'تفعيل'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => onDeleteStaff(u.id)}
                                title="حذف الحساب"
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Preview of What Warehouse Staff Sees */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-bold text-slate-900">
              معاينة حية لما يظهر لموظف المخزن عند تسجيل الدخول
            </h3>
            <p className="text-xs text-slate-500">
              توضح هذه المعاينة البيانات المسموح لموظف المخزن برؤيتها وإدخالها مقابل
              البيانات المحجوبة عنه تماماً
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={previewWarehouse?.id || ''}
              onChange={(e) => setPreviewWarehouseId(e.target.value)}
              aria-label="اختيار مخزن للمعاينة"
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  معاينة مخزن: {w.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowLivePreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {showLivePreview ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>إخفاء المعاينة</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>عرض المعاينة</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Allowed vs Blocked Comparison */}
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-slate-200 border-b border-slate-200 text-xs">
          <div className="p-5 space-y-2 bg-emerald-50/30">
            <div className="font-bold text-emerald-900 flex items-center gap-1.5">
              <Check className="w-4 h-4 text-emerald-600" />
              <span>ما يظهر لمدير الفرع وأمين المخزن فقط:</span>
            </div>
            <ul className="space-y-1 text-slate-700 list-disc pr-4 leading-relaxed">
              <li>اسم فرعه أو مخزنه المخصص فقط وأصنافه بالاسم والوحدة (بدون أي أسعار).</li>
              <li>
                <strong>مدير الفرع:</strong> بوابة مستقلة لإضافة كشوف الجرد اليومي
                والأسبوعي والشهري لمطعمه وإرسالها للإدارة مع أرشيف فرعه فقط.
              </li>
              <li>خانات إدخال: الوارد المستلم، المنصرف، جرد آخر المدة الفعلي، السبب، والملاحظات.</li>
              <li>التحويلات الخاصة بفرعه بالكمية فقط مع زر تأكيد الاستلام وقفل البنود المعتمدة.</li>
              <li>
                <strong>موظف الحسابات (إدخال ورفع فقط):</strong> شاشة مستقلة لإدخال
                بيانات شراء الصنف ورفع صورة الفاتورة فقط.
              </li>
            </ul>
          </div>

          <div className="p-5 space-y-2 bg-red-50/30">
            <div className="font-bold text-red-900 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-red-600" />
              <span>ما يُحجب عنهم تماماً من الخادم (لا يصلهم نهائياً):</span>
            </div>
            <ul className="space-y-1 text-slate-700 list-disc pr-4 leading-relaxed">
              <li>أسعار الشراء، تكلفة الوحدة، وإجمالي القيم المالية للمخزون (لفروع ومخازن).</li>
              <li>رصيد أول المدة، الاستهلاك المعياري، الرصيد الدفتري، وقيمة العجوزات والانحرافات.</li>
              <li>
                <strong>متابعة ومقارنة وطباعة الفواتير:</strong> استعراض سجل الفواتير،
                طباعتها، تحميل صورها أو شيتات الإكسل ومقارنة الأسعار مقصور على{' '}
                <strong>الأونر ومدير الحسابات فقط</strong> وممنوع على موظف الحسابات ومديري الفروع والمخازن.
              </li>
              <li>إضافة أو حذف الأصناف (مقصور على الأونر ومدير الحسابات فقط، عدا إضافات فرع مدير الفرع).</li>
              <li>بيانات وأرصدة وجرد باقي الفروع والمطاعم أو قائمة الموظفين والحسابات.</li>
            </ul>
          </div>
        </div>

        {showLivePreview && previewWarehouse && (
          <div className="p-5 bg-slate-50/70 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                شاشة الموظف لـ:{' '}
                <strong className="text-slate-900">{previewWarehouse.name}</strong>
              </span>
              <span>
                الأصناف الظاهرة: {previewCounts.length} · التحويلات الظاهرة:{' '}
                {previewTransfers.length} (الكميات فقط بدون أي أسعار)
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700">
                      <th className="py-2.5 px-4">الصنف والوحدة</th>
                      <th className="py-2.5 px-3 text-left">الوارد المستلم</th>
                      <th className="py-2.5 px-3 text-left">المنصرف / التجهيز</th>
                      <th className="py-2.5 px-3 text-left">جرد آخر المدة الفعلي</th>
                      <th className="py-2.5 px-3">السبب والملاحظات</th>
                      <th className="py-2.5 px-4 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewCounts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          لا توجد بنود جرد في هذا المخزن للفترة المختارة
                        </td>
                      </tr>
                    ) : (
                      previewCounts.map((c) => {
                        const it = itemsMap.get(c.itemId);
                        return (
                          <tr key={c.id}>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">
                                {it?.name || c.itemId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {it?.sku || ''} · {it?.unit || 'وحدة'}
                              </div>
                            </td>
                            <td
                              className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-800"
                              dir="ltr"
                            >
                              {formatNumber(c.purchasesInQty)}
                            </td>
                            <td
                              className="py-2.5 px-3 text-left font-mono-num tabular-nums text-slate-800"
                              dir="ltr"
                            >
                              {formatNumber(c.transfersOutQty)}
                            </td>
                            <td
                              className="py-2.5 px-3 text-left font-mono-num tabular-nums font-bold text-amber-800"
                              dir="ltr"
                            >
                              {formatNumber(c.actualEndingQty)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">
                              {VARIANCE_REASON_LABELS[c.varianceReason]}
                              {c.notes ? ` · ${c.notes}` : ''}
                            </td>
                            <td className="py-2.5 px-4 text-center">
                              {c.status === 'audited' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                  <Lock className="w-3 h-3" />
                                  معتمد ومغلق
                                </span>
                              ) : (
                                <span className="text-amber-700 font-medium">
                                  مفتوح للإدخال
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add Staff Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                إنشاء حساب موظف جديد
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم الموظف الكامل
                </label>
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="مثال: أ. خالد الدمشقي"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم المستخدم للدخول (حروف إنجليزية وأرقام فقط)
                </label>
                <input
                  required
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="khaled_nasr"
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  كلمة المرور (6 أحرف فأكثر)
                </label>
                <div className="relative">
                  <input
                    required
                    type={showAddPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddPassword((v) => !v)}
                    aria-label="إظهار أو إخفاء كلمة المرور"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showAddPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نوع الصلاحية
                </label>
                <select
                  value={role}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setRole(nextRole);
                    if (nextRole === 'branch_manager') {
                      const firstBranch = warehouses.find(
                        (w) => w.type === 'restaurant_branch'
                      );
                      if (firstBranch) setAssignedWarehouseId(firstBranch.id);
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="accounting_clerk">
                    موظف حسابات (رفع فواتير وإدخال بيانات الشراء فقط — بدون متابعة أو طباعة)
                  </option>
                  <option value="branch_manager">
                    مدير فرع / مطعم (جرد يومي وأسبوعي وشهري لفرعه فقط — بدون أسعار)
                  </option>
                  <option value="warehouse_staff">
                    موظف مخزن (جرد وكميات مخزنه فقط — بدون أسعار)
                  </option>
                  <option value="accountant">
                    مدير حسابات (كامل الصلاحيات: فواتير، مقارنة، طباعة وتكاليف)
                  </option>
                </select>
              </div>

              {(role === 'warehouse_staff' || role === 'branch_manager') && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {role === 'branch_manager'
                      ? 'الفرع / المطعم المخصص لهذا المدير'
                      : 'المخزن المخصص لهذا الموظف'}
                  </label>
                  <select
                    required
                    value={assignedWarehouseId}
                    onChange={(e) => setAssignedWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {error && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{saving ? 'جاري الإنشاء...' : 'حفظ الحساب'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Credentials Modal (Username + Display Name + Password for Anyone Including Self) */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  تعديل بيانات الدخول:{' '}
                  {editTarget.id === currentUser.id ? 'حسابك الحالي' : editTarget.displayName}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {ROLE_LABELS[editTarget.role]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCredentials} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  الاسم الكامل
                </label>
                <input
                  required
                  minLength={2}
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  اسم المستخدم للدخول (حروف إنجليزية وأرقام فقط)
                </label>
                <input
                  required
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  كلمة المرور الجديدة (اتركها فارغة للإبقاء على الحالية)
                </label>
                <div className="relative">
                  <input
                    type={showEditPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    minLength={6}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    aria-label="إظهار أو إخفاء كلمة المرور"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showEditPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {editTarget.role !== 'owner' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الدور / الصلاحية
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="accounting_clerk">
                      موظف حسابات (رفع فواتير وإدخال بيانات الشراء فقط)
                    </option>
                    <option value="accountant">
                      مدير حسابات (كامل الصلاحيات: فواتير، مقارنة، طباعة وتكاليف)
                    </option>
                    <option value="branch_manager">
                      مدير فرع / مطعم (جرد يومي وأسبوعي وشهري لفرعه فقط)
                    </option>
                    <option value="warehouse_staff">
                      موظف مخزن (جرد وكميات فقط)
                    </option>
                  </select>
                </div>
              )}

              {error && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
