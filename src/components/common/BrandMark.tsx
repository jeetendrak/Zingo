import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const ZINGO_LOGO_SRC = '/assets/aistudio/Zingo_Quick_Grocery_Delivery_Logo_cc679997.png';

export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'md', className = '' }) => {
  const iconBox =
    size === 'sm'
      ? 'h-9 w-9 rounded-xl'
      : size === 'lg'
      ? 'h-14 w-14 rounded-2xl'
      : 'h-11 w-11 rounded-xl';
  const textCls = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <img
        src={ZINGO_LOGO_SRC}
        alt="ZINGO Quick Delivery logo"
        className={`${iconBox} object-cover shadow-xs`}
      />
      <span className={`font-display font-extrabold tracking-tight text-[#172019] ${textCls}`}>
        ZINGO
      </span>
    </span>
  );
};
