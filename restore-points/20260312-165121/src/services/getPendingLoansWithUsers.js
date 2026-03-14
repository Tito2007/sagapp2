import { db } from './firebaseService';
import { collection, getDocs, query, where, Timestamp } from 'firebase/firestore';

// Devuelve [{ user, loans: [loan, ...] }]
export async function getPendingLoansWithUsers(onSnapshotCb) {
  // Traer todos los préstamos activos
  const loansSnap = await getDocs(query(collection(db, 'prestamos'), where('status', '==', 'active')));
  const loans = loansSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  // Agrupar por usuario
  const userIds = [...new Set(loans.map(l => l.userId))];
  const usersSnap = await getDocs(collection(db, 'empleados'));
  const users = usersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  // Relacionar usuario con sus préstamos activos
  const result = users.map(user => ({
    user,
    loans: loans.filter(l => l.userId === user.id || l.userNomina === user.nomina),
  })).filter(u => u.loans.length > 0);

  // Callback para modo suscripción (no reactivo real, pero útil para el hook)
  if (onSnapshotCb) {
    onSnapshotCb(result, () => {});
  }
  return result;
}
