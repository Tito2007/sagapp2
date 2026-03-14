import axios from 'axios';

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

  const response = await axios.post(WEBHOOK_URL, {
    channel: channel || MESSAGING_CHANNEL,
    to: phone,
    subject,
    message,
    mediaUrl,
    metadata,
    sentAt: new Date().toISOString(),
  });

  if (response?.data && typeof response.data === 'object') {
    return {
      sent: Boolean(response.data.sent),
      skipped: Boolean(response.data.skipped),
      reason: response.data.reason || null,
      detail: response.data.detail || null,
      providerErrorCode: response.data.providerErrorCode || null,
      providerMessageSid: response.data.providerMessageSid || null,
      retryCount: Number(response.data.retryCount || 0),
      retryAttempts: Array.isArray(response.data.retryAttempts) ? response.data.retryAttempts : [],
    };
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
      elapsedHours: Number(roundedHours),
    },
  });
};
