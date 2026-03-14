const dotenv = require('dotenv');
const fs = require('fs');
const path = require('path');

const envLocalPath = path.resolve(process.cwd(), '.env.local');
const envPath = path.resolve(process.cwd(), '.env');

if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: false });
}

if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, override: false });
}

const express = require('express');
const cors = require('cors');
const twilio = require('twilio');
const crypto = require('crypto');

let firebaseAdmin = null;
let firestoreAdminDb = null;

try {
  firebaseAdmin = require('firebase-admin');

  if (!firebaseAdmin.apps.length) {
    const rawServiceAccount = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    if (rawServiceAccount) {
      const parsedServiceAccount = JSON.parse(rawServiceAccount);
      firebaseAdmin.initializeApp({
        credential: firebaseAdmin.credential.cert(parsedServiceAccount),
      });
    } else {
      firebaseAdmin.initializeApp();
    }
  }

  firestoreAdminDb = firebaseAdmin.firestore();
} catch (error) {
  console.warn('[messaging-webhook] Firebase Admin no disponible para metricas:', error?.message || error);
}

const app = express();
const port = Number(process.env.MESSAGING_WEBHOOK_PORT || 8787);
const esp32Scans = [];
const MAX_ESP32_SCANS = 200;
const adminApprovals = [];
const MAX_ADMIN_APPROVALS = 200;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

const TWILIO_SANDBOX_NOT_JOINED_CODE = 63015;
const TWILIO_WHATSAPP_OUTSIDE_WINDOW_CODE = 63016;
const TWILIO_SMS_TRANSIENT_ERROR_CODES = new Set([30008]);

let cloudinaryCleanupRunning = false;

const getCloudinaryCleanupConfig = () => {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || process.env.REACT_APP_CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  const folder = String(process.env.CLOUDINARY_CARNET_FOLDER || process.env.REACT_APP_CLOUDINARY_FOLDER || 'sige/carnets').trim().replace(/^\/+|\/+$/g, '');
  const ttlMinutes = Number(process.env.CLOUDINARY_CARNET_TTL_MINUTES || 20);
  const intervalMinutes = Number(process.env.CLOUDINARY_CARNET_CLEANUP_INTERVAL_MINUTES || 5);
  const enabled = String(process.env.CLOUDINARY_CARNET_CLEANUP_ENABLED || 'true').toLowerCase() !== 'false';

  if (!enabled || !cloudName || !apiKey || !apiSecret || !folder) {
    return null;
  }

  return {
    cloudName,
    apiKey,
    apiSecret,
    folder,
    ttlMinutes: Number.isFinite(ttlMinutes) && ttlMinutes > 0 ? ttlMinutes : 20,
    intervalMinutes: Number.isFinite(intervalMinutes) && intervalMinutes > 0 ? intervalMinutes : 5,
  };
};

const cloudinaryAuthHeader = (cfg) => `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString('base64')}`;

const listCloudinaryImageResources = async (cfg, nextCursor = '') => {
  const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/resources/image/upload`;
  const url = `${base}?prefix=${encodeURIComponent(`${cfg.folder}/`)}&max_results=100${nextCursor ? `&next_cursor=${encodeURIComponent(nextCursor)}` : ''}`;
  const response = await fetch(url, {
    headers: {
      Authorization: cloudinaryAuthHeader(cfg),
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`cloudinary_list_failed: ${response.status} ${body}`);
  }

  return response.json();
};

const destroyCloudinaryImageResource = async (cfg, publicId) => {
  const timestamp = Math.floor(Date.now() / 1000);
  const signatureRaw = `invalidate=true&public_id=${publicId}&timestamp=${timestamp}${cfg.apiSecret}`;
  const signature = crypto.createHash('sha1').update(signatureRaw).digest('hex');

  const body = new URLSearchParams();
  body.set('public_id', publicId);
  body.set('timestamp', String(timestamp));
  body.set('api_key', cfg.apiKey);
  body.set('signature', signature);
  body.set('invalidate', 'true');

  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/destroy`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const raw = await response.text();
    throw new Error(`cloudinary_destroy_failed: ${response.status} ${raw}`);
  }

  return response.json();
};

const cleanupExpiredCloudinaryCarnets = async () => {
  const cfg = getCloudinaryCleanupConfig();
  if (!cfg) return;
  if (cloudinaryCleanupRunning) return;

  cloudinaryCleanupRunning = true;
  try {
    const cutoff = Date.now() - cfg.ttlMinutes * 60 * 1000;
    let nextCursor = '';
    let scanned = 0;
    let deleted = 0;

    do {
      const page = await listCloudinaryImageResources(cfg, nextCursor);
      const resources = Array.isArray(page?.resources) ? page.resources : [];
      scanned += resources.length;

      for (const item of resources) {
        const createdAtMs = new Date(item?.created_at || '').getTime();
        const publicId = String(item?.public_id || '').trim();
        if (!publicId || !Number.isFinite(createdAtMs)) continue;
        if (createdAtMs > cutoff) continue;

        try {
          await destroyCloudinaryImageResource(cfg, publicId);
          deleted += 1;
        } catch (destroyError) {
          console.warn('[cloudinary-cleanup] No se pudo eliminar recurso:', publicId, destroyError?.message || destroyError);
        }
      }

      nextCursor = String(page?.next_cursor || '');
    } while (nextCursor);

    if (deleted > 0) {
      console.log(`[cloudinary-cleanup] escaneados=${scanned} eliminados=${deleted} ttl=${cfg.ttlMinutes}min`);
    }
  } catch (error) {
    console.warn('[cloudinary-cleanup] Error ejecutando limpieza:', error?.message || error);
  } finally {
    cloudinaryCleanupRunning = false;
  }
};

const extractCloudinaryPublicIdFromUrl = (mediaUrl, cloudName) => {
  try {
    const raw = String(mediaUrl || '').trim();
    if (!raw) return null;

    const parsed = new URL(raw);
    if (!parsed.hostname.includes('res.cloudinary.com')) return null;
    if (cloudName && !parsed.pathname.includes(`/${cloudName}/`)) return null;

    const pathname = decodeURIComponent(parsed.pathname);
    const uploadIdx = pathname.indexOf('/upload/');
    if (uploadIdx === -1) return null;

    let tail = pathname.slice(uploadIdx + '/upload/'.length);
    // Quitar transformaciones/version si existen
    const versionMatch = tail.match(/(?:^|\/)v\d+\/(.+)$/);
    if (versionMatch && versionMatch[1]) {
      tail = versionMatch[1];
    }

    tail = tail.replace(/^\/+/, '');
    tail = tail.replace(/\.(jpg|jpeg|png|webp|gif|svg)$/i, '');
    return tail || null;
  } catch {
    return null;
  }
};

const deleteCloudinaryMediaByUrl = async (mediaUrl) => {
  const cfg = getCloudinaryCleanupConfig();
  if (!cfg) return { ok: false, reason: 'cleanup_config_missing' };

  const publicId = extractCloudinaryPublicIdFromUrl(mediaUrl, cfg.cloudName);
  if (!publicId) return { ok: false, reason: 'invalid_cloudinary_url' };

  await destroyCloudinaryImageResource(cfg, publicId);
  return { ok: true, publicId };
};

const shouldDeleteWhatsappMediaOnDelivered = () => {
  return String(process.env.TWILIO_WHATSAPP_DELETE_MEDIA_ON_DELIVERED || 'true').toLowerCase() === 'true';
};

const shouldDeleteWhatsappMediaImmediately = () => {
  return String(process.env.TWILIO_WHATSAPP_DELETE_MEDIA_IMMEDIATELY || 'true').toLowerCase() === 'true';
};

const verifyDeliveryAndDeleteMedia = async ({ client, messageSid, mediaUrl }) => {
  if (!client || !messageSid || !mediaUrl) return;
  if (!shouldDeleteWhatsappMediaOnDelivered()) return;

  const intervalMs = Number(process.env.TWILIO_WHATSAPP_DELIVERY_CHECK_INTERVAL_MS || 8000);
  const maxAttempts = Number(process.env.TWILIO_WHATSAPP_DELIVERY_CHECK_MAX_ATTEMPTS || 25);
  const safeInterval = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 8000;
  const safeAttempts = Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : 25;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  for (let attempt = 1; attempt <= safeAttempts; attempt += 1) {
    try {
      const msg = await client.messages(messageSid).fetch();
      const status = String(msg?.status || '').toLowerCase();

      if (status === 'delivered' || status === 'read') {
        try {
          const deletion = await deleteCloudinaryMediaByUrl(mediaUrl);
          if (deletion.ok) {
            console.log(`[cloudinary-delivered-cleanup] media eliminada tras entrega sid=${messageSid} publicId=${deletion.publicId}`);
          }
        } catch (deleteError) {
          console.warn('[cloudinary-delivered-cleanup] No se pudo eliminar media tras entrega:', deleteError?.message || deleteError);
        }
        return;
      }

      if (status === 'failed' || status === 'undelivered' || status === 'canceled') {
        return;
      }
    } catch (error) {
      // continuar reintentos
    }

    await wait(safeInterval);
  }
};

const cleanupWhatsappMediaAfterSend = async ({ client, messageSid, mediaUrl }) => {
  const safeMediaUrl = String(mediaUrl || '').trim();
  if (!safeMediaUrl) return { deleted: false, reason: 'missing_media_url' };

  if (shouldDeleteWhatsappMediaImmediately()) {
    try {
      const deletion = await deleteCloudinaryMediaByUrl(safeMediaUrl);
      if (deletion.ok) {
        console.log(`[cloudinary-immediate-cleanup] media eliminada tras envio sid=${messageSid || 'N/A'} publicId=${deletion.publicId}`);
      }
      return { deleted: Boolean(deletion.ok), publicId: deletion.publicId || null };
    } catch (error) {
      console.warn('[cloudinary-immediate-cleanup] No se pudo eliminar media tras envio:', error?.message || error);
      return { deleted: false, reason: 'delete_failed' };
    }
  }

  if (shouldDeleteWhatsappMediaOnDelivered() && client && messageSid) {
    verifyDeliveryAndDeleteMedia({ client, messageSid, mediaUrl: safeMediaUrl }).catch(() => undefined);
    return { deleted: false, reason: 'scheduled_on_delivery' };
  }

  return { deleted: false, reason: 'cleanup_disabled' };
};

const hasTwilioCredentials = () => {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      (process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_MESSAGING_SERVICE_SID)
  );
};

const getTwilioClient = () => {
  if (!hasTwilioCredentials()) {
    return null;
  }

  return twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
};

const createApprovalId = () => {
  const nowPart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 8);
  return `APR-${nowPart}-${randPart}`.toUpperCase();
};

const createApprovalToken = () => {
  return Math.random().toString(36).slice(2, 12);
};

const getApprovalBaseUrl = (req) => {
  const explicit = String(process.env.ADMIN_APPROVAL_BASE_URL || '').trim();
  if (explicit) {
    return explicit.replace(/\/$/, '');
  }

  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.get('host') || `localhost:${port}`;
  return `${protocol}://${host}`.replace(/\/$/, '');
};

const findApprovalById = (approvalId) => {
  return adminApprovals.find((item) => item.id === approvalId);
};

const normalizePhoneKey = (value) => String(value || '').replace(/^whatsapp:/, '').replace(/\D/g, '');

const findPendingApprovalByNotificationSid = (sid) => {
  const target = String(sid || '').trim();
  if (!target) return null;

  for (const approval of adminApprovals) {
    if (approval.status !== 'pending') continue;
    const notifications = Array.isArray(approval.notifications) ? approval.notifications : [];
    const match = notifications.find((item) => String(item?.sid || '').trim() === target);
    if (match) {
      return { approval, notification: match };
    }
  }

  return null;
};

const findLatestPendingApprovalForPhone = (phone) => {
  const key = normalizePhoneKey(phone);
  if (!key) return null;

  for (const approval of adminApprovals) {
    if (approval.status !== 'pending') continue;

    const recipient = (approval.recipients || []).find((item) => normalizePhoneKey(item?.phone) === key);
    if (recipient) {
      return { approval, recipient };
    }
  }

  return null;
};

const parseApprovalDecisionFromInbound = ({ buttonText, body, buttonPayload }) => {
  const raw = String(buttonText || buttonPayload || body || '').trim().toLowerCase();
  const normalized = normalizeAsciiText(raw);

  if (['si', 's', 'aceptar', 'aprobar', 'approve', 'yes'].includes(normalized)) {
    return 'approve';
  }

  if (['no', 'n', 'rechazar', 'reject'].includes(normalized)) {
    return 'reject';
  }

  return null;
};

const toDateSafe = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getRangeStartDate = (range) => {
  const now = new Date();
  const from = new Date(now);
  if (range === 'year') {
    from.setFullYear(now.getFullYear() - 1);
    return from;
  }
  if (range === 'month') {
    from.setMonth(now.getMonth() - 1);
    return from;
  }

  from.setDate(now.getDate() - 7);
  return from;
};

const getFirestoreRestConfig = () => {
  const projectId = String(process.env.REACT_APP_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim();
  const apiKey = String(process.env.REACT_APP_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY || '').trim();

  if (!projectId || !apiKey) {
    return null;
  }

  return { projectId, apiKey };
};

const parseFirestoreValue = (value) => {
  if (!value || typeof value !== 'object') return null;

  if (Object.prototype.hasOwnProperty.call(value, 'nullValue')) return null;
  if (Object.prototype.hasOwnProperty.call(value, 'stringValue')) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, 'integerValue')) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, 'doubleValue')) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, 'booleanValue')) return Boolean(value.booleanValue);
  if (Object.prototype.hasOwnProperty.call(value, 'timestampValue')) return value.timestampValue;

  if (Object.prototype.hasOwnProperty.call(value, 'arrayValue')) {
    const arr = value.arrayValue?.values || [];
    return arr.map((item) => parseFirestoreValue(item));
  }

  if (Object.prototype.hasOwnProperty.call(value, 'mapValue')) {
    const fields = value.mapValue?.fields || {};
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreValue(v);
    }
    return out;
  }

  return null;
};

const parseFirestoreDocument = (docRow) => {
  const fields = docRow?.fields || {};
  const data = {};
  for (const [k, v] of Object.entries(fields)) {
    data[k] = parseFirestoreValue(v);
  }

  return {
    id: String(docRow?.name || '').split('/').pop() || null,
    ...data,
  };
};

const fetchFirestoreCollectionRest = async ({ projectId, apiKey, collectionId }) => {
  let pageToken = '';
  const items = [];

  do {
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collectionId)}`;
    const withPage = pageToken ? `${baseUrl}?pageSize=500&pageToken=${encodeURIComponent(pageToken)}&key=${encodeURIComponent(apiKey)}` : `${baseUrl}?pageSize=500&key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(withPage);
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`firestore_rest_${collectionId}_failed: ${response.status} ${body}`);
    }

    const payload = await response.json();
    const docs = Array.isArray(payload?.documents) ? payload.documents : [];
    for (const docRow of docs) {
      items.push(parseFirestoreDocument(docRow));
    }

    pageToken = String(payload?.nextPageToken || '');
  } while (pageToken);

  return items;
};

const buildDashboardSummaryFromData = ({ loans, logs, range, sinceDate, source }) => {
  const requestedCount = loans.filter((loan) => {
    const createdAt = toDateSafe(loan.createdAt || loan.fechaPrestamo || loan.timestamp);
    return createdAt && createdAt >= sinceDate;
  }).length;

  const activeLoans = loans.filter((loan) => {
    const status = String(loan.status || '').toLowerCase();
    const hasReturn = Boolean(loan.returnedAt || loan.fechaDevolucion || loan.closedAt);
    if (status === 'returned' || status === 'closed' || status === 'cancelled') {
      return false;
    }
    return !hasReturn;
  });

  const damagedCount = logs.filter((log) => {
    const ts = toDateSafe(log.timestamp || log.createdAt || log.fecha);
    if (!ts || ts < sinceDate) return false;

    const action = String(log.action || log.accion || '').toUpperCase();
    const detailsRaw = log.details || log.detalles || {};
    const detailsText = JSON.stringify(detailsRaw).toUpperCase();

    if (action.includes('DAMAGED') || action.includes('DAMAGE') || action.includes('DAN')) {
      return true;
    }

    return detailsText.includes('DAN') || detailsText.includes('DAMAGED');
  }).length;

  const pendingByUser = new Map();
  for (const loan of activeLoans) {
    const userKey = String(loan.userId || loan.nomina || loan.userNomina || loan.user || 'N/A');
    if (!pendingByUser.has(userKey)) {
      pendingByUser.set(userKey, {
        user: String(loan.userName || loan.user || 'Sin nombre'),
        nomina: String(loan.nomina || loan.userNomina || loan.userId || 'N/A'),
        toolsCount: 0,
        tools: [],
      });
    }

    const current = pendingByUser.get(userKey);
    current.toolsCount += 1;
    current.tools.push(String(loan.toolName || loan.herramienta || loan.toolId || 'Herramienta'));
  }

  const pendingUsers = Array.from(pendingByUser.values())
    .sort((a, b) => b.toolsCount - a.toolsCount)
    .slice(0, 30);

  const occupiedTools = activeLoans
    .map((loan) => ({
      tool: String(loan.toolName || loan.herramienta || loan.toolId || 'Herramienta'),
      toolId: String(loan.toolId || loan.herramientaId || loan.codigo || 'N/A'),
      user: String(loan.userName || loan.user || 'Sin nombre'),
      nomina: String(loan.nomina || loan.userNomina || loan.userId || 'N/A'),
      since: toDateSafe(loan.createdAt || loan.fechaPrestamo || loan.timestamp)?.toISOString() || null,
    }))
    .sort((a, b) => String(a.tool).localeCompare(String(b.tool)))
    .slice(0, 100);

  return {
    ok: true,
    available: true,
    source,
    range,
    since: sinceDate.toISOString(),
    requestedCount,
    damagedCount,
    activeLoansCount: activeLoans.length,
    occupiedNowCount: activeLoans.length,
    pendingUsers,
    occupiedTools,
  };
};

const buildLocalDashboardSummary = ({ range, sinceDate, reason }) => {
  const inRangeApprovals = adminApprovals.filter((item) => {
    const createdAt = toDateSafe(item.createdAt);
    return createdAt && createdAt >= sinceDate;
  });

  const pendingApprovals = inRangeApprovals.filter((item) => String(item.status || '').toLowerCase() === 'pending');

  const damagedCount = inRangeApprovals.filter((item) => {
    const text = String(item.actionDescription || '').toLowerCase();
    return text.includes('danad') || text.includes('dañad') || text.includes('damag');
  }).length;

  const pendingByOperator = new Map();
  for (const approval of pendingApprovals) {
    const key = String(approval.operatorName || 'Operador');
    if (!pendingByOperator.has(key)) {
      pendingByOperator.set(key, {
        user: key,
        nomina: 'N/A',
        toolsCount: 0,
        tools: [],
      });
    }

    const current = pendingByOperator.get(key);
    current.toolsCount += 1;
    current.tools.push(String(approval.actionDescription || 'Solicitud sin descripcion'));
  }

  const pendingUsers = Array.from(pendingByOperator.values())
    .sort((a, b) => b.toolsCount - a.toolsCount)
    .slice(0, 30);

  return {
    ok: true,
    available: true,
    source: 'local_fallback',
    reason,
    range,
    since: sinceDate.toISOString(),
    requestedCount: inRangeApprovals.length,
    damagedCount,
    activeLoansCount: pendingApprovals.length,
    occupiedNowCount: pendingApprovals.length,
    pendingUsers,
    occupiedTools: [],
  };
};

const markApprovalDecision = ({ approval, decision, decidedBy, reason }) => {
  if (!approval) return false;
  if (approval.status !== 'pending') return false;

  approval.status = decision === 'approve' ? 'approved' : 'rejected';
  approval.decidedAt = new Date().toISOString();
  approval.decidedBy = {
    adminId: String(decidedBy?.adminId || '').trim() || null,
    adminName: String(decidedBy?.adminName || '').trim() || null,
    phone: String(decidedBy?.phone || '').trim() || null,
    via: String(decidedBy?.via || 'api').trim(),
  };
  approval.decisionReason = String(reason || '').trim() || null;
  return true;
};

const sendApprovalNotification = async ({ req, approval, recipient }) => {
  const client = getTwilioClient();
  if (!client) {
    return {
      sent: false,
      reason: 'missing_twilio_credentials',
    };
  }

  const baseUrl = getApprovalBaseUrl(req);
  const approveUrl = `${baseUrl}/api/admin-approvals/${approval.id}/decision?token=${recipient.token}&decision=approve`;
  const rejectUrl = `${baseUrl}/api/admin-approvals/${approval.id}/decision?token=${recipient.token}&decision=reject`;
  const body = [
    'SIGE: Se requiere autorizacion de admin.',
    `Solicitud: ${approval.id}`,
    `Accion: ${approval.actionDescription}`,
    `Solicita: ${approval.operatorName}`,
    '',
    `Aprobar: ${approveUrl}`,
    `Rechazar: ${rejectUrl}`,
  ].join('\n');

  const channel = String(process.env.ADMIN_APPROVAL_CHANNEL || 'whatsapp').toLowerCase() === 'sms' ? 'sms' : 'whatsapp';
  const toPhone = channel === 'whatsapp' ? `whatsapp:${normalizePhoneForWhatsApp(recipient.phone)}` : normalizePhoneForSms(recipient.phone);
  const approvalTemplateSid = String(
    process.env.TWILIO_WHATSAPP_APPROVAL_CONTENT_SID || 'HXbc9f0c398d03998300fbee2390c649fb'
  ).trim();

  const params = {
    to: toPhone,
    body,
  };

  if (channel === 'whatsapp') {
    const from = String(process.env.TWILIO_WHATSAPP_FROM || '').trim();
    if (!from) {
      return {
        sent: false,
        reason: 'missing_twilio_whatsapp_from',
      };
    }

    if (approvalTemplateSid) {
      const msg = await client.messages.create({
        from,
        to: toPhone,
        contentSid: approvalTemplateSid,
        contentVariables: buildApprovalTemplateVariables({
          approval,
          approveUrl,
          rejectUrl,
          recipient,
        }),
      });

      return {
        sent: true,
        sid: msg.sid,
        channel,
        to: toPhone,
        template: true,
      };
    }

    params.from = from;
  } else {
    const from = String(process.env.TWILIO_FROM_NUMBER || '').trim();
    if (!from) {
      return {
        sent: false,
        reason: 'missing_twilio_from_number',
      };
    }
    params.from = from;
  }

  const msg = await client.messages.create(params);
  return {
    sent: true,
    sid: msg.sid,
    channel,
    to: toPhone,
  };
};

const onlyDigits = (value) => String(value || '').replace(/\D/g, '');

const buildSandboxJoinLink = () => {
  const whatsappFrom = String(process.env.TWILIO_WHATSAPP_FROM || '').replace(/^whatsapp:/, '');
  const whatsappDigits = onlyDigits(whatsappFrom);
  if (!whatsappDigits) return null;

  const joinCode = String(process.env.TWILIO_WHATSAPP_JOIN_CODE || '').trim();
  if (!joinCode) {
    return {
      url: `https://wa.me/${whatsappDigits}`,
      joinCode: null,
    };
  }

  return {
    url: `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(joinCode)}`,
    joinCode,
  };
};

const buildSandboxFallbackSmsBody = ({ metadata, originalMessage }) => {
  const joinData = buildSandboxJoinLink();
  const carnetId = String(metadata?.qrId || metadata?.nomina || 'N/A');

  const lines = [
    'SIGE: No se pudo enviar por WhatsApp porque tu numero aun no esta vinculado al sandbox.',
  ];

  if (joinData?.url && joinData?.joinCode) {
    lines.push(`1) Toca y envia el mensaje de activacion: ${joinData.url}`);
  } else if (joinData?.url) {
    lines.push(`1) Toca este enlace y escribe el mensaje de activacion del sandbox: ${joinData.url}`);
  } else {
    lines.push('1) Escribe por WhatsApp al numero del sandbox y envia el mensaje de activacion.');
  }

  lines.push(`2) Luego envia: "carnet de usuario ${carnetId}".`);
  lines.push('3) Cuando quedes activo en WhatsApp, te llegara la bienvenida y el carnet.');

  if (originalMessage) {
    lines.push('---');
    lines.push(originalMessage);
  }

  return {
    body: lines.join('\n'),
    joinLink: joinData?.url || null,
  };
};

const buildWelcomeTemplateVariables = (metadata = {}) => {
  const name = String(metadata.name || 'usuario');
  const carnetNomina = String(metadata.nomina || 'N/A');
  const carnetId = String(metadata.qrId || metadata.nomina || 'N/A');
  const mediaUrl = String(metadata.mediaUrl || '').trim();

  // Compatibilidad: algunas plantillas usan variables por indice (1,2,3)
  // y otras por nombre (first_name, nomina, carnet_id).
  return JSON.stringify({
    1: name,
    2: carnetNomina,
    3: carnetId,
    4: mediaUrl,
    first_name: name,
    nomina: carnetNomina,
    carnet_id: carnetId,
    media_url: mediaUrl,
  });
};

const buildGenericWhatsappTemplateVariables = ({ subject, message, metadata = {}, to = '' }) => {
  const title = String(subject || metadata?.subject || 'SIGE').trim();
  const body = String(message || metadata?.message || '').trim();
  const name = String(metadata?.name || metadata?.adminName || metadata?.operatorName || 'usuario').trim();
  const nomina = String(metadata?.nomina || metadata?.userNomina || 'N/A').trim();
  const event = String(metadata?.event || 'general').trim();

  return JSON.stringify({
    1: title,
    2: body,
    3: name,
    4: nomina,
    5: event,
    title,
    body,
    name,
    nomina,
    event,
    to: String(to || ''),
  });
};

const buildApprovalTemplateVariables = ({ approval, approveUrl, rejectUrl, recipient }) => {
  const action = String(approval?.actionDescription || 'Accion administrativa').trim();
  const operator = String(approval?.operatorName || 'Operador').trim();

  return JSON.stringify({
    1: action,
    2: operator,
    action,
    operator,
  });
};

const normalizePhoneForWhatsApp = (rawValue) => {
  const value = String(rawValue || '').replace(/^whatsapp:/, '');
  const digits = value.replace(/\D/g, '');

  if (!digits) return value;
  if (digits.length === 10 && digits.startsWith('09')) return `+593${digits.slice(1)}`;
  if (digits.startsWith('5930') && digits.length === 13) return `+593${digits.slice(4)}`;
  if (digits.length === 10) return `+57${digits}`;
  if (digits.startsWith('57') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('593') && digits.length === 12) return `+${digits}`;
  return value.startsWith('+') ? value : `+${digits}`;
};

const normalizePhoneForSms = (rawValue) => {
  const value = String(rawValue || '').replace(/^whatsapp:/, '');
  const digits = value.replace(/\D/g, '');

  if (!digits) return value;
  if (digits.length === 10 && digits.startsWith('09')) return `+593${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('9')) return `+593${digits}`;
  if (digits.startsWith('5930') && digits.length === 13) return `+593${digits.slice(4)}`;
  if (digits.startsWith('593') && digits.length === 12) return `+${digits}`;
  return value.startsWith('+') ? value : `+${digits}`;
};

const isEcuadorPhone = (rawValue) => {
  const digits = String(rawValue || '').replace(/^whatsapp:/, '').replace(/\D/g, '');
  return digits.startsWith('593') && digits.length === 12;
};

const normalizeAsciiText = (value) => {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const simplifySmsBody = (value) => normalizeAsciiText(String(value || '').replace(/\n+/g, '. '));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getSmsRetryBackoffMs = () => {
  const raw = String(process.env.TWILIO_SMS_RETRY_BACKOFF_MS || '2000,8000');
  return raw
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item) && item > 0);
};

const getMaxSmsAttempts = () => {
  const fromEnv = Number(process.env.TWILIO_SMS_MAX_ATTEMPTS || 3);
  if (!Number.isFinite(fromEnv)) return 2;
  return Math.min(Math.max(Math.trunc(fromEnv), 1), 3);
};

const shouldProbeSmsStatus = () => String(process.env.TWILIO_SMS_STATUS_PROBE || 'true').toLowerCase() !== 'false';

const getSmsStatusProbeTimeoutMs = () => {
  const raw = Number(process.env.TWILIO_SMS_STATUS_PROBE_TIMEOUT_MS || 70000);
  if (!Number.isFinite(raw) || raw < 1000) return 70000;
  return Math.trunc(raw);
};

const getSmsStatusProbeIntervalMs = () => {
  const raw = Number(process.env.TWILIO_SMS_STATUS_PROBE_INTERVAL_MS || 5000);
  if (!Number.isFinite(raw) || raw < 500) return 5000;
  return Math.trunc(raw);
};

const getSmsFromPool = () => {
  const poolRaw = String(process.env.TWILIO_SMS_FROM_POOL || '').trim();
  const parsed = poolRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (parsed.length > 0) return parsed;
  if (process.env.TWILIO_FROM_NUMBER) return [process.env.TWILIO_FROM_NUMBER];
  return [];
};

const buildSmsSendParams = ({ attempt, to, body, mediaUrl }) => {
  const messagingServiceSid = String(process.env.TWILIO_MESSAGING_SERVICE_SID || '').trim();
  if (messagingServiceSid) {
    return {
      messagingServiceSid,
      to,
      body,
      mediaUrl,
    };
  }

  const fromPool = getSmsFromPool();
  const params = {
    to,
    body,
    mediaUrl,
  };

  if (fromPool.length > 0) {
    params.from = fromPool[(attempt - 1) % fromPool.length];
  }

  return params;
};

const isFinalTwilioStatus = (status) => ['delivered', 'undelivered', 'failed'].includes(String(status || '').toLowerCase());

const probeSmsDeliveryStatus = async ({ client, sid }) => {
  if (!shouldProbeSmsStatus()) {
    return { probed: false, status: null, errorCode: null, errorMessage: null };
  }

  const timeoutMs = getSmsStatusProbeTimeoutMs();
  const intervalMs = getSmsStatusProbeIntervalMs();
  const start = Date.now();
  let lastStatus = null;
  let lastErrorCode = null;
  let lastErrorMessage = null;

  while (Date.now() - start < timeoutMs) {
    const current = await client.messages(sid).fetch();
    lastStatus = String(current?.status || '').toLowerCase();
    lastErrorCode = Number(current?.errorCode || 0) || null;
    lastErrorMessage = current?.errorMessage ? String(current.errorMessage) : null;

    if (isFinalTwilioStatus(lastStatus)) {
      return {
        probed: true,
        status: lastStatus,
        errorCode: lastErrorCode,
        errorMessage: lastErrorMessage,
      };
    }

    await sleep(intervalMs);
  }

  return {
    probed: true,
    status: lastStatus,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
  };
};

const sendSmsWithRetry = async ({ client, to, body, mediaUrl }) => {
  const maxAttempts = getMaxSmsAttempts();
  const backoffMs = getSmsRetryBackoffMs();
  const attempts = [];
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const useFallbackContent = attempt > 1;
    const attemptBody = useFallbackContent ? simplifySmsBody(body) : body;
    const attemptMedia = useFallbackContent ? undefined : mediaUrl;

    try {
      const msg = await client.messages.create(
        buildSmsSendParams({
          attempt,
          to,
          body: attemptBody,
          mediaUrl: attemptMedia,
        })
      );

      const probe = await probeSmsDeliveryStatus({ client, sid: msg.sid });
      const deliveryStatus = String(probe?.status || '').toLowerCase();
      const deliveryErrorCode = Number(probe?.errorCode || 0) || null;
      const isRetryableDeliveryFailure =
        (deliveryStatus === 'undelivered' || deliveryStatus === 'failed') &&
        TWILIO_SMS_TRANSIENT_ERROR_CODES.has(Number(deliveryErrorCode || 0));

      if (isRetryableDeliveryFailure && attempt < maxAttempts) {
        attempts.push({
          attempt,
          ok: false,
          sid: msg.sid,
          variant: useFallbackContent ? 'simplified_no_media' : 'original',
          providerErrorCode: deliveryErrorCode,
          error: probe?.errorMessage || 'Post-send delivery failure, retrying.',
          deliveryStatus,
        });

        const delay = backoffMs[Math.min(attempt - 1, backoffMs.length - 1)] || 0;
        if (delay > 0) {
          await sleep(delay);
        }
        continue;
      }

      if (deliveryStatus === 'undelivered' || deliveryStatus === 'failed') {
        attempts.push({
          attempt,
          ok: false,
          sid: msg.sid,
          variant: useFallbackContent ? 'simplified_no_media' : 'original',
          providerErrorCode: deliveryErrorCode,
          error: probe?.errorMessage || 'Delivery failed after send acceptance.',
          deliveryStatus,
        });

        const finalDeliveryError = new Error(probe?.errorMessage || 'Delivery failed');
        finalDeliveryError.code = deliveryErrorCode;
        finalDeliveryError.attempts = attempts;
        throw finalDeliveryError;
      }

      attempts.push({
        attempt,
        ok: true,
        sid: msg.sid,
        variant: useFallbackContent ? 'simplified_no_media' : 'original',
        deliveryStatus: deliveryStatus || 'accepted',
      });

      return { message: msg, attempts };
    } catch (error) {
      const errorCode = Number(error?.code || 0);
      lastError = error;
      attempts.push({
        attempt,
        ok: false,
        sid: null,
        variant: useFallbackContent ? 'simplified_no_media' : 'original',
        providerErrorCode: errorCode || null,
        error: String(error?.message || error),
      });

      const isRetryable = TWILIO_SMS_TRANSIENT_ERROR_CODES.has(errorCode);
      if (!isRetryable || attempt >= maxAttempts) {
        break;
      }

      const delay = backoffMs[Math.min(attempt - 1, backoffMs.length - 1)] || 0;
      if (delay > 0) {
        await sleep(delay);
      }
    }
  }

  const retryError = new Error(String(lastError?.message || 'SMS send failed after retries'));
  retryError.code = lastError?.code;
  retryError.attempts = attempts;
  throw retryError;
};

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'messaging-webhook',
    twilioConfigured: hasTwilioCredentials(),
    firestoreConfigured: Boolean(firestoreAdminDb),
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/media/delete', async (req, res) => {
  const mediaUrl = String(req.body?.mediaUrl || '').trim();
  if (!mediaUrl) {
    return res.status(400).json({ ok: false, reason: 'missing_media_url' });
  }

  try {
    const result = await deleteCloudinaryMediaByUrl(mediaUrl);
    return res.status(200).json({
      ok: Boolean(result?.ok),
      reason: result?.reason || null,
      publicId: result?.publicId || null,
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      reason: 'delete_failed',
      error: String(error?.message || error),
    });
  }
});

app.get('/api/admin-dashboard/summary', async (req, res) => {
  const rangeRaw = String(req.query?.range || 'week').toLowerCase();
  const range = rangeRaw === 'month' || rangeRaw === 'year' ? rangeRaw : 'week';
  const sinceDate = getRangeStartDate(range);

  try {
    if (firestoreAdminDb) {
      const [loansSnap, logsSnap] = await Promise.all([
        firestoreAdminDb.collection('prestamos').get(),
        firestoreAdminDb.collection('logs').get(),
      ]);

      const loans = loansSnap.docs.map((docRow) => ({ id: docRow.id, ...docRow.data() }));
      const logs = logsSnap.docs.map((docRow) => ({ id: docRow.id, ...docRow.data() }));

      return res.status(200).json(
        buildDashboardSummaryFromData({
          loans,
          logs,
          range,
          sinceDate,
          source: 'firestore_admin',
        })
      );
    }

    const restConfig = getFirestoreRestConfig();
    if (restConfig) {
      const [loans, logs] = await Promise.all([
        fetchFirestoreCollectionRest({ ...restConfig, collectionId: 'prestamos' }),
        fetchFirestoreCollectionRest({ ...restConfig, collectionId: 'logs' }),
      ]);

      return res.status(200).json(
        buildDashboardSummaryFromData({
          loans,
          logs,
          range,
          sinceDate,
          source: 'firestore_rest',
        })
      );
    }

    return res.status(200).json(
      buildLocalDashboardSummary({
        range,
        sinceDate,
        reason: 'firestore_admin_unavailable',
      })
    );
  } catch (error) {
    console.error('[admin-dashboard] Error obteniendo resumen:', error);

    try {
      const restConfig = getFirestoreRestConfig();
      if (restConfig) {
        const [loans, logs] = await Promise.all([
          fetchFirestoreCollectionRest({ ...restConfig, collectionId: 'prestamos' }),
          fetchFirestoreCollectionRest({ ...restConfig, collectionId: 'logs' }),
        ]);

        const restSummary = buildDashboardSummaryFromData({
          loans,
          logs,
          range,
          sinceDate,
          source: 'firestore_rest',
        });
        restSummary.reason = 'admin_failed_rest_ok';
        return res.status(200).json(restSummary);
      }
    } catch (restError) {
      console.error('[admin-dashboard] Error fallback REST:', restError);
    }

    const fallback = buildLocalDashboardSummary({ range, sinceDate, reason: 'summary_failed' });
    fallback.error = String(error?.message || error);
    return res.status(200).json(fallback);
  }
});

app.get('/api/esp32/scans', (_req, res) => {
  res.json({
    ok: true,
    count: esp32Scans.length,
    items: esp32Scans,
  });
});

app.post('/api/esp32/scan', (req, res) => {
  const { code, device, ip, uptimeMs } = req.body || {};
  const normalizedCode = String(code || '').trim();

  if (!normalizedCode) {
    return res.status(400).json({
      ok: false,
      reason: 'missing_code',
    });
  }

  const record = {
    code: normalizedCode,
    device: String(device || 'unknown').trim() || 'unknown',
    ip: String(ip || '').trim() || null,
    uptimeMs: Number(uptimeMs || 0) || 0,
    timestamp: new Date().toISOString(),
  };

  esp32Scans.unshift(record);
  if (esp32Scans.length > MAX_ESP32_SCANS) {
    esp32Scans.length = MAX_ESP32_SCANS;
  }

  console.log(`[esp32-scan] code=${record.code} device=${record.device} ip=${record.ip || 'n/a'}`);

  return res.status(200).json({
    ok: true,
    accepted: true,
    message: 'scan_received',
  });
});

app.post('/api/admin-approvals/request', async (req, res) => {
  const { actionDescription, operatorName, recipients } = req.body || {};
  const finalActionDescription = String(actionDescription || '').trim() || 'Accion administrativa sin descripcion';
  const finalOperatorName = String(operatorName || 'Operador').trim() || 'Operador';
  let normalizedRecipients = Array.isArray(recipients)
    ? recipients
        .map((item) => ({
          adminId: String(item?.adminId || '').trim() || null,
          adminName: String(item?.adminName || '').trim() || 'Administrador',
          phone: String(item?.phone || '').trim(),
          token: String(item?.phone || '').trim() ? createApprovalToken() : null,
        }))
        .filter((item) => Boolean(item.adminId || item.adminName))
    : [];

  if (normalizedRecipients.length === 0) {
    normalizedRecipients = [
      {
        adminId: 'LOCAL-PANEL',
        adminName: 'Administrador local',
        phone: '',
        token: null,
      },
    ];
  }

  const approval = {
    id: createApprovalId(),
    status: 'pending',
    actionDescription: finalActionDescription,
    operatorName: finalOperatorName,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedBy: null,
    decisionReason: null,
    recipients: normalizedRecipients,
    notifications: [],
  };

  for (const recipient of normalizedRecipients) {
    if (!recipient.phone) {
      approval.notifications.push({
        adminId: recipient.adminId,
        adminName: recipient.adminName,
        phone: recipient.phone,
        sent: false,
        reason: 'missing_phone',
      });
      continue;
    }

    try {
      const delivery = await sendApprovalNotification({
        req,
        approval,
        recipient,
      });
      approval.notifications.push({
        adminId: recipient.adminId,
        adminName: recipient.adminName,
        phone: recipient.phone,
        ...delivery,
      });
    } catch (error) {
      approval.notifications.push({
        adminId: recipient.adminId,
        adminName: recipient.adminName,
        phone: recipient.phone,
        sent: false,
        reason: 'provider_error',
        error: String(error?.message || error),
      });
    }
  }

  adminApprovals.unshift(approval);
  if (adminApprovals.length > MAX_ADMIN_APPROVALS) {
    adminApprovals.length = MAX_ADMIN_APPROVALS;
  }

  return res.status(200).json({
    ok: true,
    requestId: approval.id,
    status: approval.status,
    notified: approval.notifications.filter((item) => item.sent).length,
    totalRecipients: approval.recipients.length,
  });
});

app.get('/api/admin-approvals', (req, res) => {
  const statusFilter = String(req.query?.status || 'all').toLowerCase();
  const limitRaw = Number(req.query?.limit || 50);
  const safeLimit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 200) : 50;

  const items = adminApprovals
    .filter((item) => (statusFilter === 'all' ? true : item.status === statusFilter))
    .slice(0, safeLimit)
    .map((item) => ({
      id: item.id,
      status: item.status,
      actionDescription: item.actionDescription,
      operatorName: item.operatorName,
      createdAt: item.createdAt,
      decidedAt: item.decidedAt,
      decidedBy: item.decidedBy,
      decisionReason: item.decisionReason,
      notified: item.notifications.filter((n) => n.sent).length,
      recipientsCount: item.recipients.length,
    }));

  return res.status(200).json({
    ok: true,
    count: items.length,
    items,
  });
});

app.get('/api/admin-approvals/:id', (req, res) => {
  const approval = findApprovalById(String(req.params.id || '').trim());
  if (!approval) {
    return res.status(404).json({
      ok: false,
      reason: 'approval_not_found',
    });
  }

  return res.status(200).json({
    ok: true,
    id: approval.id,
    status: approval.status,
    actionDescription: approval.actionDescription,
    operatorName: approval.operatorName,
    createdAt: approval.createdAt,
    decidedAt: approval.decidedAt,
    decidedBy: approval.decidedBy,
    decisionReason: approval.decisionReason,
  });
});

app.post('/api/admin-approvals/:id/decision', (req, res) => {
  const approval = findApprovalById(String(req.params.id || '').trim());
  if (!approval) {
    return res.status(404).json({
      ok: false,
      reason: 'approval_not_found',
    });
  }

  const decisionRaw = String(req.body?.decision || '').toLowerCase();
  const decision = decisionRaw === 'approve' ? 'approve' : decisionRaw === 'reject' ? 'reject' : null;
  if (!decision) {
    return res.status(400).json({
      ok: false,
      reason: 'invalid_decision',
    });
  }

  const changed = markApprovalDecision({
    approval,
    decision,
    decidedBy: {
      adminId: req.body?.adminId,
      adminName: req.body?.adminName,
      phone: req.body?.phone,
      via: 'api',
    },
    reason: req.body?.reason,
  });

  if (!changed) {
    return res.status(409).json({
      ok: false,
      reason: 'already_decided',
      status: approval.status,
    });
  }

  return res.status(200).json({
    ok: true,
    id: approval.id,
    status: approval.status,
  });
});

app.get('/api/admin-approvals/:id/decision', (req, res) => {
  const approval = findApprovalById(String(req.params.id || '').trim());
  if (!approval) {
    return res.status(404).send('Solicitud no encontrada.');
  }

  const token = String(req.query?.token || '').trim();
  const decisionRaw = String(req.query?.decision || '').toLowerCase();
  const decision = decisionRaw === 'approve' ? 'approve' : decisionRaw === 'reject' ? 'reject' : null;

  if (!token || !decision) {
    return res.status(400).send('Solicitud invalida.');
  }

  const recipient = approval.recipients.find((item) => item.token === token);
  if (!recipient) {
    return res.status(403).send('Token de autorizacion invalido.');
  }

  const changed = markApprovalDecision({
    approval,
    decision,
    decidedBy: {
      adminId: recipient.adminId,
      adminName: recipient.adminName,
      phone: recipient.phone,
      via: 'token_link',
    },
    reason: null,
  });

  if (!changed) {
    return res.status(409).send(`La solicitud ${approval.id} ya fue ${approval.status}.`);
  }

  return res.status(200).send(`Solicitud ${approval.id} ${approval.status === 'approved' ? 'APROBADA' : 'RECHAZADA'} correctamente.`);
});

/* GET: Prueba de conectividad (abre en navegador: https://webhook.sag.quest/webhooks/twilio/whatsapp-inbound) */
app.get('/webhooks/twilio/whatsapp-inbound', (req, res) => {
  res.status(200).send('WhatsApp webhook OK - El tunnel y el servidor funcionan.');
});

app.post('/webhooks/twilio/whatsapp-inbound', (req, res) => {
  /* Extraer ButtonText/Payload de ChannelMetadata si Twilio los envia ahi (ej. RCS) */
  let channelData = null;
  try {
    const raw = req.body?.ChannelMetadata;
    if (typeof raw === 'string') channelData = JSON.parse(raw);
    else if (raw && typeof raw === 'object') channelData = raw;
  } catch (_) {}

  const from = String(req.body?.From || '').trim();
  const waId = String(req.body?.WaId || '').trim();
  const fromPhone = from || (waId ? `whatsapp:${waId}` : '');
  const body = String(req.body?.Body || '').trim();
  let buttonText = String(req.body?.ButtonText || '').trim();
  let buttonPayload = String(req.body?.ButtonPayload || '').trim();
  const originalSid = String(req.body?.OriginalRepliedMessageSid || '').trim();

  if (!buttonText && !buttonPayload && channelData?.data?.context?.suggestionResponse) {
    const sr = channelData.data.context.suggestionResponse;
    buttonPayload = String(sr?.postbackData || sr?.postbackPayload || '').trim();
    buttonText = String(sr?.text || '').trim();
  }
  if (!buttonText && !buttonPayload && channelData?.data?.context?.buttonPayload) {
    buttonPayload = String(channelData.data.context.buttonPayload || '').trim();
  }

  console.log('[whatsapp-inbound] From=%s WaId=%s Body=%s ButtonText=%s ButtonPayload=%s OriginalSid=%s', from, waId, body, buttonText, buttonPayload, originalSid);

  const decision = parseApprovalDecisionFromInbound({ buttonText, body, buttonPayload });
  if (!decision) {
    console.log('[whatsapp-inbound] Decision no reconocida');
    return res.status(200).send('Decision no reconocida. Responde SI o NO.');
  }

  let approval = null;
  let recipient = null;

  const bySid = findPendingApprovalByNotificationSid(originalSid);
  if (bySid?.approval) {
    approval = bySid.approval;
    recipient = (approval.recipients || []).find((item) => normalizePhoneKey(item?.phone) === normalizePhoneKey(fromPhone)) || null;
    console.log('[whatsapp-inbound] Encontrado por SID: approval=%s', approval?.id);
  }

  if (!approval) {
    const byPhone = findLatestPendingApprovalForPhone(fromPhone);
    if (byPhone?.approval) {
      approval = byPhone.approval;
      recipient = byPhone.recipient || null;
      console.log('[whatsapp-inbound] Encontrado por telefono: approval=%s', approval?.id);
    }
  }

  if (!approval) {
    const pending = adminApprovals.filter((a) => a.status === 'pending');
    const recipientPhones = pending.flatMap((a) => (a.recipients || []).map((r) => normalizePhoneKey(r?.phone)));
    console.log('[whatsapp-inbound] No match. Pending=%d fromKey=%s recipientKeys=[%s]', pending.length, normalizePhoneKey(fromPhone), recipientPhones.join(', '));
    return res.status(200).send('No se encontro solicitud pendiente para este numero.');
  }

  const changed = markApprovalDecision({
    approval,
    decision,
    decidedBy: {
      adminId: recipient?.adminId || null,
      adminName: recipient?.adminName || 'Admin WhatsApp',
      phone: fromPhone || from,
      via: 'whatsapp_button',
    },
    reason: `Respuesta WhatsApp: ${buttonText || buttonPayload || body || decision}`,
  });

  if (!changed) {
    return res.status(200).send(`La solicitud ${approval.id} ya fue ${approval.status}.`);
  }

  console.log('[whatsapp-inbound] Solicitud %s %s correctamente', approval.id, approval.status);
  return res.status(200).send(
    `Solicitud ${approval.id} ${approval.status === 'approved' ? 'APROBADA' : 'RECHAZADA'} correctamente.`
  );
});

app.post('/api/messages/send', async (req, res) => {
  const { to, message, subject, metadata, channel, mediaUrl } = req.body || {};
  let { contentSid, contentVariables } = req.body || {};

  const reminderTemplateSid = String(
    process.env.TWILIO_WHATSAPP_REMINDER_CONTENT_SID || 'HX8b28b34db3f94141aa1bcbd62f94821c'
  ).trim();

  const buildReminderTemplateVars = (meta) => {
    const name = String(meta?.employeeName || meta?.employee_name || 'Empleado').trim();
    const tool = String(meta?.toolName || meta?.tool_name || 'Herramienta').trim();
    const hours = String(meta?.elapsedHours ?? meta?.elapsed_hours ?? '0').trim();
    return { 1: name, 2: tool, 3: hours, employee_name: name, tool_name: tool, elapsed_hours: hours };
  };

  const EVENT_TEMPLATES = {
    all_tools_returned: {
      sid: 'HX6df99057314431182e136793d1218855',
      buildVars: (meta) => ({ 1: 'SIGE', 2: meta?.name || '' }),
    },
    ...(reminderTemplateSid && {
      loan_over_8h: { sid: reminderTemplateSid, buildVars: buildReminderTemplateVars },
      loan_overdue_24h: { sid: reminderTemplateSid, buildVars: buildReminderTemplateVars },
    }),
  };
  const eventKey = String(metadata?.event || '');
  if (!contentSid && EVENT_TEMPLATES[eventKey]) {
    contentSid = EVENT_TEMPLATES[eventKey].sid;
    if (!contentVariables) {
      contentVariables = EVENT_TEMPLATES[eventKey].buildVars(metadata);
    }
    console.log(`[WEBHOOK] contentSid resuelto por event "${eventKey}":`, contentSid);
  }

  console.log('[WEBHOOK /send] channel=%s event=%s contentSid=%s to=%s', channel, eventKey || '(none)', contentSid || '(none)', to);

  if (!to || (!message && !contentSid)) {
    return res.status(400).json({
      sent: false,
      skipped: true,
      reason: 'missing_to_or_message',
    });
  }

  const client = getTwilioClient();
  if (!client) {
    return res.status(200).json({
      sent: false,
      skipped: true,
      reason: 'missing_twilio_credentials',
      detail: 'Configura TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN y TWILIO_FROM_NUMBER o TWILIO_MESSAGING_SERVICE_SID.',
    });
  }

  const selectedChannel = String(channel || '').toLowerCase() === 'whatsapp' ? 'whatsapp' : 'sms';
  const finalBody = subject ? `[${subject}]\n${message}` : message;

  const isWhatsappTo = String(to).startsWith('whatsapp:');
  const whatsappTo = normalizePhoneForWhatsApp(to);
  const smsTo = normalizePhoneForSms(to);
  const normalizedTo =
    selectedChannel === 'whatsapp' ? `whatsapp:${whatsappTo}` : isWhatsappTo ? smsTo : smsTo;

  if (selectedChannel === 'sms' && !isEcuadorPhone(normalizedTo)) {
    return res.status(200).json({
      sent: false,
      skipped: true,
      reason: 'sms_only_ecuador',
      detail: 'SMS habilitado temporalmente solo para numeros de Ecuador (+593).',
    });
  }

  const whatsappFrom = process.env.TWILIO_WHATSAPP_FROM || '';
  if (selectedChannel === 'whatsapp' && !whatsappFrom) {
    return res.status(200).json({
      sent: false,
      skipped: true,
      reason: 'missing_twilio_whatsapp_from',
      detail: 'Configura TWILIO_WHATSAPP_FROM (ej. whatsapp:+14155238886).',
    });
  }

  const fromValue = selectedChannel === 'whatsapp' ? whatsappFrom : process.env.TWILIO_FROM_NUMBER;
  const defaultWhatsappTemplateSid = String(process.env.TWILIO_WHATSAPP_DEFAULT_CONTENT_SID || '').trim();
  const forceWhatsappTemplate = String(process.env.TWILIO_WHATSAPP_FORCE_TEMPLATE || 'false').toLowerCase() === 'true';
  const welcomeEmployeeTemplateSid = String(
    process.env.TWILIO_WHATSAPP_WELCOME_EMPLOYEE_CONTENT_SID ||
      process.env.TWILIO_WHATSAPP_WELCOME_CONTENT_SID ||
      ''
  ).trim();
  const welcomeAdminTemplateSid = String(
    process.env.TWILIO_WHATSAPP_WELCOME_ADMIN_CONTENT_SID || ''
  ).trim();
  const isWelcomeEvent = String(metadata?.event || '') === 'welcome';
  const welcomeUserType = String(metadata?.userType || '').toLowerCase();
  const isEmployeeWelcome = welcomeUserType === 'employee';
  const isAdminWelcome = welcomeUserType === 'admin';
  const resolvedWelcomeTemplateSid = isEmployeeWelcome
    ? welcomeEmployeeTemplateSid
    : isAdminWelcome
    ? welcomeAdminTemplateSid
    : '';

  try {
    const normalizedMedia = Array.isArray(mediaUrl)
      ? mediaUrl.filter(Boolean)
      : mediaUrl
      ? [mediaUrl]
      : undefined;

    const smsResult =
      selectedChannel === 'sms'
        ? await sendSmsWithRetry({
            client,
            to: normalizedTo,
            body: finalBody,
            mediaUrl: normalizedMedia,
          })
        : null;

    const twilioMsg = smsResult
      ? smsResult.message
      : (selectedChannel === 'whatsapp' && contentSid)
      ? await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          contentSid: String(contentSid).trim(),
          contentVariables: contentVariables
            ? (typeof contentVariables === 'string' ? contentVariables : JSON.stringify(contentVariables))
            : undefined,
        })
          : (selectedChannel === 'whatsapp' && isWelcomeEvent && resolvedWelcomeTemplateSid)
      ? await client.messages.create({
          from: fromValue,
          to: normalizedTo,
            contentSid: resolvedWelcomeTemplateSid,
          contentVariables: buildWelcomeTemplateVariables(metadata || {}),
        })
      : (selectedChannel === 'whatsapp' && forceWhatsappTemplate && defaultWhatsappTemplateSid)
      ? await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          contentSid: defaultWhatsappTemplateSid,
          contentVariables: buildGenericWhatsappTemplateVariables({
            subject,
            message: finalBody,
            metadata: metadata || {},
            to: normalizedTo,
          }),
        })
      : await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          body: finalBody,
          mediaUrl: normalizedMedia,
        });

    const mediaForDeliveredCleanup = String(metadata?.mediaUrl || normalizedMedia?.[0] || '').trim();
    let mediaCleanup = null;
    if (selectedChannel === 'whatsapp' && mediaForDeliveredCleanup) {
      mediaCleanup = await cleanupWhatsappMediaAfterSend({
        client,
        messageSid: twilioMsg.sid,
        mediaUrl: mediaForDeliveredCleanup,
      });
    }

    return res.status(200).json({
      sent: true,
      skipped: false,
      provider: 'twilio',
      providerMessageSid: twilioMsg.sid,
      retryCount: smsResult?.attempts?.length || 1,
      retryAttempts: smsResult?.attempts || null,
      mediaDeletedFromCloud: Boolean(mediaCleanup?.deleted),
      metadata: metadata || null,
    });
  } catch (error) {
    const errorCode = Number(error?.code || 0);
    const smsRetryAttempts = Array.isArray(error?.attempts) ? error.attempts : null;
    const canFallbackToWhatsappTemplate =
      selectedChannel === 'whatsapp' &&
      errorCode === TWILIO_WHATSAPP_OUTSIDE_WINDOW_CODE &&
      String(metadata?.event || '') === 'welcome' &&
      Boolean(resolvedWelcomeTemplateSid);

    if (canFallbackToWhatsappTemplate) {
      try {
        const templateMsg = await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          contentSid: resolvedWelcomeTemplateSid,
          contentVariables: buildWelcomeTemplateVariables(metadata || {}),
        });

        const mediaForDeliveredCleanup = String(metadata?.mediaUrl || '').trim();
        let mediaCleanup = null;
        if (mediaForDeliveredCleanup) {
          mediaCleanup = await cleanupWhatsappMediaAfterSend({
            client,
            messageSid: templateMsg.sid,
            mediaUrl: mediaForDeliveredCleanup,
          });
        }

        return res.status(200).json({
          sent: true,
          skipped: false,
          provider: 'twilio',
          providerMessageSid: templateMsg.sid,
          channelUsed: 'whatsapp',
          fallbackFromChannel: 'whatsapp',
          fallbackReason: 'outside_24h_window_template',
          mediaDeletedFromCloud: Boolean(mediaCleanup?.deleted),
          metadata: metadata || null,
        });
      } catch (templateError) {
        console.error('Twilio WhatsApp template fallback error:', templateError?.message || templateError);
      }
    }

    const canFallbackToDefaultTemplate =
      selectedChannel === 'whatsapp' &&
      errorCode === TWILIO_WHATSAPP_OUTSIDE_WINDOW_CODE &&
      Boolean(defaultWhatsappTemplateSid);

    if (canFallbackToDefaultTemplate) {
      try {
        const templateMsg = await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          contentSid: defaultWhatsappTemplateSid,
          contentVariables: buildGenericWhatsappTemplateVariables({
            subject,
            message: finalBody,
            metadata: metadata || {},
            to: normalizedTo,
          }),
        });

        const mediaForDeliveredCleanup = String(metadata?.mediaUrl || '').trim();
        let mediaCleanup = null;
        if (mediaForDeliveredCleanup) {
          mediaCleanup = await cleanupWhatsappMediaAfterSend({
            client,
            messageSid: templateMsg.sid,
            mediaUrl: mediaForDeliveredCleanup,
          });
        }

        return res.status(200).json({
          sent: true,
          skipped: false,
          provider: 'twilio',
          providerMessageSid: templateMsg.sid,
          channelUsed: 'whatsapp',
          fallbackFromChannel: 'whatsapp',
          fallbackReason: 'outside_24h_window_default_template',
          mediaDeletedFromCloud: Boolean(mediaCleanup?.deleted),
          metadata: metadata || null,
        });
      } catch (templateError) {
        console.error('Twilio WhatsApp default template fallback error:', templateError?.message || templateError);
      }
    }

    const canFallbackToSms =
      selectedChannel === 'whatsapp' &&
      String(process.env.TWILIO_WHATSAPP_SMS_FALLBACK || 'false').toLowerCase() === 'true' &&
      errorCode === TWILIO_SANDBOX_NOT_JOINED_CODE &&
      Boolean(process.env.TWILIO_FROM_NUMBER);

    if (canFallbackToSms) {
      try {
        const fallbackSmsTo = normalizePhoneForSms(String(normalizedTo).replace(/^whatsapp:/, ''));
        const fallbackSms = buildSandboxFallbackSmsBody({
          metadata: metadata || {},
          originalMessage: finalBody,
        });

        const smsMsg = await client.messages.create({
          from: process.env.TWILIO_FROM_NUMBER,
          to: fallbackSmsTo,
          body: fallbackSms.body,
        });

        return res.status(200).json({
          sent: true,
          skipped: false,
          provider: 'twilio',
          providerMessageSid: smsMsg.sid,
          channelUsed: 'sms',
          fallbackFromChannel: 'whatsapp',
          fallbackReason: 'whatsapp_sandbox_not_joined',
          fallbackJoinLink: fallbackSms.joinLink,
          metadata: metadata || null,
        });
      } catch (fallbackError) {
        console.error('Twilio SMS fallback error:', fallbackError?.message || fallbackError);
      }
    }

    console.error('Twilio send error:', error?.message || error);
    return res.status(500).json({
      sent: false,
      skipped: false,
      reason: 'provider_error',
      providerErrorCode: errorCode || null,
      retryCount: smsRetryAttempts?.length || 0,
      retryAttempts: smsRetryAttempts,
      error: String(error?.message || error),
    });
  }
});

app.listen(port, () => {
  console.log(`[messaging-webhook] listening on http://localhost:${port}`);

  const cleanupCfg = getCloudinaryCleanupConfig();
  if (cleanupCfg) {
    const intervalMs = cleanupCfg.intervalMinutes * 60 * 1000;
    setTimeout(() => {
      cleanupExpiredCloudinaryCarnets().catch(() => undefined);
    }, 15 * 1000);
    setInterval(() => {
      cleanupExpiredCloudinaryCarnets().catch(() => undefined);
    }, intervalMs);
    console.log(`[cloudinary-cleanup] activo: carpeta=${cleanupCfg.folder} ttl=${cleanupCfg.ttlMinutes}min intervalo=${cleanupCfg.intervalMinutes}min`);
  } else {
    console.log('[cloudinary-cleanup] inactivo: faltan CLOUDINARY_CLOUD_NAME/CLOUDINARY_API_KEY/CLOUDINARY_API_SECRET o fue deshabilitado.');
  }
});
