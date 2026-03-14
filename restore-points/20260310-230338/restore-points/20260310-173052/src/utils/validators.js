/**
 * Validadores de datos del sistema
 */

export function isValidNomina(nomina) {
  return nomina && /^[A-Z0-9-]{3,20}$/.test(nomina);
}

export function isValidQRCode(qr) {
  return qr && qr.trim().length >= 3;
}

export function isValidToolId(id) {
  return id && /^HERR-\d{4}-\d{3}$/.test(id);
}

export function isValidEmail(email) {
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidName(name) {
  return name && name.trim().length >= 2 && name.trim().length <= 100;
}

export function isValidPhone(phone) {
  return phone && /^[0-9+\-\s()]{7,20}$/.test(phone);
}

/**
 * Verificadores de estado
 */
export const TOOL_STATUS = {
  AVAILABLE: 'available',
  IN_USE: 'in_use',
  DAMAGED: 'damaged',
  INACTIVE: 'inactive',
};

export const LOAN_STATUS = {
  ACTIVE: 'active',
  RETURNED: 'returned',
  OVERDUE: 'overdue',
  BLOCKED: 'blocked',
};

export const USER_ROLE = {
  OPERATOR: 'operator',
  ADMIN: 'admin',
};

/**
 * Calcula si un préstamo está atrasado
 * @param {Date} createdAt - Fecha del préstamo
 * @param {number} maxHours - Máximo de horas permitidas (por defecto 24)
 * @returns {boolean}
 */
export function isLoanOverdue(createdAt, maxHours = 24) {
  const now = new Date();
  const diffHours = (now - createdAt) / (1000 * 60 * 60);
  return diffHours > maxHours;
}

/**
 * Formatea duración de tiempo
 * @param {Date} startDate
 * @param {Date} endDate
 * @returns {string}
 */
export function formatDuration(startDate, endDate) {
  const diffMs = endDate - startDate;
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  if (diffHours > 0) {
    return `${diffHours}h ${diffMins}m`;
  }
  return `${diffMins}m`;
}

/**
 * Obtiene color según estado
 */
export function getStatusColor(status) {
  const colors = {
    available: '#10b981', // verde
    in_use: '#f59e0b', // ámbar
    damaged: '#ef4444', // rojo
    inactive: '#6b7280', // gris
    active: '#3b82f6', // azul
    returned: '#10b981', // verde
    overdue: '#ef4444', // rojo
  };
  return colors[status] || '#6b7280';
}

/**
 * Obtiene etiqueta traducida
 */
export function getStatusLabel(status) {
  const labels = {
    available: 'Disponible',
    in_use: 'En Uso',
    damaged: 'Dañada',
    inactive: 'Inactiva',
    active: 'Activo',
    returned: 'Devuelto',
    overdue: 'Atrasado',
  };
  return labels[status] || status;
}
