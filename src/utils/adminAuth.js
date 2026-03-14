// Utilidades para autenticación con QR de administrador
import { db } from '../services/firebaseService';
import { query, where, collection, getDocs, addDoc, Timestamp, updateDoc, doc } from 'firebase/firestore';
import { findQRById } from '../services/qrCodeService';

const normalizePhone = (rawPhone) => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';

  if (digits.length === 10 && digits.startsWith('09')) {
    return `+593${digits.slice(1)}`;
  }

  if (digits.length === 9 && digits.startsWith('9')) {
    return `+593${digits}`;
  }

  if (digits.startsWith('5930') && digits.length === 13) {
    return `+593${digits.slice(4)}`;
  }

  if (digits.startsWith('593') && digits.length === 12) {
    return `+${digits}`;
  }

  return '';
};

const pickPhone = (row) => {
  const candidates = [
    row?.phone,
    row?.telefono,
    row?.celular,
    row?.whatsapp,
    row?.mobile,
  ];

  for (const candidate of candidates) {
    const normalized = normalizePhone(candidate);
    if (normalized) {
      return normalized;
    }
  }

  return '';
};

function extractAdminCredential(scannedData) {
  const rawValue = (scannedData || '').trim();
  if (!rawValue) {
    return { raw: '', qrId: '', nomina: '', idOrEmail: '' };
  }

  // Caso JSON normal.
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed && typeof parsed === 'object') {
      const nomina = String(parsed.nomina || parsed.referenceId || parsed.id || '').trim();
      return {
        raw: rawValue,
        qrId: String(parsed.qrId || '').trim(),
        nomina,
        idOrEmail: nomina || String(parsed.email || '').trim(),
      };
    }
  } catch {
    // Continuar con parsing tolerante.
  }

  // Caso JSON concatenado por el scanner (sin separadores).
  const qrIdMatch = rawValue.match(/"qrId"\s*:\s*"([^"]+)"/);
  const nominaMatch = rawValue.match(/"nomina"\s*:\s*"([^"]+)"/);

  if (qrIdMatch || nominaMatch) {
    const nomina = (nominaMatch?.[1] || '').trim();
    return {
      raw: rawValue,
      qrId: (qrIdMatch?.[1] || '').trim(),
      nomina,
      idOrEmail: nomina,
    };
  }

  // Caso texto plano: intentar patrón de nómina admin.
  const adminNominaMatch = rawValue.match(/ADMIN-\d{4}/i);
  if (adminNominaMatch) {
    const nomina = adminNominaMatch[0].toUpperCase();
    return { raw: rawValue, qrId: '', nomina, idOrEmail: nomina };
  }

  return { raw: rawValue, qrId: '', nomina: '', idOrEmail: rawValue };
}

/**
 * Valida si un QR pertenece a un administrador válido
 * Usa el sistema de QR permanentes en Firestore como fuente de verdad
 * @param {string} scannedData - El contenido escaneado del QR
 * @returns {object|null} Los datos del admin si es válido, null si no
 */
export async function validateAdminQR(scannedData) {
  try {
    const parsed = extractAdminCredential(scannedData);
    const qrId = parsed.qrId;

    if (!qrId) {
      return null;
    }

    // ⭐️ Buscar en el QR Registry
    const qrRecord = await findQRById(qrId);

    if (!qrRecord || qrRecord.type !== 'admin' || qrRecord.status !== 'active') {
      return null;
    }

    // ⭐️ Verificar que existe el admin en Firestore
    const adminQuery = query(
      collection(db, 'admins'),
      where('id', '==', qrRecord.referenceId)
    );
    const adminSnapshot = await getDocs(adminQuery);

    if (adminSnapshot.empty) {
      return null;
    }

    const admin = adminSnapshot.docs[0].data();

    // ✅ QR válido
    return {
      adminId: admin.id,
      adminName: admin.name,
      adminEmail: admin.email,
      qrId: qrId,
      verified: true,
    };
  } catch (error) {
    console.error('❌ Error validating admin QR:', error);
    return null;
  }
}

/**
 * Valida una credencial de admin usando Firebase.
 * Acepta QR JSON o identificador plano (id/email).
 * @param {string} scannedData
 * @returns {object|null}
 */
export async function validateAdminCredential(scannedData) {
  const parsedCredential = extractAdminCredential(scannedData);
  if (!parsedCredential.raw) {
    return null;
  }

  // 1) Intentar validar como QR.
  const byQR = await validateAdminQR(parsedCredential.raw);
  if (byQR) {
    return byQR;
  }

  // 2) Validar como nómina/ID/email de admin directamente en Firebase.
  const normalized = (parsedCredential.idOrEmail || '').toLowerCase();
  if (!normalized) {
    return null;
  }

  const adminQuery = query(collection(db, 'admins'), where('role', '==', 'admin'));
  const snapshot = await getDocs(adminQuery);

  if (snapshot.empty) {
    return null;
  }

  const adminDoc = snapshot.docs.find((d) => {
    const data = d.data();
    const sameId = (data.id || '').toLowerCase() === normalized;
    const sameNomina = (data.nomina || '').toLowerCase() === normalized;
    const sameEmail = (data.email || '').toLowerCase() === normalized;
    return sameId || sameNomina || sameEmail;
  });

  if (!adminDoc) {
    return null;
  }

  const admin = adminDoc.data();
  return {
    adminId: admin.id,
    adminName: admin.name,
    adminEmail: admin.email,
    qrId: null,
    verified: true,
  };
}

/**
 * Obtiene la lista de todos los administradores desde Firestore
 * @returns {array} Lista de administradores registrados
 */
export async function getRegisteredAdmins(options = {}) {
  const { includePhone = true, syncMissingPhones = false } = options;

  try {
    const adminQuery = query(
      collection(db, 'admins'),
      where('role', '==', 'admin')
    );
    const snapshot = await getDocs(adminQuery);

    const admins = snapshot.docs.map((row) => ({
      firestoreDocId: row.id,
      ...row.data(),
    }));

    if (!includePhone) {
      return admins;
    }

    const employeesSnapshot = await getDocs(collection(db, 'empleados'));
    const employees = employeesSnapshot.docs.map((row) => row.data());

    const employeeByEmail = new Map();
    const employeeByNomina = new Map();

    for (const emp of employees) {
      const emailKey = String(emp?.email || '').trim().toLowerCase();
      const nominaKey = String(emp?.nomina || '').trim().toUpperCase();
      if (emailKey && !employeeByEmail.has(emailKey)) {
        employeeByEmail.set(emailKey, emp);
      }
      if (nominaKey && !employeeByNomina.has(nominaKey)) {
        employeeByNomina.set(nominaKey, emp);
      }
    }

    const enrichedAdmins = [];

    for (const admin of admins) {
      let phone = pickPhone(admin);
      let phoneSource = phone ? 'admin' : null;

      if (!phone) {
        const adminEmailKey = String(admin?.email || '').trim().toLowerCase();
        const adminNominaKey = String(admin?.nomina || admin?.id || '').trim().toUpperCase();
        const matchedEmployee =
          (adminEmailKey && employeeByEmail.get(adminEmailKey)) ||
          (adminNominaKey && employeeByNomina.get(adminNominaKey)) ||
          null;

        phone = pickPhone(matchedEmployee);
        if (phone) {
          phoneSource = 'employee';

          if (syncMissingPhones && admin.firestoreDocId) {
            try {
              await updateDoc(doc(db, 'admins', admin.firestoreDocId), {
                phone,
                updatedAt: new Date(),
              });
            } catch (error) {
              console.warn('No se pudo sincronizar telefono en admin:', admin.id || admin.email, error);
            }
          }
        }
      }

      enrichedAdmins.push({
        ...admin,
        phone,
        phoneSource,
      });
    }

    return enrichedAdmins;
  } catch (error) {
    console.error('❌ Error getting admins:', error);
    // Fallback a localStorage para compatibilidad
    const admins = JSON.parse(localStorage.getItem('adminsUsers') || '[]');
    return admins
      .filter((a) => a.role === 'admin')
      .map((admin) => ({
        ...admin,
        phone: pickPhone(admin),
        phoneSource: pickPhone(admin) ? 'admin' : null,
      }));
  }
}

/**
 * Registra una acción realizada bajo autenticación de admin
 * Guarda en Firestore collection 'actionLogs' para auditoría completa
 * @param {string} adminQRId - QR ID del administrador que autorizó
 * @param {string} operatorName - Nombre del operador que realizó la acción
 * @param {string} action - Tipo de acción (delete_tool, create_admin, etc)
 * @param {object} details - Detalles de la acción
 * @returns {object} Log creado o null si error
 */
export async function logAdminAuthorizedAction(adminQRId, operatorName, action, details = {}) {
  try {
    // Buscar el admin por su QR
    const qrRecord = await findQRById(adminQRId);

    if (!qrRecord || qrRecord.type !== 'admin') {
      console.error('❌ Admin QR no válido para logging');
      return null;
    }

    const newLog = {
      actionId: `ACTION-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      accion: action,
      detalles: details,
      adminQRId: adminQRId,
      adminId: qrRecord.referenceId,
      adminNombre: qrRecord.data.nombre || 'Desconocido',
      operador: operatorName,
      resultado: 'exitoso',
      timestamp: Timestamp.now(),
    };

    // ⭐️ Guardar en Firestore
    const docRef = await addDoc(collection(db, 'actionLogs'), newLog);

    console.log(`✅ Acción registrada: ${action} (${docRef.id})`);

    // También guardar en localStorage para compatibilidad
    const logs = JSON.parse(localStorage.getItem('adminActionLogs') || '[]');
    logs.push({ ...newLog, timestamp: newLog.timestamp.toDate().toISOString() });

    if (logs.length > 1000) {
      logs.shift();
    }

    localStorage.setItem('adminActionLogs', JSON.stringify(logs));

    return newLog;
  } catch (error) {
    console.error('❌ Error logging action:', error);
    return null;
  }
}

/**
 * Obtiene el historial de acciones autorizadas por un admin
 * @param {string} adminQRId - QR ID del admin
 * @param {number} limit - Límite de registros
 * @returns {array} Historial de acciones
 */
export async function getAdminActionHistory(adminQRId, limit = 50) {
  try {
    const actionQuery = query(
      collection(db, 'actionLogs'),
      where('adminQRId', '==', adminQRId)
    );

    const snapshot = await getDocs(actionQuery);
    const actions = snapshot.docs.map(doc => doc.data());

    // Ordenar por fecha descendente
    actions.sort((a, b) => b.timestamp - a.timestamp);

    return actions.slice(0, limit);
  } catch (error) {
    console.error('❌ Error getting action history:', error);
    return [];
  }
}

/**
 * Obtiene el historial de acciones autorizadas por administrador
 * @param {number} limit - Número máximo de registros a retornar
 * @returns {array} Historial de acciones
 */
export function getAdminActionLogs(limit = 100) {
  try {
    const logs = JSON.parse(localStorage.getItem('adminActionLogs') || '[]');
    return logs.slice(-limit).reverse();
  } catch (error) {
    console.error('Error getting logs:', error);
    return [];
  }
}
