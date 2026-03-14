import React, { useState, useRef, useEffect } from 'react';
import {
  createLoan,
  updateTool,
  appendToolHistory,
  closeLoan,
  updateLoan,
  getToolByQR,
  getToolByNomina,
  getToolByNfcTag,
  getToolBySerialOrId,
  getEmployeeByNomina,
  getEmployeeByReferenceId,
  getEmployeeByQrId,
  getActiveLoansByNomina,
  getActiveLoanByToolId,
  logAction,
} from '../../services/firebaseService';
import { isValidQRCode, TOOL_STATUS, LOAN_STATUS } from '../../utils/validators';
import { validateAdminCredential } from '../../utils/adminAuth';
import './LoansManagement.css';

function LoansManagement() {
  const [mode, setMode] = useState('scan'); // 'scan' | 'return'
  const [scanInput, setScanInput] = useState('');
  const [currentUser, setCurrentUser] = useState(null);
  const [currentTool, setCurrentTool] = useState(null);
  const [activeLoans, setActiveLoans] = useState([]);
  const [sessionLoans, setSessionLoans] = useState([]);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showAdminConfirmModal, setShowAdminConfirmModal] = useState(false);
  const [adminCredential, setAdminCredential] = useState('');
  const [pendingRemovalLoan, setPendingRemovalLoan] = useState(null);
  const [adminAuthError, setAdminAuthError] = useState('');
  const [lostReturnFlow, setLostReturnFlow] = useState({
    active: false,
    loan: null,
    tool: null,
    finderUser: null,
  });
  const [showLostAdminModal, setShowLostAdminModal] = useState(false);
  const [lostAdminCredential, setLostAdminCredential] = useState('');
  const [lostAdminError, setLostAdminError] = useState('');
  const [returnData, setReturnData] = useState({ condition: '', damageNotes: '', usageIncidentNotes: '' });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const qrRef = useRef(null);

  useEffect(() => {
    qrRef.current?.focus();
  }, []);

  const parseScanValue = (rawValue) => {
    const trimmed = (rawValue || '').trim();
    if (!trimmed) {
      return { raw: '' };
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        return {
          raw: trimmed,
          nomina: parsed.nomina || '',
          referenceId: parsed.referenceId || parsed.id || '',
          qrId: parsed.qrId || '',
          nfcTagId: parsed.nfcTagId || parsed.tagId || parsed.uid || '',
        };
      }
    } catch {
      // Si no es JSON, se procesa como texto plano.
    }

    return { raw: trimmed, nomina: trimmed, nfcTagId: trimmed };
  };

  const fetchUserFromScan = async (rawValue) => {
    const parsed = parseScanValue(rawValue);

    if (parsed.nomina) {
      const byNomina = await getEmployeeByNomina(parsed.nomina);
      if (byNomina) return byNomina;
    }

    if (parsed.referenceId) {
      const byReference = await getEmployeeByReferenceId(parsed.referenceId);
      if (byReference) return byReference;
    }

    if (parsed.qrId) {
      const byQrId = await getEmployeeByQrId(parsed.qrId);
      if (byQrId) return byQrId;
    }

    return null;
  };

  const refreshActiveLoans = async (nomina) => {
    const loans = await getActiveLoansByNomina(nomina);
    setActiveLoans(loans);
    return loans;
  };

  const fetchToolFromScan = async (rawValue) => {
    const parsed = parseScanValue(rawValue);
    const trimmed = (parsed.raw || '').trim();
    if (!trimmed) return null;

    if (parsed.nfcTagId) {
      const byNfc = await getToolByNfcTag(parsed.nfcTagId);
      if (byNfc) return byNfc;
    }

    if (isValidQRCode(trimmed)) {
      const byQr = await getToolByQR(trimmed);
      if (byQr) return byQr;
    }

    const byNomina = await getToolByNomina(trimmed);
    if (byNomina) return byNomina;

    return getToolBySerialOrId(trimmed);
  };

  const handleScanSubmit = async () => {
    const value = scanInput.trim();
    if (!value) {
      return;
    }

    setScanInput('');
    setLoading(true);
    setMessage('');

    try {
      if (mode === 'return' && lostReturnFlow.active) {
        if (!lostReturnFlow.finderUser) {
          const finder = await fetchUserFromScan(value);
          if (!finder) {
            setMessage('❌ Personal no encontrado. Escanea el QR del personal que encontró la herramienta.');
            setLoading(false);
            return;
          }

          setLostReturnFlow((prev) => ({ ...prev, finderUser: finder }));
          setShowLostAdminModal(true);
          setLostAdminCredential('');
          setLostAdminError('');
          setMessage(`✅ Encontró: ${finder.name}. Falta autorización de admin.`);
          setLoading(false);
          return;
        }

        setMessage('⚠️ Ya se registró el personal que encontró la herramienta. Autoriza con QR admin.');
        setLoading(false);
        return;
      }

      if (!currentUser) {
        if (mode === 'return') {
          const scannedTool = await fetchToolFromScan(value);
          if (scannedTool) {
            const activeLoan = await getActiveLoanByToolId(scannedTool.id);
            if (!activeLoan) {
              setMessage('⚠️ Esta herramienta no tiene préstamo activo.');
              setLoading(false);
              return;
            }

            setCurrentTool({ ...scannedTool, currentLoanId: activeLoan.id });
            setLostReturnFlow({
              active: true,
              loan: activeLoan,
              tool: scannedTool,
              finderUser: null,
            });
            setMessage('⚠️ Herramienta extraviada detectada. Escanea QR del personal que la encontró.');
            setLoading(false);
            return;
          }
        }

        const user = await fetchUserFromScan(value);
        if (!user) {
          setMessage('❌ Usuario no encontrado por QR o nómina');
          setLoading(false);
          return;
        }

        setCurrentUser(user);
        const loans = await refreshActiveLoans(user.nomina);
        setMessage(`✅ Usuario encontrado: ${user.name} (${loans.length} pendiente(s))`);
        setTimeout(() => setMessage(''), 3000);
      } else {
        const tool = await fetchToolFromScan(value);
        if (!tool) {
          setMessage('❌ Herramienta no encontrada');
          setLoading(false);
          return;
        }

        if (tool.status !== TOOL_STATUS.AVAILABLE && mode === 'scan') {
          setMessage(`⚠️ Herramienta no disponible: ${tool.status}`);
          setLoading(false);
          return;
        }

        setCurrentTool(tool);
        setMessage(`✅ Herramienta: ${tool.name}`);

        if (mode === 'scan') {
          await recordLoan(currentUser, tool);
        } else {
          const matchedLoan = activeLoans.find((loan) => loan.toolId === tool.id);
          if (!matchedLoan) {
            setMessage('⚠️ Esta herramienta no está pendiente para este usuario');
            setCurrentTool(null);
            setLoading(false);
            return;
          }

          setCurrentTool({ ...tool, currentLoanId: matchedLoan.id });
          setShowReturnModal(true);
        }
      }
    } catch (error) {
      console.error('Error procesando QR:', error);
      setMessage('❌ Error al procesar');
    } finally {
      setLoading(false);
      qrRef.current?.focus();
    }
  };

  const recordLoan = async (user, tool) => {
    try {
      const loanId = await createLoan({
        userId: user.id || user.firestoreDocId || user.nomina,
        userNomina: user.nomina,
        userName: user.name,
        toolId: tool.id,
        toolNomina: tool.nomina || null,
        toolName: tool.name,
        status: LOAN_STATUS.ACTIVE,
      });

      await updateTool(tool.id, {
        status: TOOL_STATUS.IN_USE,
        currentUser: user.nomina,
        lastUser: user.nomina,
      });

      await logAction('LOAN_CREATED', {
        user: user.name,
        tool: tool.name,
        toolNomina: tool.nomina || 'N/A',
        loanId,
      });

      setSessionLoans((prev) => [...prev, { id: loanId, toolId: tool.id, toolName: tool.name }]);
      await refreshActiveLoans(user.nomina);

      setMessage(`✅ Herramienta agregada: ${tool.name}`);
      setCurrentTool(null);
    } catch (error) {
      console.error('Error registrando préstamo:', error);
      setMessage('❌ Error al registrar préstamo');
    }
  };

  const handleReturn = async () => {
    if (!returnData.condition) {
      setMessage('⚠️ Debes seleccionar el estado de devolución de la herramienta');
      return;
    }

    if (returnData.condition === 'damaged' && !(returnData.damageNotes || '').trim()) {
      setMessage('⚠️ Debes escribir la descripción del daño');
      return;
    }

    try {
      setLoading(true);

      const loanId = currentTool.currentLoanId;
      const isClean = returnData.condition === 'clean';
      const isDamaged = returnData.condition === 'damaged';
      const usageIncidentNotesToSave = isDamaged ? '' : (returnData.usageIncidentNotes || '');
      const notesByCondition = isDamaged
        ? returnData.damageNotes.trim()
        : returnData.condition === 'dirty'
        ? 'Herramienta devuelta no limpia.'
        : '';
      
      await closeLoan(loanId, {
        returnedBy: currentUser.name,
        isClean,
        notes: notesByCondition,
        usageIncidentNotes: usageIncidentNotesToSave,
      });

      const newToolStatus = isDamaged ? TOOL_STATUS.DAMAGED : TOOL_STATUS.AVAILABLE;
      await updateTool(currentTool.id, {
        status: newToolStatus,
        currentUser: null,
      });

      await logAction('LOAN_RETURNED', {
        user: currentUser.name,
        tool: currentTool.name,
        isClean,
        condition: returnData.condition,
        notes: notesByCondition,
        usageIncidentNotes: usageIncidentNotesToSave,
      });

      if ((usageIncidentNotesToSave || '').trim()) {
        await appendToolHistory(currentTool.id, {
          type: 'USAGE_INCIDENT',
          loanId,
          userNomina: currentUser.nomina,
          userName: currentUser.name,
          toolName: currentTool.name,
          notes: usageIncidentNotesToSave.trim(),
        });
      }

      setMessage(`✅ Devolución registrada`);
      setShowReturnModal(false);
      setCurrentTool(null);
      setReturnData({ condition: '', damageNotes: '', usageIncidentNotes: '' });
      await refreshActiveLoans(currentUser.nomina);
    } catch (error) {
      console.error('Error en devolución:', error);
      setMessage('❌ Error al registrar devolución');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmLostReturnByAdmin = async () => {
    if (!lostReturnFlow.active || !lostReturnFlow.loan || !lostReturnFlow.tool || !lostReturnFlow.finderUser) {
      setLostAdminError('❌ Flujo de extravío incompleto. Reinicia la operación.');
      return;
    }

    const admin = await validateAdminCredential(lostAdminCredential);
    if (!admin) {
      setLostAdminError('❌ Credencial de admin inválida. Usa QR o nómina/email del admin.');
      return;
    }

    try {
      setLoading(true);

      await closeLoan(lostReturnFlow.loan.id, {
        returnedBy: lostReturnFlow.finderUser.name,
        isClean: true,
        notes: `Devolución por extravío. Encontrado por ${lostReturnFlow.finderUser.name} (${lostReturnFlow.finderUser.nomina || 'N/A'}). Autorizado por admin ${admin.adminName || admin.adminEmail || admin.adminId}.`,
      });

      await updateTool(lostReturnFlow.tool.id, {
        status: TOOL_STATUS.AVAILABLE,
        currentUser: null,
        lastUser: lostReturnFlow.loan.userNomina || null,
      });

      await appendToolHistory(lostReturnFlow.tool.id, {
        type: 'LOST_TOOL_RETURN',
        loanId: lostReturnFlow.loan.id,
        toolName: lostReturnFlow.tool.name,
        borrowerNomina: lostReturnFlow.loan.userNomina || null,
        borrowerName: lostReturnFlow.loan.userName || null,
        finderNomina: lostReturnFlow.finderUser.nomina || null,
        finderName: lostReturnFlow.finderUser.name,
        authorizedBy: admin.adminName || admin.adminEmail || admin.adminId,
        notes: 'Herramienta devuelta como extraviada por tercero con autorización de administrador.',
      });

      await logAction('LOST_TOOL_RETURNED', {
        user: lostReturnFlow.finderUser.name,
        tool: lostReturnFlow.tool.name,
        borrower: lostReturnFlow.loan.userName || 'N/A',
        authorizedBy: admin.adminName || admin.adminEmail || admin.adminId,
        loanId: lostReturnFlow.loan.id,
      });

      setShowLostAdminModal(false);
      setLostAdminCredential('');
      setLostAdminError('');
      setLostReturnFlow({ active: false, loan: null, tool: null, finderUser: null });
      setCurrentTool(null);
      setMessage('✅ Devolución por extravío registrada con autorización de admin.');
    } catch (error) {
      console.error('Error en devolución por extravío:', error);
      setLostAdminError('❌ No se pudo registrar la devolución por extravío.');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setMode('scan');
    setScanInput('');
    setCurrentUser(null);
    setCurrentTool(null);
    setActiveLoans([]);
    setSessionLoans([]);
    setLostReturnFlow({ active: false, loan: null, tool: null, finderUser: null });
    setShowLostAdminModal(false);
    setLostAdminCredential('');
    setLostAdminError('');
    setReturnData({ condition: '', damageNotes: '', usageIncidentNotes: '' });
    setMessage('');
  };

  const completeOperation = () => {
    resetForm();
    setMessage('✅ Operación completada');
  };

  const openRemoveLoanAuth = (loan) => {
    setPendingRemovalLoan(loan);
    setAdminCredential('');
    setAdminAuthError('');
    setShowAdminConfirmModal(true);
  };

  const removeLoanFromSession = async () => {
    if (!pendingRemovalLoan) return;

      const admin = await validateAdminCredential(adminCredential);
    if (!admin) {
      setAdminAuthError('❌ Credencial de admin inválida. Usa QR o nómina/email del admin.');
      return;
    }

    try {
      setLoading(true);

      await updateLoan(pendingRemovalLoan.id, {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledBy: admin.adminName || admin.adminEmail || admin.adminId,
        cancelReason: 'Cancelación manual durante operación',
      });

      await updateTool(pendingRemovalLoan.toolId, {
        status: TOOL_STATUS.AVAILABLE,
        currentUser: null,
      });

      await logAction('LOAN_CANCELLED', {
        user: currentUser?.name || 'N/A',
        tool: pendingRemovalLoan.toolName,
        loanId: pendingRemovalLoan.id,
        authorizedBy: admin.adminName || admin.adminEmail || admin.adminId,
      });

      setSessionLoans((prev) => prev.filter((loan) => loan.id !== pendingRemovalLoan.id));
      if (currentUser?.nomina) {
        await refreshActiveLoans(currentUser.nomina);
      }

      setShowAdminConfirmModal(false);
      setPendingRemovalLoan(null);
      setAdminCredential('');
      setAdminAuthError('');
      setMessage(`✅ Herramienta removida por autorización de admin`);
    } catch (error) {
      console.error('Error cancelando préstamo en sesión:', error);
      setAdminAuthError('❌ No se pudo remover la herramienta. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const cancelOperation = async () => {
    if (sessionLoans.length === 0) {
      resetForm();
      setMessage('✅ Operación cancelada');
      return;
    }

    setMessage('⚠️ Remueve las herramientas con la X (requiere admin) antes de cancelar la operación.');
  };

  return (
    <div className="loans-management">
      <h1 className="page-title">Préstamos y Devoluciones</h1>

      {/* SELECTOR DE MODO */}
      <div className="mode-selector">
        <button
          className={`mode-button ${mode === 'scan' ? 'active' : ''}`}
          onClick={() => setMode('scan')}
        >
          📤 Salida de Herramienta
        </button>
        <button
          className={`mode-button ${mode === 'return' ? 'active' : ''}`}
          onClick={() => setMode('return')}
        >
          📥 Devolución de Herramienta
        </button>
      </div>

      {/* ÁREA DE ESCANEO */}
      <div className="scan-container">
        <div className="scan-card">
          <h2 className="scan-title">
            {mode === 'return' && lostReturnFlow.active && !lostReturnFlow.finderUser
              ? '2️⃣ Escanea QR del personal que encontró la herramienta'
              : mode === 'return' && lostReturnFlow.active && lostReturnFlow.finderUser
              ? '3️⃣ Autoriza devolución por extravío con QR admin'
              : !currentUser
              ? '1️⃣ Escanea QR o escribe nómina'
              : !currentTool
              ? '2️⃣ Escanea herramienta para agregar a la lista'
              : 'Procesando...'}
          </h2>

          <div className="scan-input-row">
            <input
              ref={qrRef}
              type="text"
              className="qr-input"
              placeholder="Escanea QR o escribe nómina y presiona Enter"
              value={scanInput}
              onChange={e => setScanInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleScanSubmit();
                }
              }}
              disabled={loading}
              autoFocus
            />
            <button
              className="btn btn-primary"
              onClick={handleScanSubmit}
              disabled={loading || !scanInput.trim()}
              type="button"
            >
              Leer
            </button>
          </div>

          {currentUser && (
            <div className="user-preview">
              <div className="preview-badge">🆔 Usuario</div>
              <div className="preview-content">
                <strong>{currentUser.name}</strong>
                <small>{currentUser.nomina}</small>
                <small>Equipo: {currentUser.departmentName || 'Sin equipo'}</small>
                <small>Registro: {currentUser.joinDate || 'N/A'}</small>
                <small>Pendientes: {activeLoans.length}</small>
              </div>
              <div className="user-preview-photo">
                {currentUser.profilePhoto ? (
                  <img src={currentUser.profilePhoto} alt="Perfil" className="user-photo" />
                ) : (
                  <div className="user-photo-placeholder">👤</div>
                )}
              </div>
            </div>
          )}

          {mode === 'return' && lostReturnFlow.active && (
            <div className="pending-loans-box session-box">
              <h3>⚠️ Devolución por extravío</h3>
              <ul>
                <li>Herramienta: {lostReturnFlow.tool?.name || 'N/A'}</li>
                <li>Préstamo original: {lostReturnFlow.loan?.userName || 'N/A'} ({lostReturnFlow.loan?.userNomina || 'N/A'})</li>
                <li>Encontró: {lostReturnFlow.finderUser ? `${lostReturnFlow.finderUser.name} (${lostReturnFlow.finderUser.nomina || 'N/A'})` : 'Pendiente de escanear'}</li>
              </ul>
            </div>
          )}

          {currentUser && activeLoans.length > 0 && (
            <div className="pending-loans-box">
              <h3>📋 Herramientas pendientes por devolver</h3>
              <ul>
                {activeLoans.map((loan) => (
                  <li key={loan.id}>{loan.toolName}</li>
                ))}
              </ul>
            </div>
          )}

          {currentUser && sessionLoans.length > 0 && mode === 'scan' && (
            <div className="pending-loans-box session-box">
              <h3>✅ Herramientas agregadas en esta sesión</h3>
              <ul>
                {sessionLoans.map((loan) => (
                  <li key={loan.id} className="session-loan-item">
                    <span>{loan.toolName}</span>
                    <button
                      type="button"
                      className="remove-loan-btn"
                      onClick={() => openRemoveLoanAuth(loan)}
                      title="Quitar herramienta (requiere admin)"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {currentTool && (
            <div className="tool-preview">
              <div className="preview-badge">🔧 Herramienta</div>
              <div className="preview-content">
                <strong>{currentTool.name}</strong>
                <small>{currentTool.id}</small>
              </div>
            </div>
          )}

          {message && (
            <div className={`message-box ${message.includes('❌') ? 'error' : 'success'}`}>
              {message}
            </div>
          )}

          {currentUser && (
            <div className="action-buttons">
              {mode === 'return' && currentTool && (
                <button
                  className="btn btn-success"
                  onClick={() => setShowReturnModal(true)}
                  disabled={loading}
                >
                  ✅ Registrar Devolución
                </button>
              )}
              <button className="btn btn-success" onClick={completeOperation}>
                ✅ Completo
              </button>
              <button className="btn btn-secondary" onClick={cancelOperation}>
                ❌ Cancelar operación
              </button>
            </div>
          )}
        </div>
      </div>

      {/* MODAL AUTORIZACIÓN ADMIN PARA REMOVER HERRAMIENTA */}
      {showAdminConfirmModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">Autorización de Administrador</div>
            <div className="modal-body">
              <p>
                Para quitar <strong>{pendingRemovalLoan?.toolName}</strong> se requiere QR o nómina/email de admin.
              </p>
              <input
                type="text"
                className="input-field"
                placeholder="Escanea QR admin o escribe nómina/email"
                value={adminCredential}
                onChange={(e) => setAdminCredential(e.target.value)}
              />
              {adminAuthError && <div className="message-box error">{adminAuthError}</div>}
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setShowAdminConfirmModal(false);
                  setPendingRemovalLoan(null);
                  setAdminCredential('');
                  setAdminAuthError('');
                }}
              >
                Cancelar
              </button>
              <button
                className="btn btn-danger"
                onClick={removeLoanFromSession}
                disabled={loading || !adminCredential.trim()}
              >
                {loading ? 'Verificando...' : 'Quitar herramienta'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE DEVOLUCIÓN */}
      {showReturnModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              Confirmar Devolución
            </div>

            <div className="modal-body">
              <div className="tool-info">
                <p><strong>Herramienta:</strong> {currentTool?.name}</p>
                <p><strong>Usuario:</strong> {currentUser?.name}</p>
              </div>

              <div className="return-options">
                <h3>Selecciona el estado de la herramienta</h3>
                <div className="option-buttons">
                  <button
                    className={`option-btn ${returnData.condition === 'clean' ? 'selected' : ''}`}
                    onClick={() => setReturnData({ ...returnData, condition: 'clean', damageNotes: '' })}
                  >
                    ✅ Sí, está limpia
                  </button>
                  <button
                    className={`option-btn ${returnData.condition === 'dirty' ? 'selected' : ''}`}
                    onClick={() => setReturnData({ ...returnData, condition: 'dirty', damageNotes: '' })}
                  >
                    🧽 No, está sucia
                  </button>
                  <button
                    className={`option-btn ${returnData.condition === 'damaged' ? 'selected' : ''}`}
                    onClick={() => setReturnData({ ...returnData, condition: 'damaged', usageIncidentNotes: '' })}
                  >
                    ❌ Se dañó
                  </button>
                </div>
              </div>

              {returnData.condition === 'damaged' && (
                <div className="input-group">
                  <label className="input-label">Descripción del daño (obligatorio):</label>
                  <textarea
                    className="input-field"
                    placeholder="Describe el daño o novedad..."
                    value={returnData.damageNotes}
                    onChange={e => setReturnData({ ...returnData, damageNotes: e.target.value })}
                    rows="3"
                    required
                  />
                </div>
              )}

              {returnData.condition !== 'damaged' && (
                <div className="input-group">
                  <label className="input-label">Novedades en el uso (opcional):</label>
                  <textarea
                    className="input-field"
                    placeholder="Si hubo alguna novedad durante el uso, escríbela aquí para guardarla en el historial de la herramienta..."
                    value={returnData.usageIncidentNotes}
                    onChange={e => setReturnData({ ...returnData, usageIncidentNotes: e.target.value })}
                    rows="3"
                  />
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setShowReturnModal(false)}
              >
                Cancelar
              </button>
              <button
                className="btn btn-success"
                onClick={handleReturn}
                disabled={loading || !returnData.condition || (returnData.condition === 'damaged' && !returnData.damageNotes.trim())}
              >
                {loading ? 'Procesando...' : 'Confirmar Devolución'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ADMIN PARA DEVOLUCIÓN POR EXTRAVÍO */}
      {showLostAdminModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">Autorización Admin - Herramienta Extraviada</div>
            <div className="modal-body">
              <p>
                Para devolver <strong>{lostReturnFlow.tool?.name || 'herramienta'}</strong> como extraviada,
                se requiere QR o nómina/email de administrador.
              </p>
              <p>
                Encontró: <strong>{lostReturnFlow.finderUser?.name || 'Pendiente'}</strong>
              </p>
              <input
                type="text"
                className="input-field"
                placeholder="Escanea QR admin o escribe nómina/email"
                value={lostAdminCredential}
                onChange={(e) => setLostAdminCredential(e.target.value)}
              />
              {lostAdminError && <div className="message-box error">{lostAdminError}</div>}
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setShowLostAdminModal(false);
                  setLostAdminCredential('');
                  setLostAdminError('');
                }}
              >
                Cancelar
              </button>
              <button
                className="btn btn-success"
                onClick={handleConfirmLostReturnByAdmin}
                disabled={loading || !lostAdminCredential.trim()}
              >
                {loading ? 'Verificando...' : 'Autorizar y devolver'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default LoansManagement;
