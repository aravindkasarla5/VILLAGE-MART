import React, { useEffect, useState } from "react";
import { User } from "lucide-react";
import { cn } from "../lib/utils";

interface UserAvatarProps {
  src?: string | null;
  alt?: string;
  className?: string;
  iconSize?: number;
  iconClassName?: string;
}

export default function UserAvatar({
  src,
  alt = "Profile photo",
  className,
  iconSize = 18,
  iconClassName,
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanSrc = typeof src === "string" ? src.trim() : "";
  const showImage = Boolean(cleanSrc) && !failed;

  return (
    <div
      className={cn(
        "overflow-hidden flex items-center justify-center shrink-0 select-none",
        className
      )}
    >
      {showImage ? (
        <img
          src={cleanSrc}
          alt={alt}
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <User size={iconSize} className={iconClassName} aria-hidden="true" />
      )}
    </div>
  );
}

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_RAW_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_DATA_URL_CHARS = 140000;

export function compressProfilePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_TYPES.has(file.type)) {
      reject(new Error("Please choose a JPG, PNG, or WebP image."));
      return;
    }
    if (file.size > MAX_RAW_BYTES) {
      reject(new Error("Image is too large. Please pick a photo under 10 MB."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        try {
          const targetSize = 256;
          const canvas = document.createElement("canvas");
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("Could not process image in browser."));
            return;
          }

          // Center-crop to a clean square
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetSize, targetSize);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

          let dataUrl = canvas.toDataURL("image/jpeg", 0.84);
          if (dataUrl.length > MAX_DATA_URL_CHARS) {
            dataUrl = canvas.toDataURL("image/jpeg", 0.68);
          }
          if (dataUrl.length > MAX_DATA_URL_CHARS) {
            reject(new Error("Compressed photo is still too large. Please try another image."));
            return;
          }
          resolve(dataUrl);
        } catch {
          reject(new Error("Failed to process selected photo."));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}
