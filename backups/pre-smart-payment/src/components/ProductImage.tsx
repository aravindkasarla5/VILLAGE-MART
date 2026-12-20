import React, { useState, useEffect } from "react";
import { ShoppingBag } from "lucide-react";
import { matchGroceryPhoto } from "../lib/catalogData";

interface ProductImageProps {
  src?: string;
  alt: string;
  category?: string;
  className?: string;
  compact?: boolean;
}

export default function ProductImage({
  src,
  alt,
  category,
  className = "w-full h-full object-cover",
  compact = false,
}: ProductImageProps) {
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  useEffect(() => {
    setPrimaryFailed(false);
    setFallbackFailed(false);
  }, [src, alt, category]);

  const trimmed = src?.trim();
  const isValidSrc =
    trimmed &&
    (trimmed.startsWith("http://") ||
      trimmed.startsWith("https://") ||
      trimmed.startsWith("/") ||
      trimmed.startsWith("data:image/"));

  const matchedLocalPhoto = matchGroceryPhoto(alt, category);
  const activeSrc = isValidSrc && !primaryFailed ? trimmed : matchedLocalPhoto;

  if (!fallbackFailed) {
    return (
      <img
        src={activeSrc}
        alt={alt}
        className={className}
        referrerPolicy="no-referrer"
        onError={() => {
          if (activeSrc === trimmed && isValidSrc) {
            setPrimaryFailed(true);
          } else {
            setFallbackFailed(true);
          }
        }}
      />
    );
  }

  return (
    <div
      className="w-full h-full bg-gradient-to-br from-amber-50 via-stone-100 to-orange-50 text-amber-900 flex flex-col items-center justify-center p-3 text-center select-none"
      aria-label={alt}
    >
      <ShoppingBag size={compact ? 20 : 32} strokeWidth={1.6} className="opacity-70" />
      {!compact && (
        <span className="mt-2 text-xs font-semibold tracking-tight opacity-80 line-clamp-1 max-w-[90%]">
          {alt}
        </span>
      )}
    </div>
  );
}
