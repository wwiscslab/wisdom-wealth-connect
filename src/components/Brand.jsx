export const BRAND_NAME = 'Wisdom Wealth Connect';

export default function Brand({ light = false, compact = false, className = '' }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <img
        src="/logo.png"
        alt={`${BRAND_NAME} logo`}
        className={`${compact ? 'h-9 w-9' : 'h-11 w-11'} flex-shrink-0 rounded-xl object-contain`}
      />
      <div className="min-w-0">
        <p className={`${light ? 'text-white' : 'text-slate-900'} ${compact ? 'text-base' : 'text-xl'} font-bold leading-tight tracking-tight`}>
          {BRAND_NAME}
        </p>
        <p className={`${light ? 'text-blue-200/80' : 'text-slate-500'} ${compact ? 'text-[11px]' : 'text-sm'}`}>
          School Management System
        </p>
      </div>
    </div>
  );
}
