import { initializeApp } from 'firebase/app';
import { getFirestore, collection, addDoc, getDocs, getDoc, updateDoc, deleteDoc, doc, query, where, Timestamp, arrayUnion } from 'firebase/firestore';
import { getAuth, signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import firebaseConfig from '../config/firebaseConfig';

// 🔥 Inicializar Firebase con configuración desde .env.local
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

// Asegura sesión Firebase activa para que Firestore cumpla request.auth != null.
export async function ensureAuthenticated() {
  const authEnabled = process.env.REACT_APP_ENABLE_FIREBASE_AUTH === 'true';

  // En este proyecto, Firestore puede operar sin Auth (según rules desplegadas).
  if (!authEnabled) {
    return null;
  }

  if (auth.currentUser) {
    return auth.currentUser;
  }

  try {
    const credential = await signInAnonymously(auth);
    return credential.user;
  } catch (error) {
    if (error?.code === 'auth/configuration-not-found') {
      console.warn('Firebase Auth no configurado; continuando sin autenticación.');
      return null;
    }

    throw error;
  }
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

export async function getAllTools() {
  const snapshot = await getDocs(collection(db, 'herramientas'));
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

export async function createTool(toolData) {
  const payload = {
    ...toolData,
    status: toolData.status || 'available', // 'available' | 'in_use' | 'damaged' | 'inactive'
    manufactureDate: toolData.manufactureDate || null,
    expirationDate: toolData.expirationDate || null,
    createdAt: new Date(),
    currentUser: null,
    lastUser: null
  };

  const createdRef = await addDoc(collection(db, 'herramientas'), payload);
  return { id: createdRef.id, ...payload };
}

export async function updateTool(toolId, updates) {
  await updateDoc(doc(db, 'herramientas', toolId), {
    ...updates,
    updatedAt: new Date()
  });
}

export async function appendToolHistory(toolId, historyEntry) {
  await updateDoc(doc(db, 'herramientas', toolId), {
    history: arrayUnion({
      ...historyEntry,
      createdAt: new Date().toISOString(),
    }),
    updatedAt: new Date(),
  });
}

export async function deleteTool(toolId) {
  await deleteDoc(doc(db, 'herramientas', toolId));
}

// === PRÉSTAMOS ===
export async function createLoan(loanData) {
  const createdRef = await addDoc(collection(db, 'prestamos'), {
    ...loanData,
    createdAt: new Date(),
    status: 'active', // 'active' | 'returned' | 'overdue'
    isClean: null,
    notes: ''
  });

  return createdRef.id;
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

export async function updateLoan(loanId, updates) {
  await updateDoc(doc(db, 'prestamos', loanId), {
    ...updates,
    updatedAt: new Date()
  });
}

export async function closeLoan(loanId, returnData) {
  await updateDoc(doc(db, 'prestamos', loanId), {
    status: 'returned',
    returnedAt: new Date(),
    returnedBy: returnData.returnedBy,
    isClean: returnData.isClean,
    notes: returnData.notes,
    updatedAt: new Date()
  });
}

// === LOGS / AUDITORÍA ===
export async function logAction(action, details) {
  return await addDoc(collection(db, 'logs'), {
    action,
    details,
    timestamp: new Date(),
    user: details.user || 'unknown'
  });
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
