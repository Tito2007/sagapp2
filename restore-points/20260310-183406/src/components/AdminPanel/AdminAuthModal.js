import React, { useState, useRef, useEffect } from 'react';
import './AdminAuthModal.css';

function AdminAuthModal({ isOpen, onClose, onSuccess, actionDescription }) {
  const [scannedQR, setScannedQR] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [message, setMessage] = useState('');
  const inputRef = useRef(null);

  // Focus en el input cuando se abre el modal
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
    setScannedQR('');
    setMessage('');
  }, [isOpen]);

  const handleQRScan = async () => {
    if (!scannedQR.trim()) {
      setMessage('⚠️ Por favor escanea el QR del administrador');
      return;
    }

    setIsProcessing(true);
    setMessage('');

    try {
      const verified = await onSuccess(scannedQR);

      if (!verified) {
        setMessage('❌ Credencial inválida o no corresponde a un administrador');
        setScannedQR('');
        return;
      }

      setMessage('✅ Autenticación exitosa');
      setTimeout(() => {
        setScannedQR('');
        setMessage('');
      }, 1200);
    } catch (error) {
      setMessage('❌ No se pudo validar la credencial. Intenta de nuevo.');
      setScannedQR('');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter') {
      handleQRScan();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="admin-auth-overlay" onClick={onClose}>
      <div className="admin-auth-modal" onClick={(e) => e.stopPropagation()}>
        <button className="admin-auth-close" onClick={onClose}>
          ✕
        </button>

        <div className="admin-auth-content">
          <h2>🔐 Autenticación de Administrador</h2>
          
          {actionDescription && (
            <div className="auth-action-description">
              <p>📋 Acción requerida:</p>
              <strong>{actionDescription}</strong>
            </div>
          )}

          <div className="auth-instructions">
            <p>Por favor, escanea el código QR de un administrador para proceder con esta acción.</p>
          </div>

          {message && (
            <div className={`auth-message ${message.includes('❌') ? 'error' : 'success'}`}>
              {message}
            </div>
          )}

          <div className="qr-input-group">
            <label>Escanea el QR del Administrador:</label>
            <input
              ref={inputRef}
              type="text"
              className="qr-input-field"
              placeholder="El lector QR pegará el contenido automáticamente..."
              value={scannedQR}
              onChange={(e) => setScannedQR(e.target.value)}
              onKeyPress={handleKeyPress}
              disabled={isProcessing}
              autoComplete="off"
            />
            <p className="qr-input-hint">
              💡 Asegúrate de que el lector QR esté conectado y enfocado en este campo.
            </p>
          </div>

          <div className="auth-actions">
            <button
              className="btn btn-primary"
              onClick={handleQRScan}
              disabled={isProcessing || !scannedQR.trim()}
            >
              {isProcessing ? 'Verificando...' : '✅ Verificar QR'}
            </button>
            <button className="btn btn-secondary" onClick={onClose} disabled={isProcessing}>
              ❌ Cancelar
            </button>
          </div>

          <div className="auth-warning">
            <p>⚠️ Solo administradores pueden realizar esta acción. Si no tienes permisos, contacta a tu supervisor.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminAuthModal;
