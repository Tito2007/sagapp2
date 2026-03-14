import { getApp, getApps, initializeApp } from 'firebase/app';
import { getDownloadURL, getStorage, ref, uploadString } from 'firebase/storage';
import firebaseConfig from '../config/firebaseConfig';

const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
const storage = getStorage(firebaseApp);

const getCloudinaryConfig = () => {
  const cloudName = String(process.env.REACT_APP_CLOUDINARY_CLOUD_NAME || '').trim();
  const uploadPreset = String(process.env.REACT_APP_CLOUDINARY_UPLOAD_PRESET || '').trim();
  const folder = String(process.env.REACT_APP_CLOUDINARY_FOLDER || 'sige/carnets').trim();

  if (!cloudName || !uploadPreset) {
    return null;
  }

  return {
    cloudName,
    uploadPreset,
    folder,
  };
};

const isLocalhost = () => {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
};

const shouldUploadCarnetMedia = () => {
  if (process.env.REACT_APP_ENABLE_CARNET_MEDIA_UPLOAD === 'true') {
    return true;
  }

  return !isLocalhost();
};

const canUploadToCloudinary = () => Boolean(getCloudinaryConfig());

const shouldAttemptFirebaseStorage = () => {
  if (String(process.env.REACT_APP_DISABLE_FIREBASE_STORAGE_UPLOAD || 'false').toLowerCase() === 'true') {
    return false;
  }

  return true;
};

const safeText = (value) => String(value || '').replace(/[<>&"']/g, (ch) => ({
  '<': '&lt;',
  '>': '&gt;',
  '&': '&amp;',
  '"': '&quot;',
  "'": '&#39;',
}[ch] || ch));

const slugify = (value) => String(value || '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/(^-|-$)/g, '') || 'carnet';

const encodeSvgToBase64 = (svg) => {
  const source = String(svg || '');

  if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
    const utf8 = unescape(encodeURIComponent(source));
    return window.btoa(utf8);
  }

  return btoa(unescape(encodeURIComponent(source)));
};

const rasterizeSvgDataUrlToJpegDataUrl = async (svgDataUrl) => {
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('carnet_svg_rasterize_failed'));
    img.src = svgDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = image.width || 860;
  canvas.height = image.height || 520;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('carnet_canvas_context_unavailable');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL('image/jpeg', 0.92);
};

const buildCarnetSvgDataUrl = ({ name, nomina, role, departmentName, qrCode }) => {
  const safeName = safeText(name || 'Sin nombre');
  const safeNomina = safeText(nomina || 'N/A');
  const safeRole = safeText(role || 'operator');
  const safeDept = safeText(departmentName || 'General');
  const safeQr = String(qrCode || '');

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="860" height="520" viewBox="0 0 860 520">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect width="860" height="520" rx="28" fill="url(#bg)"/>
  <rect x="28" y="28" width="804" height="464" rx="20" fill="rgba(255,255,255,0.08)"/>

  <text x="60" y="92" font-size="34" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">SIGE</text>
  <text x="60" y="124" font-size="18" font-family="Arial, sans-serif" fill="#dbeafe">Carnet Digital</text>

  <text x="60" y="200" font-size="20" font-family="Arial, sans-serif" fill="#bfdbfe">Nombre</text>
  <text x="60" y="234" font-size="30" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">${safeName}</text>

  <text x="60" y="292" font-size="20" font-family="Arial, sans-serif" fill="#bfdbfe">Nomina</text>
  <text x="60" y="326" font-size="28" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">${safeNomina}</text>

  <text x="60" y="378" font-size="20" font-family="Arial, sans-serif" fill="#bfdbfe">Rol</text>
  <text x="60" y="410" font-size="24" font-family="Arial, sans-serif" fill="#ffffff">${safeRole}</text>

  <text x="60" y="454" font-size="20" font-family="Arial, sans-serif" fill="#bfdbfe">Area</text>
  <text x="130" y="454" font-size="20" font-family="Arial, sans-serif" fill="#ffffff">${safeDept}</text>

  <rect x="560" y="120" width="240" height="280" rx="16" fill="#ffffff"/>
  ${safeQr ? `<image href="${safeQr}" x="580" y="160" width="200" height="200"/>` : ''}
  <text x="680" y="390" text-anchor="middle" font-size="14" font-family="Arial, sans-serif" fill="#334155">Escanea para validar</text>
</svg>`;

  const base64Svg = encodeSvgToBase64(svg);
  return `data:image/svg+xml;base64,${base64Svg}`;
};

export const uploadCarnetImageAndGetUrl = async ({ name, nomina, role, departmentName, qrCode }) => {
  if (!shouldUploadCarnetMedia()) {
    return null;
  }

  const svgDataUrl = buildCarnetSvgDataUrl({ name, nomina, role, departmentName, qrCode });
  const dataUrl = await rasterizeSvgDataUrlToJpegDataUrl(svgDataUrl);
  const fileName = `${slugify(nomina || name)}-${Date.now()}`;

  if (canUploadToCloudinary()) {
    const cfg = getCloudinaryConfig();
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`;

    try {
      const formData = new FormData();
      formData.append('file', dataUrl);
      formData.append('upload_preset', cfg.uploadPreset);
      formData.append('folder', `${cfg.folder}/${slugify(role)}`);
      formData.append('public_id', fileName);
      formData.append('resource_type', 'image');

      const response = await fetch(endpoint, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const raw = await response.text();
        throw new Error(`cloudinary_upload_failed: ${response.status} ${raw}`);
      }

      const payload = await response.json();
      const secureUrl = String(payload?.secure_url || '').trim();
      if (!secureUrl) {
        throw new Error('cloudinary_missing_secure_url');
      }

      return secureUrl;
    } catch (error) {
      console.warn('No se pudo subir carnet a Cloudinary; se intentara Firebase Storage.', error);
    }
  }

  if (!shouldAttemptFirebaseStorage()) {
    return null;
  }

  const storagePath = `carnets/${slugify(role)}/${fileName}.jpg`;
  const fileRef = ref(storage, storagePath);

  try {
    await uploadString(fileRef, dataUrl, 'data_url', {
      contentType: 'image/jpeg',
      cacheControl: 'public,max-age=31536000,immutable',
    });

    return getDownloadURL(fileRef);
  } catch (error) {
    console.warn('No se pudo subir carnet a Firebase Storage; se enviara mensaje sin imagen.', error);
    return null;
  }
};
