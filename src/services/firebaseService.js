import { initializeApp } from 'firebase/app';
import { getFirestore, collection, addDoc, getDocs, getDoc, updateDoc, deleteDoc, setDoc, doc, query, where, Timestamp, arrayUnion } from 'firebase/firestore';
import { getAuth, signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import firebaseConfig from '../config/firebaseConfig';

// 🔥 Inicializar Firebase con configuración desde .env.local
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

const OFFLINE_QUEUE_KEY = 'sige_offline_mutations_v1';
const DELIVERY_EVENTS_KEY = 'sige_message_delivery_events_v1';
const PROTECTED_COLLECTIONS = new Set(['usuarios', 'empleados', 'admins', 'herramientas', 'qrCodes']);
const DEFAULT_PURGE_COLLECTIONS = ['prestamos', 'logs', 'qrScanLogs', 'actionLogs'];
const DELETE_CHUNK_SIZE = 200;
let isSyncingOfflineQueue = false;

const isBrowser = typeof window !== 'undefined';
const isOnline = () => (isBrowser ? navigator.onLine : true);
const nowIso = () => new Date().toISOString();
const normalizeText = (value) => String(value || '').trim().toLowerCase();

const getOfflineQueue = () => {
  if (!isBrowser) return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const setOfflineQueue = (queue) => {
  if (!isBrowser) return;
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
};

const enqueueOfflineMutation = (mutation) => {
  const queue = getOfflineQueue();
  queue.push({
    id: `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: nowIso(),
    ...mutation,
  });
  setOfflineQueue(queue);
};

const getOrCreateDocId = (collectionName, preferredId = null) => {
  if (preferredId) return preferredId;
  return doc(collection(db, collectionName)).id;
};

const executeOfflineMutation = async (mutation) => {
  const ref = doc(db, mutation.collection, mutation.docId);

  if (mutation.kind === 'set') {
    await setDoc(ref, mutation.data, { merge: Boolean(mutation.merge) });
    return;
  }

  if (mutation.kind === 'update') {
    await updateDoc(ref, mutation.data);
    return;
  }

  if (mutation.kind === 'delete') {
    await deleteDoc(ref);
    return;
  }

  if (mutation.kind === 'appendArrayUnion') {
    await updateDoc(ref, {
      [mutation.field]: arrayUnion(mutation.entry),
      updatedAt: new Date(),
    });
  }
};

export function getOfflineSyncStatus() {
  return {
    online: isOnline(),
    pendingCount: getOfflineQueue().length,
    syncing: isSyncingOfflineQueue,
  };
}

export async function syncPendingOfflineMutations() {
  if (!isOnline() || isSyncingOfflineQueue) {
    return getOfflineSyncStatus();
  }

  isSyncingOfflineQueue = true;
  try {
    const queue = getOfflineQueue();
    const remaining = [];

    for (const mutation of queue) {
      try {
        await executeOfflineMutation(mutation);
      } catch (error) {
        console.error('Error sincronizando mutación offline:', mutation, error);
        remaining.push(mutation);
      }
    }

    setOfflineQueue(remaining);
    return {
      online: true,
      pendingCount: remaining.length,
      syncedCount: queue.length - remaining.length,
      syncing: false,
    };
  } finally {
    isSyncingOfflineQueue = false;
  }
}

// Asegura sesión Firebase activa para que Firestore cumpla request.auth != null.
// Si Anonymous o Email/Password no están habilitados en Firebase Console, retorna null sin romper la app.
export async function ensureAuthenticated() {
  if (auth.currentUser) {
    return auth.currentUser;
  }

  try {
    const credential = await signInAnonymously(auth);
    return credential.user;
  } catch (error) {
    const code = error?.code || '';
    if (code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed') {
      console.warn(
        'Firebase Auth: habilita "Anónimo" en Firebase Console > Authentication > Sign-in method. La app continuará sin sesión anónima.'
      );
    }
    return null;
  }
}

// === FIREBASE AUTH ===

export async function signInWithAuth(email, password) {
  try {
    const result = await signInWithEmailAndPassword(auth, email, password);
    return { user: result.user, error: null };
  } catch (error) {
    const code = error?.code || '';
    if (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
      return { user: null, error: 'invalid-credentials' };
    }
    if (code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed') {
      return { user: null, error: 'auth-not-configured' };
    }
    if (code === 'auth/too-many-requests') {
      return { user: null, error: 'too-many-requests' };
    }
    return { user: null, error: code || 'unknown' };
  }
}

export async function createAuthAccount(email, password) {
  try {
    const result = await createUserWithEmailAndPassword(auth, email, password);
    return { user: result.user, error: null };
  } catch (error) {
    const code = error?.code || '';
    if (code === 'auth/email-already-in-use') {
      return { user: null, error: 'already-exists' };
    }
    if (code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed') {
      return { user: null, error: 'auth-not-configured' };
    }
    return { user: null, error: code || 'unknown' };
  }
}

export async function migrateUserToAuth(email, password) {
  const { user, error } = await createAuthAccount(email, password);
  if (user) return true;
  if (error === 'already-exists') return true;
  return false;
}

// === USUARIOS ===
export async function getUserByQR(qrCode) {
  const q = query(collection(db, 'usuarios'), where('qrCode', '==', qrCode));
  const snapshot = await getDocs(q);
  return snapshot.empty ? null : snapshot.docs[0].data();
}

export async function getEmployeeByNomina(nomina) {
  const normalizedNomina = (nomina || '').trim();
  if (!normalizedNomina) {
    return null;
  }

  const q = query(collection(db, 'empleados'), where('nomina', '==', normalizedNomina));
  const snapshot = await getDocs(q);
  if (snapshot.empty) {
    return null;
  }

  const employeeDoc = snapshot.docs[0];
  return { firestoreDocId: employeeDoc.id, ...employeeDoc.data() };
}

export async function getEmployeeByReferenceId(referenceId) {
  const normalizedRef = (referenceId || '').trim();
  if (!normalizedRef) {
    return null;
  }

  const q = query(collection(db, 'empleados'), where('id', '==', normalizedRef));
  const snapshot = await getDocs(q);
  if (snapshot.empty) {
    return null;
  }

  const employeeDoc = snapshot.docs[0];
  return { firestoreDocId: employeeDoc.id, ...employeeDoc.data() };
}

export async function getEmployeeByQrId(qrId) {
  const normalizedQrId = (qrId || '').trim();
  if (!normalizedQrId) {
    return null;
  }

  const q = query(collection(db, 'empleados'), where('qrId', '==', normalizedQrId));
  const snapshot = await getDocs(q);
  if (snapshot.empty) {
    return null;
  }

  const employeeDoc = snapshot.docs[0];
  return { firestoreDocId: employeeDoc.id, ...employeeDoc.data() };
}

export async function getAllEmployees() {
  const snapshot = await getDocs(collection(db, 'empleados'));
  return snapshot.docs.map((employeeDoc) => ({
    firestoreDocId: employeeDoc.id,
    ...employeeDoc.data(),
  }));
}

/**
 * Elimina un empleado de Firestore
 * @param {object} employee - Empleado con firestoreDocId/docId o id/nomina para buscar
 * @returns {boolean} true si se eliminó correctamente
 */
export async function deleteEmployee(employee) {
  if (!employee || !db) {
    return false;
  }

  const docId = employee.firestoreDocId || employee.docId;
  if (docId) {
    const docRef = doc(db, 'empleados', docId);
    await deleteDoc(docRef);
    return true;
  }

  const employeeId = employee.id || employee.nomina;
  if (!employeeId) {
    return false;
  }

  const q = query(collection(db, 'empleados'), where('id', '==', employeeId));
  const snapshot = await getDocs(q);
  if (!snapshot.empty) {
    await Promise.all(snapshot.docs.map((d) => deleteDoc(doc(db, 'empleados', d.id))));
    return true;
  }

  return false;
}

export async function createUser(userData) {
  return await addDoc(collection(db, 'usuarios'), {
    ...userData,
    createdAt: new Date(),
    isActive: true,
    blockedUntil: null,
    role: 'operator' // 'operator' | 'admin'
  });
}

export async function getAdminUserByEmail(email) {
  const normalizedEmail = (email || '').trim().toLowerCase();
  const q = query(collection(db, 'admins'), where('email', '==', normalizedEmail));
  const snapshot = await getDocs(q);

  if (snapshot.empty) {
    return null;
  }

  const userDoc = snapshot.docs[0];
  return {
    docId: userDoc.id,
    ...userDoc.data(),
  };
}

export async function getAllAdminUsers() {
  const snapshot = await getDocs(collection(db, 'admins'));
  return snapshot.docs.map((userDoc) => ({
    docId: userDoc.id,
    ...userDoc.data(),
  }));
}

export async function deleteAdminUser(user) {
  if (!user) {
    return false;
  }

  if (user.docId || user.firestoreDocId) {
    await deleteDoc(doc(db, 'admins', user.docId || user.firestoreDocId));
    return true;
  }

  if (user.email) {
    const existing = await getAdminUserByEmail(user.email);
    if (existing?.docId) {
      await deleteDoc(doc(db, 'admins', existing.docId));
      return true;
    }
  }

  if (user.id) {
    const docRef = doc(db, 'admins', user.id);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      await deleteDoc(docRef);
      return true;
    }
  }

  return false;
}

export async function ensureAdminAccountExists(userData) {
  const normalizedEmail = (userData?.email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return null;
  }

  const existing = await getAdminUserByEmail(normalizedEmail);
  if (existing) {
    return existing;
  }

  const createdRef = await addDoc(collection(db, 'admins'), {
    id: userData.id || `ADMIN-${Date.now()}`,
    name: userData.name || 'Administrador Supremo',
    email: normalizedEmail,
    password: userData.password || '',
    role: userData.role || 'admin',
    createdAt: new Date().toISOString(),
    createdBy: userData.createdBy || 'system',
    updatedAt: new Date(),
  });

  return {
    docId: createdRef.id,
    firestoreDocId: createdRef.id,
    ...userData,
    email: normalizedEmail,
  };
}

// === HERRAMIENTAS ===
export async function getToolByQR(qrCode) {
  const q = query(collection(db, 'herramientas'), where('qrCode', '==', qrCode));
  const snapshot = await getDocs(q);
  return snapshot.empty ? null : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
}

export async function getToolByNomina(nomina) {
  const normalizedNomina = (nomina || '').trim();
  if (!normalizedNomina) {
    return null;
  }

  const byNomina = query(collection(db, 'herramientas'), where('nomina', '==', normalizedNomina));
  const snapshot = await getDocs(byNomina);
  if (snapshot.empty) {
    return null;
  }

  return { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
}

export async function getToolByNfcTag(nfcTagId) {
  const normalizedTag = (nfcTagId || '').trim();
  if (!normalizedTag) {
    return null;
  }

  const byNfc = query(collection(db, 'herramientas'), where('nfcTagId', '==', normalizedTag));
  const snapshot = await getDocs(byNfc);
  if (snapshot.empty) {
    return null;
  }

  return { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
}

export async function getToolBySerialOrId(value) {
  const normalizedValue = (value || '').trim();
  if (!normalizedValue) {
    return null;
  }

  const bySerial = query(collection(db, 'herramientas'), where('serialNumber', '==', normalizedValue));
  const serialSnapshot = await getDocs(bySerial);
  if (!serialSnapshot.empty) {
    return { id: serialSnapshot.docs[0].id, ...serialSnapshot.docs[0].data() };
  }

  const byLogicalId = query(collection(db, 'herramientas'), where('id', '==', normalizedValue));
  const logicalSnapshot = await getDocs(byLogicalId);
  if (!logicalSnapshot.empty) {
    return { id: logicalSnapshot.docs[0].id, ...logicalSnapshot.docs[0].data() };
  }

  const directDoc = await getDoc(doc(db, 'herramientas', normalizedValue));
  if (directDoc.exists()) {
    return { id: directDoc.id, ...directDoc.data() };
  }

  return null;
}

export async function getToolByName(name) {
  const normalizedName = normalizeText(name);
  if (!normalizedName) {
    return null;
  }

  // Búsqueda exacta rápida si existe campo normalizado.
  const byNormalizedName = query(collection(db, 'herramientas'), where('normalizedName', '==', normalizedName));
  const normalizedSnapshot = await getDocs(byNormalizedName);
  if (!normalizedSnapshot.empty) {
    return { id: normalizedSnapshot.docs[0].id, ...normalizedSnapshot.docs[0].data() };
  }

  // Fallback para registros legacy sin normalizedName.
  const snapshot = await getDocs(collection(db, 'herramientas'));
  const allTools = snapshot.docs.map((toolDoc) => ({ id: toolDoc.id, ...toolDoc.data() }));

  const exact = allTools.find((tool) => normalizeText(tool.name) === normalizedName);
  if (exact) {
    return exact;
  }

  const partial = allTools.find((tool) => normalizeText(tool.name).includes(normalizedName));
  return partial || null;
}

export async function getAllTools() {
  const snapshot = await getDocs(collection(db, 'herramientas'));
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

export async function createTool(toolData) {
  const docId = getOrCreateDocId('herramientas');
  const payload = {
    ...toolData,
    id: docId,
    normalizedName: normalizeText(toolData.name),
    status: toolData.status || 'available', // 'available' | 'in_use' | 'damaged' | 'inactive'
    manufactureDate: toolData.manufactureDate || null,
    expirationDate: toolData.expirationDate || null,
    createdAt: new Date(),
    currentUser: null,
    lastUser: null
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'set',
      collection: 'herramientas',
      docId,
      data: { ...payload, createdAt: nowIso() },
    });
    return { id: docId, ...payload, _offlinePending: true };
  }

  await setDoc(doc(db, 'herramientas', docId), payload);
  return { id: docId, ...payload };
}

export async function updateTool(toolId, updates) {
  const payload = {
    ...updates,
    ...(Object.prototype.hasOwnProperty.call(updates, 'name') ? { normalizedName: normalizeText(updates.name) } : {}),
    updatedAt: new Date()
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'update',
      collection: 'herramientas',
      docId: toolId,
      data: { ...payload, updatedAt: nowIso() },
    });
    return;
  }

  await updateDoc(doc(db, 'herramientas', toolId), payload);
}

export async function appendToolHistory(toolId, historyEntry) {
  const entry = {
    ...historyEntry,
    createdAt: new Date().toISOString(),
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'appendArrayUnion',
      collection: 'herramientas',
      docId: toolId,
      field: 'history',
      entry,
    });
    return;
  }

  await updateDoc(doc(db, 'herramientas', toolId), {
    history: arrayUnion(entry),
    updatedAt: new Date(),
  });
}

export async function deleteTool(toolId) {
  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'delete',
      collection: 'herramientas',
      docId: toolId,
    });
    return;
  }

  await deleteDoc(doc(db, 'herramientas', toolId));
}

// === PRÉSTAMOS ===
export async function createLoan(loanData) {
  const loanId = getOrCreateDocId('prestamos');
  const payload = {
    ...loanData,
    id: loanId,
    createdAt: new Date(),
    status: 'active', // 'active' | 'returned' | 'overdue'
    isClean: null,
    notes: ''
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'set',
      collection: 'prestamos',
      docId: loanId,
      data: { ...payload, createdAt: nowIso() },
    });
    return loanId;
  }

  await setDoc(doc(db, 'prestamos', loanId), payload);
  return loanId;
}

export async function getActiveLoansByNomina(nomina) {
  const normalizedNomina = (nomina || '').trim();
  if (!normalizedNomina) {
    return [];
  }

  const q = query(collection(db, 'prestamos'), where('userNomina', '==', normalizedNomina));
  const snapshot = await getDocs(q);
  return snapshot.docs
    .map((loanDoc) => ({ id: loanDoc.id, ...loanDoc.data() }))
    .filter((loan) => loan.status === 'active');
}

export async function getActiveLoanByToolId(toolId) {
  const normalizedToolId = (toolId || '').trim();
  if (!normalizedToolId) {
    return null;
  }

  const q = query(collection(db, 'prestamos'), where('toolId', '==', normalizedToolId));
  const snapshot = await getDocs(q);
  const activeLoan = snapshot.docs
    .map((loanDoc) => ({ id: loanDoc.id, ...loanDoc.data() }))
    .find((loan) => loan.status === 'active');

  return activeLoan || null;
}

export async function getAllLoans() {
  const snapshot = await getDocs(collection(db, 'prestamos'));
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

export async function getAllLogs() {
  const snapshot = await getDocs(collection(db, 'logs'));
  return snapshot.docs.map((logDoc) => ({ id: logDoc.id, ...logDoc.data() }));
}

const chunkArray = (items, chunkSize) => {
  const chunks = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
};

const deleteCollectionInChunks = async (collectionName) => {
  const snapshot = await getDocs(collection(db, collectionName));
  if (snapshot.empty) {
    return 0;
  }

  const docIds = snapshot.docs.map((snapshotDoc) => snapshotDoc.id);
  const chunks = chunkArray(docIds, DELETE_CHUNK_SIZE);
  let deletedCount = 0;

  for (const docIdChunk of chunks) {
    await Promise.all(docIdChunk.map((docId) => deleteDoc(doc(db, collectionName, docId))));
    deletedCount += docIdChunk.length;
  }

  return deletedCount;
};

export async function purgeOperationalData(options = {}) {
  const requestedCollections = Array.isArray(options.collections) && options.collections.length > 0
    ? options.collections
    : DEFAULT_PURGE_COLLECTIONS;

  const uniqueRequested = [...new Set(requestedCollections.map((name) => String(name || '').trim()).filter(Boolean))];
  const skippedProtected = uniqueRequested.filter((name) => PROTECTED_COLLECTIONS.has(name));
  const targetCollections = uniqueRequested.filter((name) => !PROTECTED_COLLECTIONS.has(name));

  await ensureAuthenticated();

  const deletedByCollection = {};
  const blockedCollections = {};
  let totalDeleted = 0;

  for (const collectionName of targetCollections) {
    try {
      const deletedCount = await deleteCollectionInChunks(collectionName);
      deletedByCollection[collectionName] = deletedCount;
      totalDeleted += deletedCount;
    } catch (error) {
      const errorCode = error?.code || 'unknown';
      blockedCollections[collectionName] = errorCode;
      deletedByCollection[collectionName] = 0;
      console.warn(`No se pudo limpiar la colección ${collectionName}:`, error);
    }
  }

  if (isBrowser) {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    localStorage.removeItem(DELIVERY_EVENTS_KEY);
  }

  return {
    totalDeleted,
    deletedByCollection,
    blockedCollections,
    skippedProtected,
    targetCollections,
  };
}

export async function updateLoan(loanId, updates) {
  const payload = {
    ...updates,
    updatedAt: new Date()
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'update',
      collection: 'prestamos',
      docId: loanId,
      data: { ...payload, updatedAt: nowIso() },
    });
    return;
  }

  await updateDoc(doc(db, 'prestamos', loanId), payload);
}

export async function closeLoan(loanId, returnData) {
  const payload = {
    status: 'returned',
    returnedAt: new Date(),
    returnedBy: returnData.returnedBy,
    isClean: returnData.isClean,
    notes: returnData.notes,
    updatedAt: new Date()
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'update',
      collection: 'prestamos',
      docId: loanId,
      data: {
        ...payload,
        returnedAt: nowIso(),
        updatedAt: nowIso(),
      },
    });
    return;
  }

  await updateDoc(doc(db, 'prestamos', loanId), payload);
}

// === LOGS / AUDITORÍA ===
export async function logAction(action, details) {
  const logId = getOrCreateDocId('logs');
  const payload = {
    action,
    details,
    timestamp: new Date(),
    user: details.user || 'unknown'
  };

  if (!isOnline()) {
    enqueueOfflineMutation({
      kind: 'set',
      collection: 'logs',
      docId: logId,
      data: { ...payload, timestamp: nowIso() },
    });
    return { id: logId, _offlinePending: true };
  }

  await setDoc(doc(db, 'logs', logId), payload);
  return { id: logId };
}

// === AUTENTICACIÓN ===
export async function loginUser(email, password) {
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    return userCredential.user;
  } catch (error) {
    console.error('Error iniciando sesión:', error);
    throw error;
  }
}

export async function registerUser(email, password) {
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    return userCredential.user;
  } catch (error) {
    console.error('Error registrando usuario:', error);
    throw error;
  }
}

// Export all functions for use in components
