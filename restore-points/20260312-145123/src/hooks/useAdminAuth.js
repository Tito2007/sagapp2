import { useState, useCallback } from 'react';
import { validateAdminCredential, logAdminAuthorizedAction } from '../utils/adminAuth';
import { getRegisteredAdmins } from '../utils/adminAuth';
import { requestAdminApprovalByPhone, waitForAdminApprovalDecision } from '../services/adminApprovalService';

/**
 * Hook personalizado para solicitar autenticación de administrador
 * Retorna funciones y estado para manejar la verificación de QR de admin
 */
export function useAdminAuth() {
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [authMessage, setAuthMessage] = useState('');
  const [remoteApprovalState, setRemoteApprovalState] = useState({
    isRequesting: false,
    requestId: null,
    status: 'idle',
    message: '',
  });

  const resolvePendingActionWithAdmin = useCallback(
    (adminData) => {
      if (!pendingAction) {
        return false;
      }

      logAdminAuthorizedAction(
        adminData.qrId || adminData.adminId,
        pendingAction.operatorName,
        pendingAction.description,
        `Admin: ${adminData.adminName}`
      );

      pendingAction.callback(adminData);
      return true;
    },
    [pendingAction]
  );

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

      resolvePendingActionWithAdmin(adminData);

      setAuthMessage(`✅ Autenticación exitosa - ${adminData.adminName}`);
      return true;
    },
    [resolvePendingActionWithAdmin]
  );

  const requestAdminApprovalFromPhone = useCallback(async () => {
    if (!pendingAction) {
      setRemoteApprovalState({
        isRequesting: false,
        requestId: null,
        status: 'error',
        message: 'No hay una acción pendiente para solicitar aprobación.',
      });
      return false;
    }

    setRemoteApprovalState({
      isRequesting: true,
      requestId: null,
      status: 'requesting',
      message: 'Enviando solicitud a admins por celular...',
    });

    try {
      const admins = await getRegisteredAdmins({
        includePhone: true,
        syncMissingPhones: true,
      });
      let recipients = (Array.isArray(admins) ? admins : [])
        .map((admin) => ({
          adminId: admin.id || admin.nomina || null,
          adminName: admin.name || admin.email || 'Administrador',
          phone:
            admin.phone ||
            admin.telefono ||
            admin.celular ||
            admin.whatsapp ||
            '',
        }))
        .filter((admin) => Boolean(admin.adminId || admin.adminName));

      if (recipients.length === 0) {
        // Permite crear la solicitud para aprobación desde panel interno aunque no haya teléfonos.
        recipients = [
          {
            adminId: 'LOCAL-PANEL',
            adminName: 'Administrador local',
            phone: '',
          },
        ];
      }

      const requestResult = await requestAdminApprovalByPhone({
        actionDescription: pendingAction.description || 'Accion administrativa sin descripcion',
        operatorName: pendingAction.operatorName || 'Operador',
        recipients,
      });

      const requestId = requestResult?.requestId;
      if (!requestId) {
        setRemoteApprovalState({
          isRequesting: false,
          requestId: null,
          status: 'error',
          message: 'No se pudo crear la solicitud de aprobación remota.',
        });
        return false;
      }

      setRemoteApprovalState({
        isRequesting: true,
        requestId,
        status: 'waiting',
        message: `Solicitud ${requestId} enviada. Esperando respuesta de un admin...`,
      });

      const decision = await waitForAdminApprovalDecision(requestId);
      const status = String(decision?.status || '').toLowerCase();

      if (status === 'approved') {
        const approvedAdminData = {
          adminId: decision?.decidedBy?.adminId || 'remote-admin',
          adminName: decision?.decidedBy?.adminName || 'Administrador remoto',
          adminEmail: null,
          qrId: decision?.decidedBy?.adminId || 'remote-admin',
        };

        resolvePendingActionWithAdmin(approvedAdminData);
        setAuthMessage(`✅ Aprobado remotamente por ${approvedAdminData.adminName}`);
        setRemoteApprovalState({
          isRequesting: false,
          requestId,
          status: 'approved',
          message: 'Aprobación remota confirmada.',
        });
        return true;
      }

      if (status === 'rejected') {
        setRemoteApprovalState({
          isRequesting: false,
          requestId,
          status: 'rejected',
          message: 'La solicitud fue rechazada por un administrador.',
        });
        return false;
      }

      setRemoteApprovalState({
        isRequesting: false,
        requestId,
        status: 'timeout',
        message: 'La solicitud expiró sin respuesta. Intenta de nuevo o usa QR presencial.',
      });
      return false;
    } catch (error) {
      const backendReason =
        error?.response?.data?.reason ||
        error?.response?.data?.detail ||
        error?.response?.data?.message ||
        null;
      setRemoteApprovalState({
        isRequesting: false,
        requestId: null,
        status: 'error',
        message: `Error al solicitar aprobación remota: ${backendReason ? `${backendReason} (${error?.message || 'request_error'})` : String(error?.message || error)}`,
      });
      return false;
    }
  }, [pendingAction, resolvePendingActionWithAdmin]);

  const closeAuthModal = useCallback(() => {
    setShowAuthModal(false);
    setPendingAction(null);
    setAuthMessage('');
    setRemoteApprovalState({
      isRequesting: false,
      requestId: null,
      status: 'idle',
      message: '',
    });
  }, []);

  return {
    showAuthModal,
    setShowAuthModal,
    requestAdminAuth,
    verifyAdminQR,
    requestAdminApprovalFromPhone,
    closeAuthModal,
    authMessage,
    remoteApprovalState,
    pendingAction,
  };
}
