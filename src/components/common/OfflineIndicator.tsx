import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-[#172019] px-4 py-2 text-xs font-semibold text-[#FFD600]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>You are currently offline. Live order updates and checkout require an internet connection.</span>
    </div>
  );
};
