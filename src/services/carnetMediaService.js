import { getApp, getApps, initializeApp } from 'firebase/app';
import { getDownloadURL, getStorage, ref, uploadString, deleteObject } from 'firebase/storage';
import firebaseConfig from '../config/firebaseConfig';
// Elimina un carnet subido temporalmente (Firebase Storage o Cloudinary)
export async function deleteCarnetMediaByUrl(url) {
  if (!url) return;
  
  console.log('🗑️ Intentando eliminar carnet del cloud:', url);
  
  // Firebase Storage
  if (url.includes('firebasestorage.googleapis.com')) {
    try {
      const pathMatch = url.match(/\/o\/(.+?)\?/);
      if (pathMatch && pathMatch[1]) {
        const path = decodeURIComponent(pathMatch[1]);
        console.log('📂 Path extraído:', path);
        const fileRef = ref(storage, path);
        await deleteObject(fileRef);
        console.log('✅ Archivo eliminado de Firebase Storage');
        return true;
      }
    } catch (e) {
      console.error('❌ Error eliminando de Firebase Storage:', e);
    }
    return false;
  }
  
  // Cloudinary
  if (url.includes('res.cloudinary.com')) {
    try {
      // Extraer public_id de la URL de Cloudinary
      // Formato: https://res.cloudinary.com/{cloud_name}/image/upload/v{version}/{folder}/{public_id}.jpg
      const urlParts = url.split('/upload/');
      if (urlParts.length >= 2) {
        const pathPart = urlParts[1].split('/').slice(1).join('/'); // Remove version
        const publicId = pathPart.replace(/\.[^.]+$/, ''); // Remove extension
        
        console.log('📂 Public ID extraído de Cloudinary:', publicId);
        
        // Cloudinary requiere eliminación desde backend con API key/secret
        // No se puede eliminar de forma segura desde el frontend
        console.warn('⚠️ Cloudinary requiere backend para eliminar. Archivo NO eliminado:', publicId);
        console.warn('💡 Configura auto-delete en Cloudinary o implementa un endpoint backend.');
        
        return false;
      }
    } catch (e) {
      console.error('❌ Error procesando URL de Cloudinary:', e);
    }
    return false;
  }
  
  console.warn('⚠️ URL no reconocida (ni Firebase ni Cloudinary)');
  return false;
  return false;
}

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

// Carga el logo del salón como data URL para incrustar en el SVG
const loadLogoAsDataUrl = async () => {
  try {
    const base = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : '';
    const pub = (typeof process !== 'undefined' && process.env?.PUBLIC_URL) ? process.env.PUBLIC_URL : '';
    const logoUrl = `${base}${pub}/logo-salon.png`;
    const response = await fetch(logoUrl);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
};

const buildCarnetSvgDataUrl = async ({ name, nomina, role, departmentName, qrCode }) => {
  const safeName = safeText(name || 'Sin nombre');
  const safeNomina = safeText(nomina || 'N/A');
  const roleLabel = String(role || '').toLowerCase() === 'admin' ? 'Admin' : 'Trabajador';
  const safeDept = safeText(departmentName || 'General');
  const safeQr = String(qrCode || '');

  // Marca de agua del logo (sutil, opacidad baja)
  const logoDataUrl = await loadLogoAsDataUrl();
  const logoWatermark = logoDataUrl
    ? `<image href="${logoDataUrl}" x="280" y="110" width="300" height="300" opacity="0.07" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="860" height="520" viewBox="0 0 860 520">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>

  <!-- Fondo -->
  <rect width="860" height="520" rx="28" fill="url(#bg)"/>
  <rect x="28" y="28" width="804" height="464" rx="20" fill="rgba(255,255,255,0.06)"/>

  <!-- Logo marca de agua centrado -->
  ${logoWatermark}

  <!-- Encabezado: nombre del salón + rol -->
  <text x="60" y="82" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">
    <tspan font-size="22">Salón de Asambleas GYE</tspan><tspan dx="14" font-size="13" fill="#93c5fd">${safeText(roleLabel)}</tspan>
  </text>
  <text x="60" y="112" font-size="14" font-family="Arial, sans-serif" fill="#bfdbfe">Carnet Digital</text>
  <line x1="60" y1="130" x2="510" y2="130" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>

  <!-- Nombre -->
  <text x="60" y="174" font-size="15" font-family="Arial, sans-serif" fill="#93c5fd">Nombre</text>
  <text x="60" y="208" font-size="28" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">${safeName}</text>

  <!-- Nómina -->
  <text x="60" y="258" font-size="15" font-family="Arial, sans-serif" fill="#93c5fd">Nómina</text>
  <text x="60" y="292" font-size="26" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">${safeNomina}</text>

  <!-- Área -->
  <text x="60" y="342" font-size="15" font-family="Arial, sans-serif" fill="#93c5fd">Área</text>
  <text x="60" y="376" font-size="22" font-family="Arial, sans-serif" fill="#ffffff">${safeDept}</text>

  <!-- Caja QR (derecha) -->
  <rect x="572" y="96" width="252" height="324" rx="16" fill="#ffffff" fill-opacity="0.96"/>
  ${safeQr ? `<image href="${safeQr}" x="592" y="124" width="212" height="212"/>` : ''}
  <text x="698" y="412" text-anchor="middle" font-size="13" font-family="Arial, sans-serif" fill="#1e3a8a" font-weight="600">Escanea para validar</text>
</svg>`;

  const base64Svg = encodeSvgToBase64(svg);
  return `data:image/svg+xml;base64,${base64Svg}`;
};

// Exporta una versión que genera el carnet como data URL (JPEG) sin subirlo al cloud
export const buildCarnetSvgToDataUrl = async ({ name, nomina, role, departmentName, qrCode }) => {
  const svgDataUrl = await buildCarnetSvgDataUrl({ name, nomina, role, departmentName, qrCode });
  const jpegDataUrl = await rasterizeSvgDataUrlToJpegDataUrl(svgDataUrl);
  return jpegDataUrl;
};

export const uploadCarnetImageAndGetUrl = async ({ name, nomina, role, departmentName, qrCode }) => {
  if (!shouldUploadCarnetMedia()) {
    return null;
  }

  const svgDataUrl = await buildCarnetSvgDataUrl({ name, nomina, role, departmentName, qrCode });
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

// Versión temporal que SOLO usa Firebase Storage (para poder eliminar después)
export const uploadCarnetImageTemporary = async ({ name, nomina, role, departmentName, qrCode }) => {
  const svgDataUrl = await buildCarnetSvgDataUrl({ name, nomina, role, departmentName, qrCode });
  const dataUrl = await rasterizeSvgDataUrlToJpegDataUrl(svgDataUrl);
  const fileName = `temp-${slugify(nomina || name)}-${Date.now()}`;

  const storagePath = `carnets/temp/${fileName}.jpg`;
  const fileRef = ref(storage, storagePath);

  try {
    await uploadString(fileRef, dataUrl, 'data_url', {
      contentType: 'image/jpeg',
      cacheControl: 'public,max-age=3600', // Solo 1 hora de cache para archivos temporales
    });

    const url = await getDownloadURL(fileRef);
    console.log('✅ Carnet temporal subido a Firebase Storage:', url);
    return url;
  } catch (error) {
    console.error('❌ Error subiendo carnet temporal a Firebase Storage:', error);
    throw error;
  }
};
