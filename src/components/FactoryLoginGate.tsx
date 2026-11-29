import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { AuthStatusInfo } from '../hooks/useFactoryServerStore';
import { ThemeToggleButton } from './ThemeToggleButton';

interface FactoryLoginGateProps {
  authStatus: AuthStatusInfo;
  onLogin: (username: string, password: string) => Promise<void>;
  onBootstrapOwner: (payload: {
    username: string;
    displayName: string;
    password: string;
  }) => Promise<void>;
}

export const FactoryLoginGate: React.FC<FactoryLoginGateProps> = ({
  authStatus,
  onLogin,
  onBootstrapOwner,
}) => {
  const [username, setUsername] = useState(authStatus.ownerUsernameHint || '');
  const [displayName, setDisplayName] = useState('الأونر — مصنع أبو فارس السوري');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forceLoginMode, setForceLoginMode] = useState(false);

  useEffect(() => {
    if (authStatus.ownerUsernameHint) {
      setUsername((prev) => (prev ? prev : authStatus.ownerUsernameHint || ''));
    }
  }, [authStatus.ownerUsernameHint]);

  const isFirstRunSetup =
    authStatus.checked && !authStatus.initialized && !forceLoginMode;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUser = username.trim().replace(/^@+/, '');
    setSubmitting(true);
    try {
      await onLogin(cleanUser, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين');
      return;
    }
    setSubmitting(true);
    try {
      await onBootstrapOwner({
        username: username.trim(),
        displayName: displayName.trim(),
        password,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إعداد حساب الأونر');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-8"
      dir="rtl"
    >
      <div className="max-w-5xl w-full bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Right Side: Login or First-Run Setup Form */}
        <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-between space-y-6">
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
                  alt="شعار أبو فارس السوري"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0 bg-[#e9dcc4]"
                />
                <div className="min-w-0">
                  <h1 className="text-xl font-bold text-slate-900 truncate">
                    أبو فارس السوري
                  </h1>
                  <p className="text-xs text-slate-500">
                    منظومة تكاليف المصنع والمطاعم · بوابة الدخول الموحدة
                  </p>
                </div>
              </div>
              <ThemeToggleButton variant="compact" />
            </div>

            {!authStatus.checked ? (
              <div className="py-12 text-center text-sm text-slate-500">
                جاري التحقق من حالة الخادم...
              </div>
            ) : isFirstRunSetup ? (
              <form onSubmit={handleBootstrap} className="space-y-4">
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                    <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>تعيين دخول الأونر (مؤقت أو دائم)</span>
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    اكتب اسم مستخدم إنجليزي (مثل <strong dir="ltr">owner</strong>) وأي كلمة مرور من اختيارك للدخول وتجهيز الموقع الآن، ويمكنك تعديل اسم المستخدم وكلمة المرور في أي وقت لاحقاً من صفحة «الموظفون والصلاحيات».
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    الاسم الكامل (الأونر أو مدير الحسابات)
                  </label>
                  <input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم المستخدم للدخول (بالإنجليزية)
                  </label>
                  <input
                    required
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="owner"
                    className="w-full px-3.5 py-2.5 text-sm font-mono-num bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      كلمة المرور (6 أحرف فأكثر)
                    </label>
                    <div className="relative">
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        dir="ltr"
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      تأكيد كلمة المرور
                    </label>
                    <input
                      required
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>

                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  <span>
                    {submitting
                      ? 'جاري تفعيل المنظومة...'
                      : 'تفعيل حساب الأونر والدخول للمنظومة'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setForceLoginMode(true);
                  }}
                  className="w-full text-center text-xs font-semibold text-amber-700 hover:text-amber-800 underline cursor-pointer pt-1"
                >
                  تم تفعيل حساب الأونر مسبقاً؟ الانتقال إلى شاشة تسجيل الدخول
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-slate-900">
                    تسجيل الدخول بالصلاحيات
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    أدخل اسم المستخدم وكلمة المرور الخاصة بك. يتم توجيه الأونر ومدير
                    الحسابات إلى لوحة التكاليف الكاملة، ومدير الفرع أو موظف المخزن إلى
                    بوابة فرعه فقط.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    اسم المستخدم
                  </label>
                  <input
                    required
                    dir="ltr"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="مثال: owner أو khaled_miami"
                    className="w-full px-3.5 py-2.5 text-sm font-mono-num bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    كلمة المرور
                  </label>
                  <div className="relative">
                    <input
                      required
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="current-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label="إظهار أو إخفاء كلمة المرور"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Lock className="w-4 h-4 text-amber-400" />
                  <span>{submitting ? 'جاري التحقق...' : 'دخول إلى المنظومة'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                يتم إنشاء كلمات مرور موظفي المخازن وتعديلها وإيقافها من حساب الأونر أو
                مدير الحسابات فقط.
              </span>
            </div>
          </div>
        </div>

        {/* Left Side: Visual Factory Banner */}
        <div className="lg:col-span-6 relative min-h-[260px] lg:min-h-full bg-slate-900">
          <img
            src="/src/assets/images/factory_kitchen_banner_1795626593222.jpg"
            alt="مصنع تحضير المأكولات السورية أبو فارس"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent flex flex-col justify-end p-8 text-white space-y-3">
            <div className="text-xs font-medium text-amber-300">
              فصل الصلاحيات · حماية الأسعار والحسابات
            </div>
            <p className="text-lg font-bold leading-snug">
              بوابة جرد مستقلة لأمناء المخازن، ولوحة تكاليف وانحرافات متكاملة للإدارة
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-slate-200 border-t border-white/15">
              <div>
                <div className="font-semibold text-white">موظف المخزن</div>
                <div className="text-slate-300">
                  يسجل كميات الجرد والوارد بمخزنه دون رؤية أي أسعار أو أرباح
                </div>
              </div>
              <div>
                <div className="font-semibold text-white">الأونر ومدير الحسابات</div>
                <div className="text-slate-300">
                  تحكم كامل في الموظفين والتكاليف والأوفرلود واعتماد الجرد
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
