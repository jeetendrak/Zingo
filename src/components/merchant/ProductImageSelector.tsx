import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Link2, Star, Trash2, Upload } from 'lucide-react';
import { ProductImage } from '../common/ProductImage';
import { isStorageConfigured, uploadProductImage } from '../../utils/imageUpload';

export const PRODUCT_PRESET_IMAGES = [
  { label: 'Hybrid Red Tomatoes', url: '/products/hybrid-red-tomatoes.svg' },
  { label: 'Red Onions (Nasik)', url: '/products/red-onions-nasik.svg' },
  { label: 'Fresh Cooking Potatoes', url: '/products/fresh-cooking-potatoes.svg' },
  { label: 'Full Cream Fresh Milk', url: '/products/full-cream-fresh-milk.svg' },
  { label: 'Fresh Malai Paneer Block', url: '/products/fresh-malai-paneer-block.svg' },
  { label: '100% Whole Wheat Brown Bread', url: '/products/100-whole-wheat-brown-bread.svg' },
  { label: 'Chakki Fresh Whole Wheat Atta', url: '/products/chakki-fresh-whole-wheat-atta.svg' },
  { label: 'Matte Gel Sunscreen SPF 50', url: '/products/matte-gel-sunscreen-spf-50-pa.svg' },
  { label: 'Vitamin C Face Wash', url: '/products/vitamin-c-brightening-gel-face-wash.svg' },
  { label: 'Kettle Sea Salt Chips', url: '/products/kettle-cooked-sea-salt-potato-chips.svg' },
  { label: 'Tender Coconut Water', url: '/products/100-pure-tender-coconut-water.svg' },
  { label: 'Liquid Laundry Detergent', url: '/products/front-top-load-liquid-laundry-detergent.svg' },
  { label: 'A4 Long Notebook', url: '/products/a4-long-notebook.svg' },
  { label: 'Blue & Black Ball Pens', url: '/products/ball-pen-pack.svg' },
  { label: 'Geometry Instrument Box', url: '/products/geometry-box.svg' },
  { label: 'Wax Crayons & Sketch Pens', url: '/products/wax-crayons-pack.svg' },
];

interface ProductImageSelectorProps {
  merchantId: string;
  productId: string;
  primaryUrl: string;
  galleryUrls?: string[];
  onChangePrimary: (url: string) => void;
  onChangeGallery?: (urls: string[]) => void;
}

export const ProductImageSelector: React.FC<ProductImageSelectorProps> = ({
  merchantId,
  productId,
  primaryUrl,
  galleryUrls = [],
  onChangePrimary,
  onChangeGallery,
}) => {
  const [mode, setMode] = useState<'preset' | 'upload' | 'url'>('preset');
  const [urlInput, setUrlInput] = useState(primaryUrl || '');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allUrls = Array.from(
    new Set([primaryUrl, ...galleryUrls].filter((u): u is string => Boolean(u && u.trim())))
  );

  const addAndSelectImage = (url: string) => {
    const cleaned = url.trim();
    if (!cleaned) return;
    onChangePrimary(cleaned);
    if (onChangeGallery) {
      const next = Array.from(new Set([cleaned, ...galleryUrls])).slice(0, 6);
      onChangeGallery(next);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadSuccess('');
    setUploading(true);
    try {
      const res = await uploadProductImage({ file, merchantId, productId });
      addAndSelectImage(res.url);
      setUrlInput(res.url);
      setUploadSuccess(
        `Uploaded (${res.width || '?'}×${res.height || '?'} px) to Firebase Storage.`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload image.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveImage = (urlToRemove: string) => {
    const remaining = allUrls.filter((u) => u !== urlToRemove);
    if (onChangeGallery) onChangeGallery(remaining);
    if (primaryUrl === urlToRemove) {
      onChangePrimary(remaining[0] || PRODUCT_PRESET_IMAGES[0].url);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-black/10 bg-[#F8F9F5] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#172019]">Product Image (Preset, Upload, or URL)</span>
        <div className="flex rounded-xl border border-black/10 bg-white p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setMode('preset')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
              mode === 'preset' ? 'bg-[#172019] text-white' : 'text-neutral-600'
            }`}
          >
            <ImageIcon className="h-3 w-3" />
            Presets
          </button>
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
              mode === 'upload' ? 'bg-[#172019] text-white' : 'text-neutral-600'
            }`}
          >
            <Upload className="h-3 w-3" />
            Upload
          </button>
          <button
            type="button"
            onClick={() => setMode('url')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
              mode === 'url' ? 'bg-[#172019] text-white' : 'text-neutral-600'
            }`}
          >
            <Link2 className="h-3 w-3" />
            URL
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="h-24 w-28 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white">
          <ProductImage src={primaryUrl} alt="Primary product preview" className="h-full w-full" />
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          {mode === 'preset' && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-neutral-600">
                Choose from Built-in Preset Library
              </label>
              <select
                value={
                  PRODUCT_PRESET_IMAGES.some((p) => p.url === primaryUrl)
                    ? primaryUrl
                    : ''
                }
                onChange={(e) => {
                  if (e.target.value) {
                    addAndSelectImage(e.target.value);
                    setUrlInput(e.target.value);
                  }
                }}
                className="w-full rounded-xl border border-black/12 bg-white px-3 py-2 text-xs font-medium text-[#172019]"
              >
                <option value="">-- Select preset art --</option>
                {PRODUCT_PRESET_IMAGES.map((img) => (
                  <option key={img.url} value={img.url}>
                    {img.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'upload' && (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={handleFilePick}
                disabled={uploading}
                className="block w-full text-xs text-neutral-600 file:mr-3 file:rounded-xl file:border-0 file:bg-[#16A34A] file:px-3.5 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#15803D]"
              />
              <p className="text-[11px] text-neutral-500">
                JPG, JPEG, PNG, or WebP · Max 2 MB · Stored via Firebase Storage ({isStorageConfigured() ? 'bucket configured' : 'no bucket'}). No base64 stored in Firestore.
              </p>
              {uploading && (
                <p className="text-xs font-semibold text-[#16A34A]">Validating & uploading image...</p>
              )}
              {uploadError && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                  {uploadError}
                </p>
              )}
              {uploadSuccess && (
                <p className="text-[11px] font-semibold text-[#16A34A]">{uploadSuccess}</p>
              )}
            </div>
          )}

          {mode === 'url' && (
            <div className="space-y-2">
              <label className="mb-1 block text-[11px] font-semibold text-neutral-600">
                Direct HTTPS Image URL or /products/... Path
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://... or /products/hybrid-red-tomatoes.svg"
                  className="flex-1 rounded-xl border border-black/12 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => addAndSelectImage(urlInput)}
                  className="rounded-xl bg-[#172019] px-3.5 py-2 text-xs font-bold text-white hover:bg-black"
                >
                  Apply
                </button>
              </div>
            </div>
          )}

          {allUrls.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {allUrls.map((u) => {
                const isPrimary = u === primaryUrl;
                return (
                  <div
                    key={u}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                      isPrimary
                        ? 'border-[#16A34A] bg-[#16A34A]/10 font-bold text-[#172019]'
                        : 'border-black/10 bg-white text-neutral-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChangePrimary(u)}
                      title="Set as Primary Image"
                      className="inline-flex items-center gap-1 hover:text-[#16A34A]"
                    >
                      <Star className={`h-3 w-3 ${isPrimary ? 'fill-[#FFD600] text-[#FFD600]' : ''}`} />
                      <span className="max-w-[110px] truncate">
                        {isPrimary ? 'Primary' : u.split('/').pop() || 'Image'}
                      </span>
                    </button>
                    {allUrls.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(u)}
                        aria-label="Remove image"
                        className="text-neutral-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
