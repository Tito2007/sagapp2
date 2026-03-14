import axios from 'axios';

const APPROVAL_WEBHOOK_BASE =
  process.env.REACT_APP_ADMIN_APPROVAL_WEBHOOK_BASE ||
  'http://localhost:8787';

const REQUEST_TIMEOUT_MS = Number(process.env.REACT_APP_ADMIN_APPROVAL_REQUEST_TIMEOUT_MS || 120000);
const POLL_EVERY_MS = Number(process.env.REACT_APP_ADMIN_APPROVAL_POLL_MS || 3000);

export const requestAdminApprovalByPhone = async ({ actionDescription, operatorName, recipients }) => {
  const safeRecipients = Array.isArray(recipients) ? recipients.filter((item) => item?.phone) : [];

  const response = await axios.post(`${APPROVAL_WEBHOOK_BASE}/api/admin-approvals/request`, {
    actionDescription,
    operatorName,
    recipients: safeRecipients,
  });

  return response?.data || null;
};

export const getAdminApprovalStatus = async (requestId) => {
  if (!requestId) {
    return null;
  }

  const response = await axios.get(`${APPROVAL_WEBHOOK_BASE}/api/admin-approvals/${encodeURIComponent(requestId)}`);
  return response?.data || null;
};

export const listAdminApprovals = async ({ status = 'all', limit = 30 } = {}) => {
  const response = await axios.get(`${APPROVAL_WEBHOOK_BASE}/api/admin-approvals`, {
    params: { status, limit },
  });
  return response?.data || { ok: true, count: 0, items: [] };
};

export const decideAdminApproval = async ({ requestId, decision, adminId, adminName, phone = null, reason = '' }) => {
  if (!requestId) {
    return null;
  }

  const response = await axios.post(
    `${APPROVAL_WEBHOOK_BASE}/api/admin-approvals/${encodeURIComponent(requestId)}/decision`,
    {
      decision,
      adminId,
      adminName,
      phone,
      reason,
    }
  );

  return response?.data || null;
};

export const waitForAdminApprovalDecision = async (requestId) => {
  const startedAt = Date.now();

  while (Date.now() - startedAt <= REQUEST_TIMEOUT_MS) {
    const current = await getAdminApprovalStatus(requestId);
    const status = String(current?.status || '').toLowerCase();

    if (status === 'approved' || status === 'rejected') {
      return current;
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }

  return {
    ok: true,
    id: requestId,
    status: 'timeout',
  };
};
