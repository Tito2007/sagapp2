import React, { useState, useEffect } from 'react';
import { addDoc, collection } from 'firebase/firestore';
import { db, ensureAuthenticated, getAllAdminUsers, deleteAdminUser, purgeOperationalData, createAuthAccount } from '../../services/firebaseService';
import { generateAndRegisterQR } from '../../services/qrCodeService';
import { sendWelcomeMessage } from '../../services/messagingService';
import { uploadCarnetImageAndGetUrl } from '../../services/carnetMediaService';
import html2canvas from 'html2canvas';
import './AdminPanel.css';

const SUPREME_ADMIN_EMAIL = (process.env.REACT_APP_SUPREME_ADMIN_EMAIL || '').trim().toLowerCase();
const CLEANUP_CONFIRMATION_PHRASE = 'LIMPIAR HISTORIAL';

const ADMIN_ROLES = [
  { id: 'admin', label: 'Administrador (Acceso Total)', icon: '🔐' },
  { id: 'operator', label: 'Operador (Acceso Limitado)', icon: '👤' },
];

function AdminPanel({ currentUser }) {
  const [admins, setAdmins] = useState(() => {
    const saved = localStorage.getItem('adminsUsers');
    return saved ? JSON.parse(saved) : [];
  });

  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'operator',
  });
  const [showQRModal, setShowQRModal] = useState(false);
  const [generatedUser, setGeneratedUser] = useState(null);
  const [message, setMessage] = useState('');
  const [selectedAdminForQR, setSelectedAdminForQR] = useState(null);
  const [isPurgingOperationalData, setIsPurgingOperationalData] = useState(false);
  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [cleanupPhraseInput, setCleanupPhraseInput] = useState('');

  // Cargar admins/operadores desde Firestore; fallback local si no hay red.
  useEffect(() => {
    const loadAdmins = async () => {
      try {
        await ensureAuthenticated();
        const cloudAdmins = await getAllAdminUsers();
        if (cloudAdmins.length > 0) {
          setAdmins(cloudAdmins);
          localStorage.setItem('adminsUsers', JSON.stringify(cloudAdmins));
          return;
        }
      } catch (error) {
        console.warn('No se pudieron cargar usuarios desde Firestore, usando caché local.', error);
      }

      const saved = localStorage.getItem('adminsUsers');
      if (saved) {
        setAdmins(JSON.parse(saved));
      }
    };

    loadAdmins();
  }, []);

  const handleAddUser = async (e) => {
    e.preventDefault();

    if (!formData.name || !formData.email || !formData.password || !formData.phone) {
      setMessage('⚠️ Por favor completa todos los campos');
      return;
    }

    if (formData.password.length < 6) {
      setMessage('⚠️ La contraseña debe tener al menos 6 caracteres');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email.trim())) {
      setMessage('⚠️ Introduce un email válido');
      return;
    }

    // Validar email único
    const emailExists = admins.some((a) => a.email === formData.email);
    if (emailExists) {
      setMessage('❌ Este email ya está registrado');
      return;
    }

    try {
      await ensureAuthenticated();


      // Crear nómina única para admin
      const adminNomina = `ADMIN-${String(admins.filter(a => a.role === 'admin').length + 1).padStart(4, '0')}`;
      const adminId = adminNomina;

      const newUser = {
        id: adminId,
        nomina: adminNomina,
        name: formData.name,
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone,
        password: formData.password, // En producción, usar hash
        role: formData.role,
        createdAt: new Date().toISOString(),
        createdBy: currentUser.name,
      };

      // Si es admin, generar QR permanente en la nube con la nómina
      if (formData.role === 'admin') {
        const qrResult = await generateAndRegisterQR('admin', adminNomina, {
          nombre: newUser.name,
          nomina: adminNomina,
          email: newUser.email,
          role: 'admin',
        });

        newUser.qrId = qrResult.qrId;
        newUser.qrCode = qrResult.qrCode;
      }

      const authResult = await createAuthAccount(newUser.email, newUser.password);
      newUser.hasAuthAccount = !authResult.error || authResult.error === 'already-exists';
      if (authResult.error && authResult.error !== 'already-exists' && authResult.error !== 'auth-not-configured') {
        console.warn('Firebase Auth:', authResult.error);
      }

      const createdRef = await addDoc(collection(db, 'admins'), {
        ...newUser,
        updatedAt: new Date(),
      });

      newUser.docId = createdRef.id;
      newUser.firestoreDocId = createdRef.id;

      let carnetMediaUrl = null;
      try {
        carnetMediaUrl = await uploadCarnetImageAndGetUrl({
          name: newUser.name,
          nomina: newUser.nomina,
          role: newUser.role,
          departmentName: 'Administracion',
          qrCode: newUser.qrCode,
        });
      } catch (mediaError) {
        console.warn('No se pudo subir imagen de carnet para admin/operator:', mediaError);
      }

      const welcomeResult = await sendWelcomeMessage({
        userType: formData.role === 'admin' ? 'admin' : 'operator',
        name: newUser.name,
        phone: newUser.phone,
        nomina: newUser.nomina,
        role: newUser.role,
        qrId: newUser.qrId || newUser.nomina,
        mediaUrl: carnetMediaUrl,
      });

      const updatedAdmins = [...admins, newUser];
      setAdmins(updatedAdmins);
      localStorage.setItem('adminsUsers', JSON.stringify(updatedAdmins));

      setGeneratedUser(newUser);
      setShowQRModal(true);
      setFormData({ name: '', email: '', phone: '', password: '', role: 'operator' });
      const welcomeLegend = welcomeResult.sent
        ? ' Mensaje de bienvenida enviado.'
        : ' Mensaje de bienvenida omitido (revisa celular/webhook).';
      const authLegend = !newUser.hasAuthAccount
        ? ' (Inicio de sesión por Firestore. Para Firebase Auth: habilita Email/Password en Firebase Console.)'
        : '';
      setMessage(`✅ Usuario creado correctamente${newUser.qrId ? `\nQR Permanente: ${newUser.qrId}` : ''}${welcomeLegend}${authLegend}`);
    } catch (error) {
      console.error('❌ Error creando usuario:', error);
      setMessage('❌ Error creando el usuario. Ver consola.');
    }
  };

  const downloadAdminQR = async () => {
    try {
      if (selectedAdminForQR?.qrCode) {
        const qrElement = document.querySelector('.admin-qr-display');
        if (!qrElement) return;

        const bgColor = getComputedStyle(document.documentElement).getPropertyValue('--bg-card').trim() || '#ffffff';
        const canvas = await html2canvas(qrElement, {
          scale: 2,
          backgroundColor: bgColor,
          padding: 10,
          useCORS: true,
          allowTaint: true,
        });

        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `admin_qr_${selectedAdminForQR.email.split('@')[0]}.png`;
          link.click();
          URL.revokeObjectURL(url);
        });
      }
    } catch (error) {
      console.error('Error descargando QR:', error);
    }
  };

  const deleteUser = async (userToDelete) => {
    const currentEmail = (currentUser?.email || '').toLowerCase();
    const targetEmail = (userToDelete?.email || '').toLowerCase();
    const isSupreme = currentEmail === SUPREME_ADMIN_EMAIL;
    const isSelfDelete = currentEmail && currentEmail === targetEmail;

    if (!isSupreme && userToDelete?.role === 'admin') {
      setMessage('⛔ Solo el supremo puede eliminar cuentas admin.');
      return;
    }

    if (!isSupreme && isSelfDelete) {
      setMessage('⛔ No puedes auto eliminarte. Solo el supremo puede hacerlo.');
      return;
    }

    const confirmDelete = window.confirm(
      '⚠️ ¿Estás seguro de que deseas eliminar este usuario? Esta acción no se puede deshacer.'
    );

    if (confirmDelete) {
      try {
        await ensureAuthenticated();
        await deleteAdminUser(userToDelete);

        const updatedAdmins = admins.filter((a) => {
          const sameDoc = (a.docId || a.firestoreDocId) && (a.docId || a.firestoreDocId) === (userToDelete.docId || userToDelete.firestoreDocId);
          const sameEmail = (a.email || '').toLowerCase() === targetEmail;
          const sameId = a.id === userToDelete.id;
          return !(sameDoc || sameEmail || sameId);
        });

        setAdmins(updatedAdmins);
        localStorage.setItem('adminsUsers', JSON.stringify(updatedAdmins));
        setMessage('✅ Usuario eliminado correctamente en nube y local.');
      } catch (error) {
        console.error('❌ Error eliminando usuario:', error);
        setMessage('❌ No se pudo eliminar el usuario. Ver consola.');
      }
    }
  };

  const handlePurgeOperationalData = async () => {
    if (currentUser?.role !== 'admin') {
      setMessage('⛔ Esta acción es solo para administradores.');
      return;
    }

    setCleanupPhraseInput('');
    setShowCleanupModal(true);
  };

  const confirmPurgeOperationalData = async () => {
    if (cleanupPhraseInput.trim().toUpperCase() !== CLEANUP_CONFIRMATION_PHRASE) {
      setMessage('ℹ️ Limpieza cancelada: frase de confirmación inválida.');
      return;
    }

    try {
      setIsPurgingOperationalData(true);
      setShowCleanupModal(false);
      const result = await purgeOperationalData();

      const details = Object.entries(result.deletedByCollection)
        .map(([collectionName, count]) => `${collectionName}: ${count}`)
        .join(' | ');

      const blockedDetails = Object.entries(result.blockedCollections || {})
        .map(([collectionName, code]) => `${collectionName} (${code})`)
        .join(' | ');

      const blockedText = blockedDetails
        ? ` Colecciones bloqueadas por reglas: ${blockedDetails}.`
        : '';

      setMessage(
        `✅ Limpieza completada. Registros eliminados: ${result.totalDeleted}. ${details || 'Sin datos para eliminar.'}${blockedText}`
      );
    } catch (error) {
      console.error('❌ Error limpiando historial operativo:', error);
      setMessage('❌ No se pudo completar la limpieza del historial. Revisa consola.');
    } finally {
      setIsPurgingOperationalData(false);
    }
  };

  return (
    <div className="admin-panel">
      <div className="admin-header">
        <h1>🔐 Panel de Administración</h1>
        <p>Gestión de usuarios con acceso administrativo</p>
      </div>

      {message && <div className={`admin-message ${message.includes('❌') ? 'error' : 'success'}`}>{message}</div>}

      {/* BOTÓN CREAR USUARIO */}
      <div className="admin-actions">
        <button
          className="btn btn-primary admin-btn-primary"
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? '❌ Cancelar' : '➕ Crear Usuario'}
        </button>
        <button
          className="btn btn-danger admin-btn-danger"
          onClick={handlePurgeOperationalData}
          disabled={isPurgingOperationalData}
        >
          {isPurgingOperationalData ? '⏳ Limpiando...' : '🧹 Limpiar Todo (Historial)'}
        </button>
      </div>

      <div className="admin-warning-box">
        Esta limpieza elimina datos operativos (prestamos, logs, escaneos QR y actionLogs), pero conserva usuarios y herramientas.
      </div>



      {/* FORMULARIO */}
      {showForm && (
        <div className="admin-form-card">
          <h2>Crear Nuevo Usuario</h2>
          <form onSubmit={handleAddUser}>
            <div className="form-grid-admin">
              <div className="form-group">
                <label>Nombre Completo *</label>
                <input
                  type="text"
                  placeholder="Ej: Juan Pérez"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <label>Email *</label>
                <input
                  type="email"
                  placeholder="Ej: juan@saloon.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <label>Celular *</label>
                <input
                  type="tel"
                  placeholder="Ej: 3001234567"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <label>Contraseña *</label>
                <input
                  type="password"
                  placeholder="Ej: Segura123!"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="form-input"
                />
              </div>

              <div className="form-group">
                <label>Rol de Usuario *</label>
                <select
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                  className="form-input"
                >
                  {ADMIN_ROLES.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.icon} {role.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {formData.role === 'admin' && (
              <div className="admin-info-box">
                <p>
                  ⚠️ Se generará un <strong>QR único y permanente</strong> para este administrador. Este
                  código será necesario para realizar operaciones críticas.
                </p>
              </div>
            )}

            <button type="submit" className="btn btn-success">
              ✅ Crear Usuario
            </button>
          </form>
        </div>
      )}

      {/* LISTA DE USUARIOS (oculta al usuario supremo de la vista) */}
      {(() => {
        const visibleAdmins = admins.filter((u) => (u.email || '').toLowerCase() !== SUPREME_ADMIN_EMAIL.toLowerCase());
        return (
      <div className="admin-users-section">
        <h2>Usuarios Registrados ({visibleAdmins.length})</h2>

        {visibleAdmins.length === 0 ? (
          <div className="empty-state">
            <p>📭 No hay usuarios registrados aún</p>
          </div>
        ) : (
          <div className="admin-users-grid">
            {visibleAdmins.map((user) => (
              <div key={user.id} className={`admin-user-card ${user.role === 'admin' ? 'admin-role' : 'operator-role'}`}>
                <div className="user-card-header">
                  <span className="user-role-badge">{user.role === 'admin' ? '🔐 ADMIN' : '👤 OPERADOR'}</span>
                  <span className="user-created">
                    Creado: {new Date(user.createdAt).toLocaleDateString('es-ES')}
                  </span>
                </div>

                <div className="user-card-content">
                  <div className="user-field">
                    <label>Nombre:</label>
                    <span>{user.name}</span>
                  </div>
                  <div className="user-field">
                    <label>Nómina:</label>
                    <span className="nomina-text">{user.nomina || user.id}</span>
                  </div>
                  <div className="user-field">
                    <label>Email:</label>
                    <span className="email-text">{user.email}</span>
                  </div>
                  <div className="user-field">
                    <label>Celular:</label>
                    <span>{user.phone || 'N/A'}</span>
                  </div>
                  <div className="user-field">
                    <label>Contraseña:</label>
                    <span className="password-text">{'•'.repeat((user.password || '').length)}</span>
                  </div>
                </div>

                <div className="user-card-actions">
                  {user.role === 'admin' && user.qrCode && (
                    <button
                      className="btn btn-small btn-info"
                      onClick={() => setSelectedAdminForQR(user)}
                    >
                      📱 Ver QR
                    </button>
                  )}
                  <button
                    className="btn btn-small btn-danger"
                    onClick={() => deleteUser(user)}
                  >
                    🗑️ Eliminar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
        );
      })()}

      {/* MODAL QR GENERADO */}
      {showQRModal && generatedUser && (
        <div className="modal-overlay" onClick={() => setShowQRModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowQRModal(false)}>
              ✕
            </button>

            <div className="modal-content modal-qr-generated">
              <h2>✅ Usuario Creado Exitosamente</h2>

              {generatedUser.role === 'admin' && (
                <>
                  <p className="success-message">
                    Se ha creado un <strong>Administrador</strong> con acceso total. Su QR de
                    autenticación se ha generado automáticamente.
                  </p>

                  <div className="qr-generated-box">
                    <h3>📱 QR de Autenticación</h3>
                    <p className="qr-info-text">
                      Este código QR identifica al administrador de forma única y permanente.
                      Guárdalo en un lugar seguro.
                    </p>
                    <div className="qr-code-display">
                      {generatedUser.qrCode && (
                        <img src={generatedUser.qrCode} alt="Admin QR" className="qr-code-image" />
                      )}
                    </div>
                  </div>
                </>
              )}

              {generatedUser.role === 'operator' && (
                <p className="success-message">
                  Se ha creado un <strong>Operador</strong> con acceso limitado. Este usuario no
                  puede realizar operaciones críticas sin autenticación de un administrador.
                </p>
              )}

              <div className="user-credentials-box">
                <h3>📋 Credenciales del Usuario</h3>
                <div className="credential-field">
                  <label>Email:</label>
                  <code>{generatedUser.email}</code>
                </div>
                <div className="credential-field">
                  <label>Contraseña:</label>
                  <code>{generatedUser.password}</code>
                </div>
                <p className="credentials-warning">
                  ⚠️ Guarda estas credenciales en un lugar seguro. No podrás recuperarlas después.
                </p>
              </div>

              <div className="modal-actions">
                <button className="btn btn-primary" onClick={() => setShowQRModal(false)}>
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL VER QR DE ADMIN */}
      {selectedAdminForQR && (
        <div className="modal-overlay" onClick={() => setSelectedAdminForQR(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedAdminForQR(null)}>
              ✕
            </button>

            <div className="modal-content">
              <h2>🔐 QR del Administrador</h2>
              <p className="modal-subtitle">{selectedAdminForQR.name}</p>

              <div className="admin-qr-display">
                <div className="admin-qr-card">
                  <div className="admin-qr-header">
                    <span className="admin-qr-title">IDENTIFICACIÓN DE ADMINISTRADOR</span>
                  </div>
                  <div className="admin-qr-content">
                    <div className="admin-qr-code">
                      {selectedAdminForQR.qrCode && (
                        <img src={selectedAdminForQR.qrCode} alt="Admin QR" />
                      )}
                    </div>
                    <div className="admin-qr-info">
                      <p>
                        <strong>Nombre:</strong> {selectedAdminForQR.name}
                      </p>
                      <p>
                        <strong>Email:</strong> {selectedAdminForQR.email}
                      </p>
                      <p>
                        <strong>Rol:</strong> Administrador
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="modal-actions">
                <button className="btn btn-primary" onClick={downloadAdminQR}>
                  ⬇️ Descargar QR
                </button>
                <button className="btn btn-secondary" onClick={() => setSelectedAdminForQR(null)}>
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR LIMPIEZA */}
      {showCleanupModal && (
        <div className="modal-overlay" onClick={() => setShowCleanupModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowCleanupModal(false)}>
              ✕
            </button>

            <div className="modal-content">
              <h2>⚠️ Confirmar Limpieza Operativa</h2>
              <p className="cleanup-confirmation-text">
                Se eliminarán <strong>prestamos</strong>, <strong>logs</strong>, <strong>escaneos QR</strong> y <strong>actionLogs</strong>.
                <br />
                <strong>No</strong> se eliminarán usuarios ni herramientas.
              </p>

              <div className="cleanup-confirmation-box">
                <label htmlFor="cleanupPhraseInput">
                  Escribe <strong>{CLEANUP_CONFIRMATION_PHRASE}</strong> para confirmar:
                </label>
                <input
                  id="cleanupPhraseInput"
                  type="text"
                  value={cleanupPhraseInput}
                  onChange={(e) => setCleanupPhraseInput(e.target.value)}
                  className="form-input"
                  placeholder={CLEANUP_CONFIRMATION_PHRASE}
                  autoFocus
                />
              </div>

              <div className="modal-actions">
                <button className="btn btn-secondary" onClick={() => setShowCleanupModal(false)}>
                  Cancelar
                </button>
                <button
                  className="btn btn-danger"
                  onClick={confirmPurgeOperationalData}
                  disabled={isPurgingOperationalData}
                >
                  {isPurgingOperationalData ? '⏳ Limpiando...' : '🧹 Confirmar Limpieza'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminPanel;
