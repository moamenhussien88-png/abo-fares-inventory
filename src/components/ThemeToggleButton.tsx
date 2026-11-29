import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useThemeMode } from '../hooks/useThemeMode';

interface ThemeToggleButtonProps {
  variant?: 'light-header' | 'dark-header' | 'compact';
  className?: string;
}

export const ThemeToggleButton: React.FC<ThemeToggleButtonProps> = ({
  variant = 'light-header',
  className = '',
}) => {
  const { isDark, toggleTheme } = useThemeMode();

  const label = isDark ? 'الوضع النهاري' : 'الوضع الليلي';
  const ariaLabel = isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي';

  const variantClasses =
    variant === 'dark-header'
      ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
      : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-100';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={ariaLabel}
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${variantClasses} ${className}`}
    >
      {isDark ? (
        <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
      )}
      <span className={variant === 'compact' ? 'hidden sm:inline' : ''}>
        {label}
      </span>
    </button>
  );
};
