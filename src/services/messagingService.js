import axios from 'axios';

const DELIVERY_EVENTS_KEY = 'sige_message_delivery_events_v1';

const saveDeliveryEvent = (event) => {
  try {
    const existingRaw = localStorage.getItem(DELIVERY_EVENTS_KEY);
    const existing = existingRaw ? JSON.parse(existingRaw) : [];
    const next = Array.isArray(existing) ? existing : [];
    next.push(event);
    localStorage.setItem(DELIVERY_EVENTS_KEY, JSON.stringify(next.slice(-300)));
  } catch (error) {
    console.warn('No se pudo guardar evento de mensajeria local:', error);
  }
};

export const getMessageDeliveryEvents = () => {
  try {
    const raw = localStorage.getItem(DELIVERY_EVENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const WEBHOOK_URL =
  process.env.REACT_APP_MESSAGING_WEBHOOK_URL ||
  'http://localhost:8787/api/messages/send';

const MESSAGING_CHANNEL =
  String(process.env.REACT_APP_MESSAGING_CHANNEL || 'whatsapp').toLowerCase() === 'sms'
    ? 'sms'
    : 'whatsapp';

const normalizePhone = (rawPhone) => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';

  // Si llega local Ecuador (09XXXXXXXX), convertir a +5939XXXXXXX.
  if (digits.length === 10 && digits.startsWith('09')) {
    return `+593${digits.slice(1)}`;
  }

  // Si llega local Ecuador sin 0 inicial (9XXXXXXXX), convertir a +5939XXXXXXX.
  if (digits.length === 9 && digits.startsWith('9')) {
    return `+593${digits}`;
  }

  // Corrige entradas tipo +59309XXXXXXX a +5939XXXXXXX.
  if (digits.startsWith('5930') && digits.length === 13) {
    return `+593${digits.slice(4)}`;
  }

  if (digits.startsWith('593') && digits.length === 12) {
    return `+${digits}`;
  }

  return digits.startsWith('+') ? digits : `+${digits}`;
};

const sendMessage = async ({ to, subject, message, metadata = {}, mediaUrl = null, channel = null }) => {
  const phone = normalizePhone(to);
  if (!phone) {
    return { sent: false, skipped: true, reason: 'missing_phone' };
  }

  let response;
  try {
    response = await axios.post(WEBHOOK_URL, {
      channel: channel || MESSAGING_CHANNEL,
      to: phone,
      subject,
      message,
      mediaUrl,
      metadata,
      sentAt: new Date().toISOString(),
    });
  } catch (error) {
    const detail =
      error?.response?.data?.detail ||
      error?.response?.data?.error ||
      error?.message ||
      'webhook_unreachable';

    const fallback = {
      sent: false,
      skipped: true,
      reason: 'webhook_unreachable',
      detail: String(detail),
      providerErrorCode: null,
      providerMessageSid: null,
      retryCount: 0,
      retryAttempts: [],
    };

    saveDeliveryEvent({
      id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      to: phone,
      channel: channel || MESSAGING_CHANNEL,
      subject: subject || null,
      sent: false,
      reason: fallback.reason,
      detail: fallback.detail,
      providerErrorCode: null,
      providerMessageSid: null,
      retryCount: 0,
      retryAttempts: [],
    });

    return fallback;
  }

  if (response?.data && typeof response.data === 'object') {
    const result = {
      sent: Boolean(response.data.sent),
      skipped: Boolean(response.data.skipped),
      reason: response.data.reason || null,
      detail: response.data.detail || null,
      providerErrorCode: response.data.providerErrorCode || null,
      providerMessageSid: response.data.providerMessageSid || null,
      retryCount: Number(response.data.retryCount || 0),
      retryAttempts: Array.isArray(response.data.retryAttempts) ? response.data.retryAttempts : [],
    };

    saveDeliveryEvent({
      id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      to: phone,
      channel: channel || MESSAGING_CHANNEL,
      subject: subject || null,
      sent: result.sent,
      reason: result.reason,
      detail: result.detail,
      providerErrorCode: result.providerErrorCode,
      providerMessageSid: result.providerMessageSid,
      retryCount: result.retryCount,
      retryAttempts: result.retryAttempts,
    });

    return result;
  }

  return {
    sent: true,
    skipped: false,
    reason: null,
    detail: null,
    providerErrorCode: null,
    providerMessageSid: null,
    retryCount: 0,
    retryAttempts: [],
  };
};

export const sendDirectMessage = async ({
  to,
  subject = 'Mensaje SIGE',
  message,
  metadata = {},
  mediaUrl = null,
  channel = null,
}) => {
  if (!String(message || '').trim()) {
    return {
      sent: false,
      skipped: true,
      reason: 'missing_message',
      detail: 'Debes escribir un mensaje.',
      providerErrorCode: null,
      providerMessageSid: null,
      retryCount: 0,
      retryAttempts: [],
    };
  }

  return sendMessage({
    to,
    subject,
    message: String(message).trim(),
    metadata,
    mediaUrl,
    channel,
  });
};

export const sendWelcomeMessage = async ({
  userType,
  name,
  phone,
  nomina,
  role,
  qrId,
  mediaUrl,
  channel,
}) => {
  const profileLabel = userType === 'employee'
    ? 'Empleado'
    : role === 'admin'
    ? 'Administrador'
    : 'Operador';

  const carnetId = String(qrId || nomina || 'N/A').trim();

  const message = [
    `Hola ${name}, bienvenido a SIGE.`,
    `Perfil: ${profileLabel}`,
    `Carnet (nomina): ${nomina || 'N/A'}`,
    `Codigo de carnet: ${carnetId}`,
    'Gracias por usar el sistema.',
  ].join('\n');

  return sendMessage({
    to: phone,
    subject: 'Bienvenida SIGE',
    message,
    metadata: {
      event: 'welcome',
      name,
      userType,
      nomina,
      role,
      qrId: carnetId,
      mediaUrl: mediaUrl || null,
    },
    mediaUrl,
    channel,
  });
};

export const sendLoanOver8hReminder = async ({
  employeeName,
  phone,
  toolName,
  elapsedHours,
  loanId,
}) => {
  const roundedHours = Number(elapsedHours || 0).toFixed(1);
  const message = [
    `Hola ${employeeName}, recordatorio automatico SIGE.`,
    `Tienes pendiente devolver la herramienta: ${toolName}.`,
    `Tiempo en uso: ${roundedHours} horas.`,
    'Por favor realiza la devolucion lo antes posible.',
  ].join('\n');

  return sendMessage({
    to: phone,
    subject: 'Recordatorio de devolucion',
    message,
    metadata: {
      event: 'loan_over_8h',
      loanId,
      toolName,
      employeeName,
      elapsedHours: Number(roundedHours),
    },
  });
};

/** Notificación manual de herramienta atrasada (>24h) */
export const sendOverdue24hReminder = async ({
  employeeName,
  phone,
  toolName,
  elapsedHours,
}) => {
  const roundedHours = Number(elapsedHours || 0).toFixed(1);
  const message = [
    `Hola ${employeeName}, recordatorio SIGE.`,
    `Tienes la herramienta "${toolName}" pendiente de devolver (más de 24 horas).`,
    `Tiempo en uso: ${roundedHours} horas.`,
    'Por favor realiza la devolución lo antes posible.',
  ].join('\n');

  return sendMessage({
    to: phone,
    subject: 'Recordatorio: herramienta atrasada',
    message,
    metadata: {
      event: 'loan_overdue_24h',
      toolName,
      employeeName,
      elapsedHours: Number(roundedHours),
    },
  });
};

export const sendAllToolsReturnedMessage = async ({ name, phone }) => {
  if (!String(phone || '').trim()) {
    return { sent: false, skipped: true, reason: 'missing_phone' };
  }

  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) {
    return { sent: false, skipped: true, reason: 'missing_phone' };
  }

  let response;
  try {
    response = await axios.post(WEBHOOK_URL, {
      channel: MESSAGING_CHANNEL,
      to: normalizedPhone,
      contentSid: 'HX6df99057314431182e136793d1218855',
      contentVariables: { 1: 'SIGE', 2: name },
      // mensaje de respaldo por si el webhook no puede usar la plantilla
      message: `Gracias, ${name}, por entregar todas las herramientas; han llegado impecables. ¡Gracias por cuidar el equipo del salón!`,
      metadata: { event: 'all_tools_returned', name },
      sentAt: new Date().toISOString(),
    });
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.response?.data?.error || error?.message || 'webhook_unreachable';
    saveDeliveryEvent({
      id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      to: normalizedPhone,
      channel: MESSAGING_CHANNEL,
      subject: 'all_tools_returned',
      sent: false,
      reason: 'webhook_unreachable',
      detail: String(detail),
      providerErrorCode: null,
      providerMessageSid: null,
      retryCount: 0,
      retryAttempts: [],
    });
    return { sent: false, skipped: true, reason: 'webhook_unreachable', detail: String(detail) };
  }

  if (response?.data && typeof response.data === 'object') {
    const result = {
      sent: Boolean(response.data.sent),
      skipped: Boolean(response.data.skipped),
      reason: response.data.reason || null,
      detail: response.data.detail || null,
      providerErrorCode: response.data.providerErrorCode || null,
      providerMessageSid: response.data.providerMessageSid || null,
      retryCount: Number(response.data.retryCount || 0),
      retryAttempts: Array.isArray(response.data.retryAttempts) ? response.data.retryAttempts : [],
    };
    saveDeliveryEvent({
      id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      to: normalizedPhone,
      channel: MESSAGING_CHANNEL,
      subject: 'all_tools_returned',
      sent: result.sent,
      reason: result.reason,
      detail: result.detail,
      providerErrorCode: result.providerErrorCode,
      providerMessageSid: result.providerMessageSid,
      retryCount: result.retryCount,
      retryAttempts: result.retryAttempts,
    });
    return result;
  }

  return { sent: true, skipped: false, reason: null, detail: null, providerErrorCode: null, providerMessageSid: null, retryCount: 0, retryAttempts: [] };
};

export const sendMaintenanceAssignedMessage = async ({ operatorName, phone, toolName, notes }) => {
  if (!String(phone || '').trim()) {
    return { sent: false, skipped: true, reason: 'missing_phone' };
  }
  return sendMessage({
    to: phone,
    subject: 'Asignación de mantenimiento',
    message: `¡Hola ${operatorName}! Contamos con tu apoyo para el mantenimiento de la ${toolName}. La razón del reporte es: ${notes || 'Sin descripción'}. ¡Gracias por ayudar a mantener el equipo del salón en óptimas condiciones!`,
    metadata: {
      event: 'maintenance_assigned',
      operatorName,
      toolName,
      notes: notes || '',
    },
  });
};
