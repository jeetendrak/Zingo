import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

export const LoadingSkeleton: React.FC<{ rows?: number; className?: string }> = ({
  rows = 3,
  className = '',
}) => (
  <div className={`space-y-3 ${className}`} aria-busy="true">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="h-20 w-full animate-pulse rounded-2xl border border-black/5 bg-white/80"
      />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-black/8 bg-white px-6 py-12 text-center">
    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F8F9F5] text-neutral-500">
      <Inbox className="h-6 w-6" />
    </span>
    <h3 className="mt-4 font-display text-base font-bold text-[#172019]">{title}</h3>
    <p className="mt-1.5 max-w-sm text-sm text-neutral-600">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Unable to load data', message, onRetry }) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/60 px-6 py-10 text-center">
    <AlertCircle className="h-8 w-8 text-red-600" />
    <h3 className="mt-3 font-display text-base font-bold text-[#172019]">{title}</h3>
    <p className="mt-1 max-w-md text-sm text-neutral-700">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#172019] px-4 py-2 text-xs font-semibold text-white hover:bg-black"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Retry
      </button>
    )}
  </div>
);
