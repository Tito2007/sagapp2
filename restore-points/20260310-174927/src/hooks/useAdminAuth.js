import { useState, useCallback } from 'react';
import { validateAdminCredential, logAdminAuthorizedAction } from '../utils/adminAuth';

/**
 * Hook personalizado para solicitar autenticación de administrador
 * Retorna funciones y estado para manejar la verificación de QR de admin
 */
export function useAdminAuth() {
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [authMessage, setAuthMessage] = useState('');

  /**
   * Solicita autenticación de admin para una acción
   * @param {function} action - Función callback a ejecutar si la autenticación es exitosa
   * @param {string} actionDescription - Descripción de la acción para el usuario
   * @param {string} operatorName - Nombre del operador que solicita la acción
   */
  const requestAdminAuth = useCallback(
    (action, actionDescription, operatorName) => {
      setPendingAction({
        callback: action,
        description: actionDescription,
        operatorName: operatorName,
      });
      setShowAuthModal(true);
      setAuthMessage('');
    },
    []
  );

  /**
   * Valida el QR escaneado del administrador
   * @param {string} scannedQR - Contenido del QR escaneado
   * @returns {boolean} True si la autenticación fue exitosa
   */
  const verifyAdminQR = useCallback(
    async (scannedQR) => {
      const adminData = await validateAdminCredential(scannedQR);

      if (!adminData) {
        setAuthMessage('❌ QR inválido o no corresponde a un administrador');
        return false;
      }

      // Log de la acción
      if (pendingAction) {
        logAdminAuthorizedAction(
          adminData.qrId || adminData.adminId,
          pendingAction.operatorName,
          pendingAction.description,
          `Admin: ${adminData.adminName}`
        );

        // Ejecutar la acción pendiente
        pendingAction.callback(adminData);
      }

      setAuthMessage(`✅ Autenticación exitosa - ${adminData.adminName}`);
      return true;
    },
    [pendingAction]
  );

  const closeAuthModal = useCallback(() => {
    setShowAuthModal(false);
    setPendingAction(null);
    setAuthMessage('');
  }, []);

  return {
    showAuthModal,
    setShowAuthModal,
    requestAdminAuth,
    verifyAdminQR,
    closeAuthModal,
    authMessage,
    pendingAction,
  };
}
