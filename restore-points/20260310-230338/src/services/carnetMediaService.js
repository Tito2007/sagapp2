import { getApp, getApps, initializeApp } from 'firebase/app';
import { getDownloadURL, getStorage, ref, uploadString } from 'firebase/storage';
import firebaseConfig from '../config/firebaseConfig';

const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
const storage = getStorage(firebaseApp);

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

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

export const uploadCarnetImageAndGetUrl = async ({ name, nomina, role, departmentName, qrCode }) => {
  if (!shouldUploadCarnetMedia()) {
    return null;
  }

  const dataUrl = buildCarnetSvgDataUrl({ name, nomina, role, departmentName, qrCode });
  const fileName = `${slugify(nomina || name)}-${Date.now()}.svg`;
  const storagePath = `carnets/${slugify(role)}/${fileName}`;
  const fileRef = ref(storage, storagePath);

  try {
    await uploadString(fileRef, dataUrl, 'data_url', {
      contentType: 'image/svg+xml',
      cacheControl: 'public,max-age=31536000,immutable',
    });

    return getDownloadURL(fileRef);
  } catch (error) {
    console.warn('No se pudo subir carnet a Firebase Storage; se enviara mensaje sin imagen.', error);
    return null;
  }
};
