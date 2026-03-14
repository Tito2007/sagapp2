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

const app = express();
const port = Number(process.env.MESSAGING_WEBHOOK_PORT || 8787);

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const TWILIO_SANDBOX_NOT_JOINED_CODE = 63015;
const TWILIO_WHATSAPP_OUTSIDE_WINDOW_CODE = 63016;
const TWILIO_SMS_TRANSIENT_ERROR_CODES = new Set([30008]);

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

  // Compatibilidad: algunas plantillas usan variables por indice (1,2,3)
  // y otras por nombre (first_name, nomina, carnet_id).
  return JSON.stringify({
    1: name,
    2: carnetNomina,
    3: carnetId,
    first_name: name,
    nomina: carnetNomina,
    carnet_id: carnetId,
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
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/messages/send', async (req, res) => {
  const { to, message, subject, metadata, channel, mediaUrl } = req.body || {};

  if (!to || !message) {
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
      : await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          body: finalBody,
          mediaUrl: normalizedMedia,
        });

    return res.status(200).json({
      sent: true,
      skipped: false,
      provider: 'twilio',
      providerMessageSid: twilioMsg.sid,
      retryCount: smsResult?.attempts?.length || 1,
      retryAttempts: smsResult?.attempts || null,
      metadata: metadata || null,
    });
  } catch (error) {
    const errorCode = Number(error?.code || 0);
    const smsRetryAttempts = Array.isArray(error?.attempts) ? error.attempts : null;
    const welcomeTemplateSid = String(process.env.TWILIO_WHATSAPP_WELCOME_CONTENT_SID || '').trim();
    const canFallbackToWhatsappTemplate =
      selectedChannel === 'whatsapp' &&
      errorCode === TWILIO_WHATSAPP_OUTSIDE_WINDOW_CODE &&
      String(metadata?.event || '') === 'welcome' &&
      Boolean(welcomeTemplateSid);

    if (canFallbackToWhatsappTemplate) {
      try {
        const templateMsg = await client.messages.create({
          from: fromValue,
          to: normalizedTo,
          contentSid: welcomeTemplateSid,
          contentVariables: buildWelcomeTemplateVariables(metadata || {}),
        });

        return res.status(200).json({
          sent: true,
          skipped: false,
          provider: 'twilio',
          providerMessageSid: templateMsg.sid,
          channelUsed: 'whatsapp',
          fallbackFromChannel: 'whatsapp',
          fallbackReason: 'outside_24h_window_template',
          metadata: metadata || null,
        });
      } catch (templateError) {
        console.error('Twilio WhatsApp template fallback error:', templateError?.message || templateError);
      }
    }

    const canFallbackToSms =
      selectedChannel === 'whatsapp' &&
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
});
