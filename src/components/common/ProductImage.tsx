import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface ProductImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export const ProductImage: React.FC<ProductImageProps> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F8F9F5] to-[#EAECE4] text-[#172019]/50 ${className}`}
      >
        <Package className="h-7 w-7 text-[#16A34A]/70" />
        <span className="mt-1.5 max-w-[85%] truncate px-2 text-[11px] font-medium text-[#172019]/60">
          {alt}
        </span>
      </div>
    );
  }

  const isVectorProductArt = src.endsWith('.svg');

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${isVectorProductArt ? 'object-contain bg-white' : 'object-cover'} ${className}`}
    />
  );
};
