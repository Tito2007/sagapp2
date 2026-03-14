/**
 * QR CODE SERVICE - El Corazón del Sistema SIGE
 * 
 * Cada QR tiene un ID único e irrepetible que se guarda en la nube
 * Todo (empleados, herramientas, admins) se identifica por su QR
 */

import { db, ensureAuthenticated } from './firebaseService';
import { 
  collection, 
  addDoc, 
  getDoc,
  getDocs, 
  query, 
  where, 
  updateDoc, 
  doc,
  Timestamp,
  setDoc
} from 'firebase/firestore';
import QRCode from 'qrcode';

// ═══════════════════════════════════════════════════════════════
// 1️⃣ GENERAR NUEVO QR (Empleado, Herramienta, Admin)
// ═══════════════════════════════════════════════════════════════

/**
 * Genera un nuevo QR code y lo registra en la nube
 * @param {string} type - Tipo: 'employee' | 'tool' | 'admin'
 * @param {string} referenceId - ID del objeto (empleadoId, herramientaId, adminId)
 * @param {object} data - Datos a encoding en el QR
 * @returns {object} {qrId, qrCode, dataUrl, data}
 */
export async function generateAndRegisterQR(type, referenceId, data) {
  try {
    await ensureAuthenticated();

    // El ID real del QR es el ID del documento en Firestore.
    const qrDocRef = doc(collection(db, 'qrCodes'));
    const qrId = qrDocRef.id;

    // Datos a encoding en el QR
    const qrData = {
      qrId: qrId,
      type: type, // employee, tool, admin
      referenceId: referenceId,
      createdAt: new Date().toISOString(),
      ...data
    };

    // Generar payload corto para que el lector escriba menos caracteres.
    // Prioridad: nomina -> referenceId -> qrId.
    const qrContent = String(
      data?.nomina || referenceId || qrId
    ).trim();

    // Generar imagen QR
    const dataUrl = await QRCode.toDataURL(qrContent, {
      width: 300,
      margin: 2,
      color: {
        dark: type === 'admin' ? '#1e40af' : '#065f46',
        light: '#ffffff',
      },
    });

    // Guardar en Firestore (QR Registry)
    await setDoc(qrDocRef, {
      qrId: qrId,
      type: type,
      referenceId: referenceId,
      status: 'active', // active, inactive, revoked
      createdAt: Timestamp.now(),
      expiresAt: null,
      scanCount: 0,
      lastScannedAt: null,
      lastScannedBy: null,
      data: qrData,
    });

    console.log(`✅ [${type.toUpperCase()}] QR Registrado:`, qrId);

    return {
      qrId: qrId,
      qrCode: dataUrl,
      dataUrl: dataUrl,
      qrContent,
      data: qrData,
      firestoreDocId: qrDocRef.id,
    };
  } catch (error) {
    console.error('❌ Error generando QR:', error);
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════
// 2️⃣ BUSCAR QR POR ID EN LA NUBE
// ═══════════════════════════════════════════════════════════════

/**
 * Encuentra un QR code por su ID único
 * @param {string} qrId - ID del QR (QR-EMPLOYEE-timestamp-random)
 * @returns {object} Datos del QR
 */
export async function findQRById(qrId) {
  try {
    // 1) Camino principal: buscar directo por ID de documento.
    const directRef = doc(db, 'qrCodes', qrId);
    const directSnap = await getDoc(directRef);
    if (directSnap.exists()) {
      return {
        docId: directSnap.id,
        ...directSnap.data(),
      };
    }

    // 2) Compatibilidad: buscar por campo qrId de registros legacy.
    const q = query(
      collection(db, 'qrCodes'),
      where('qrId', '==', qrId)
    );

    const querySnapshot = await getDocs(q);

    if (querySnapshot.empty) {
      return null;
    }

    const qrDoc = querySnapshot.docs[0];
    return {
      docId: qrDoc.id,
      ...qrDoc.data(),
    };
  } catch (error) {
    console.error('❌ Error buscando QR:', error);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// 3️⃣ VALIDAR ESCANEO DE QR
// ═══════════════════════════════════════════════════════════════

/**
 * Valida y registra el escaneo de un QR
 * @param {string} scannedData - Contenido escaneado del QR (JSON string)
 * @param {string} scannedBy - Usuario que realiza el escaneo
 * @returns {object} {valid, qrData, message}
 */
export async function validateAndLogQRScan(scannedData, scannedBy = 'unknown') {
  try {
    const parsedData = JSON.parse(scannedData);
    const qrId = parsedData.qrId;

    if (!qrId) {
      return {
        valid: false,
        message: '❌ QR inválido: sin ID',
        qrData: null,
      };
    }

    // Buscar en Firestore
    const qrRecord = await findQRById(qrId);

    if (!qrRecord) {
      return {
        valid: false,
        message: '❌ QR no encontrado en la nube',
        qrData: null,
      };
    }

    if (qrRecord.status !== 'active') {
      return {
        valid: false,
        message: `❌ QR ${qrRecord.status} (no autorizado)`,
        qrData: null,
      };
    }

    // Registrar escaneo en Firestore
    await updateDoc(doc(db, 'qrCodes', qrRecord.docId), {
      scanCount: (qrRecord.scanCount || 0) + 1,
      lastScannedAt: Timestamp.now(),
      lastScannedBy: scannedBy,
    });

    // Registrar en log
    await logQRScan(qrId, qrRecord.type, qrRecord.referenceId, scannedBy);

    return {
      valid: true,
      message: '✅ QR válido y registrado',
      qrData: qrRecord.data,
      qrRecord: qrRecord,
    };
  } catch (error) {
    console.error('❌ Error validando QR:', error);
    return {
      valid: false,
      message: '❌ Error procesando QR',
      qrData: null,
    };
  }
}

// ═══════════════════════════════════════════════════════════════
// 4️⃣ BUSCAR QR POR REFERENCIA (empleado, herramienta, admin)
// ═══════════════════════════════════════════════════════════════

/**
 * Encuentra todos los QR codes de un objeto específico
 * @param {string} referenceId - ID del objeto
 * @param {string} type - Tipo: 'employee' | 'tool' | 'admin'
 * @returns {array} Lista de QR codes
 */
export async function findQRsByReference(referenceId, type) {
  try {
    const q = query(
      collection(db, 'qrCodes'),
      where('referenceId', '==', referenceId),
      where('type', '==', type)
    );

    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({
      docId: doc.id,
      ...doc.data(),
    }));
  } catch (error) {
    console.error('❌ Error buscando QR por referencia:', error);
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════
// 5️⃣ REVOCAR QR CODE (desactivar permanentemente)
// ═══════════════════════════════════════════════════════════════

/**
 * Revoca un QR code (lo desactiva permanentemente)
 * @param {string} qrId - ID del QR a revocar
 * @param {string} reason - Razón de revocación
 */
export async function revokeQR(qrId, reason = 'No especificado') {
  try {
    const qrRecord = await findQRById(qrId);

    if (!qrRecord) {
      return { success: false, message: '❌ QR no encontrado' };
    }

    await updateDoc(doc(db, 'qrCodes', qrRecord.docId), {
      status: 'revoked',
      revokedAt: Timestamp.now(),
      revokeReason: reason,
    });

    console.log(`⛔ QR Revocado: ${qrId}`);
    return { success: true, message: '✅ QR revocado correctamente' };
  } catch (error) {
    console.error('❌ Error revocando QR:', error);
    return { success: false, message: 'Error revocando QR' };
  }
}

// ═══════════════════════════════════════════════════════════════
// 6️⃣ REGISTRO DE ESCANEOS (Auditoría)
// ═══════════════════════════════════════════════════════════════

/**
 * Registra cada escaneo de QR en el log
 * @param {string} qrId - ID del QR escaneado
 * @param {string} type - Tipo de QR
 * @param {string} referenceId - Objeto asociado
 * @param {string} scannedBy - Usuario que escaneó
 */
async function logQRScan(qrId, type, referenceId, scannedBy) {
  try {
    await addDoc(collection(db, 'qrScanLogs'), {
      qrId: qrId,
      type: type,
      referenceId: referenceId,
      scannedBy: scannedBy,
      timestamp: Timestamp.now(),
      ipAddress: null, // Se puede agregar después
    });
  } catch (error) {
    console.error('❌ Error registrando escaneo:', error);
  }
}

// ═══════════════════════════════════════════════════════════════
// 7️⃣ OBTENER ESTADÍSTICAS DE QR
// ═══════════════════════════════════════════════════════════════

/**
 * Obtiene estadísticas de un QR code
 * @param {string} qrId - ID del QR
 * @returns {object} Estadísticas
 */
export async function getQRStatistics(qrId) {
  try {
    const qrRecord = await findQRById(qrId);

    if (!qrRecord) {
      return null;
    }

    const q = query(
      collection(db, 'qrScanLogs'),
      where('qrId', '==', qrId)
    );
    const scans = await getDocs(q);

    return {
      qrId: qrId,
      type: qrRecord.type,
      status: qrRecord.status,
      createdAt: qrRecord.createdAt,
      scanCount: qrRecord.scanCount || 0,
      lastScannedAt: qrRecord.lastScannedAt,
      lastScannedBy: qrRecord.lastScannedBy,
      scanHistory: scans.docs.map(doc => doc.data()),
    };
  } catch (error) {
    console.error('❌ Error obteniendo estadísticas:', error);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// 8️⃣ OBTENER TODOS LOS QR CODES (Administración)
// ═══════════════════════════════════════════════════════════════

/**
 * Obtiene todos los QR codes de un tipo específico
 * @param {string} type - Tipo: 'employee' | 'tool' | 'admin' | null (todos)
 * @returns {array} Lista de QR codes
 */
export async function getAllQRCodes(type = null) {
  try {
    let q;

    if (type) {
      q = query(
        collection(db, 'qrCodes'),
        where('type', '==', type)
      );
    } else {
      q = query(collection(db, 'qrCodes'));
    }

    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({
      docId: doc.id,
      ...doc.data(),
    }));
  } catch (error) {
    console.error('❌ Error obteniendo QR codes:', error);
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════
// EXPORTAR TODAS LAS FUNCIONES
// ═══════════════════════════════════════════════════════════════

export const QRCodeService = {
  generateAndRegisterQR,
  findQRById,
  validateAndLogQRScan,
  findQRsByReference,
  revokeQR,
  getQRStatistics,
  getAllQRCodes,
};

export default QRCodeService;
