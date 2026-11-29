import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';

export const AuthGate: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل تسجيل الدخول';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 lg:p-10" dir="rtl">
      <div className="max-w-5xl w-full bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Right Column (RTL Start): Content & Login */}
        <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#e9dcc4] shrink-0 border border-slate-200 flex items-center justify-center">
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-26_at_1.50.34_PM_49c6173c.jpeg"
                  alt="شعار مصنع ومطاعم أبو فارس السوري"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  أبو فارس السوري
                </h1>
                <p className="text-sm text-slate-500">
                  نظام إدارة التكاليف والمخازن للمصنع والمطاعم
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <h2 className="text-xl font-bold text-slate-900 leading-snug">
                منظومة الجرد الفعلي وحساب تكلفة التصنيع والانحرافات
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                بوابة الإدخال المركزية للمصنع لربط مخزن الخامات ومخزن الإنتاج التام بفروع
                المطاعم، ومتابعة أرصدة أول وآخر المدة، وكشف العجوزات والهدر بدقة محاسبية.
              </p>
            </div>

            <ul className="space-y-3 pt-2 border-t border-slate-100">
              <li className="flex items-start gap-2.5 text-sm text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>ربط مباشر بين مخازن المصنع وفروع المطاعم عبر أذون التحويل والجرد</span>
              </li>
              <li className="flex items-start gap-2.5 text-sm text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>حساب آلي لأول المدة، الوارد، الصادر، الرصيد الدفتري، والعجز أو الفائض</span>
              </li>
              <li className="flex items-start gap-2.5 text-sm text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>مقارنة التكلفة الفعلية بالمعيارية لوصفات التصنيع وأطباق المنيو</span>
              </li>
            </ul>
          </div>

          <div className="space-y-4">
            {errorMsg && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {errorMsg}
              </div>
            )}

            <button
              onClick={handleLogin}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-3 px-6 py-3.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-5 h-5 text-amber-400" />
              <span>
                {loading
                  ? 'جاري تسجيل الدخول...'
                  : 'تسجيل الدخول بحساب المصنع (Google)'}
              </span>
              <ArrowLeft className="w-4 h-4" />
            </button>

            <p className="text-xs text-slate-500 text-center">
              تُحفظ كافة بيانات المصنع والمخازن بشكل مؤمّن ومستمر لكل فترة محاسبية
            </p>
          </div>
        </div>

        {/* Left Column (RTL End): Editorial Factory Media */}
        <div className="lg:col-span-6 relative min-h-[280px] lg:min-h-[540px] bg-slate-900">
          <img
            src="/src/assets/images/factory_kitchen_banner_1795626593222.jpg"
            alt="خط تجهيز وتصنيع المأكولات السورية بمصنع أبو فارس"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/35 to-transparent flex flex-col justify-end p-8">
            <div className="space-y-1.5 text-white">
              <p className="text-xs text-amber-300 font-medium">
                المصنع المركزي · فروع المطاعم · الرقابة المخزنية
              </p>
              <p className="text-lg font-bold leading-snug">
                دقة حسابية من استلام الخامات حتى تكلفة الطبق النهائي
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
