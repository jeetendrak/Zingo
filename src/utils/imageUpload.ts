import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { app } from '../lib/firebase';
import firebaseAppletConfig from '../../firebase-applet-config.json';

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
export const MAX_IMAGE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
  width?: number;
  height?: number;
}

export async function validateProductImageFile(file: File): Promise<ImageValidationResult> {
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase())) {
    return {
      valid: false,
      error: 'Unsupported format. Please upload a JPG, JPEG, PNG, or WebP image.',
    };
  }

  if (file.size <= 0 || file.size > MAX_IMAGE_FILE_BYTES) {
    return {
      valid: false,
      error: 'Image size must be greater than 0 and at most 2 MB.',
    };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);
      if (!width || !height || width < 80 || height < 80) {
        resolve({
          valid: false,
          error: 'Image dimensions must be at least 80×80 pixels.',
        });
        return;
      }
      resolve({ valid: true, width, height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        valid: false,
        error: 'Could not read image dimensions. File may be corrupted.',
      });
    };
    img.src = objectUrl;
  });
}

export function isStorageConfigured(): boolean {
  return Boolean(firebaseAppletConfig.storageBucket);
}

export interface ImageUploadResult {
  url: string;
  storagePath: string;
  width?: number;
  height?: number;
}

export async function uploadProductImage(params: {
  file: File;
  merchantId: string;
  productId: string;
}): Promise<ImageUploadResult> {
  const { file, merchantId, productId } = params;
  const validation = await validateProductImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid product image.');
  }

  if (!isStorageConfigured()) {
    throw new Error(
      'Firebase Storage bucket is not configured in this free-tier project. Please use a Preset Image or direct HTTPS Image URL instead.'
    );
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
  const storagePath = `merchants/${merchantId}/products/${productId}/${Date.now()}_${safeName}`;

  try {
    const storage = getStorage(app);
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, {
      contentType: file.type,
    });
    const url = await getDownloadURL(storageRef);
    return {
      url,
      storagePath,
      width: validation.width,
      height: validation.height,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Storage upload unavailable on current free-plan bucket (${msg}). You can pick a Preset Image or paste a direct Image URL without storing large base64 data in Firestore.`
    );
  }
}
