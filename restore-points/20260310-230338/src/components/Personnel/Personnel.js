import React, { useState, useEffect } from 'react';
import { getDocs, collection, addDoc, deleteDoc, doc, query, where } from 'firebase/firestore';
import { db } from '../../services/firebaseService';
import { generateAndRegisterQR } from '../../services/qrCodeService';
import { useAdminAuth } from '../../hooks/useAdminAuth';
import QRCode from 'qrcode';
import html2canvas from 'html2canvas';
import AdminAuthModal from '../AdminPanel/AdminAuthModal';
import { sendWelcomeMessage } from '../../services/messagingService';
import { uploadCarnetImageAndGetUrl } from '../../services/carnetMediaService';
import './Personnel.css';

const SUPREME_ADMIN_EMAIL = 'mathew45o7.jw.craft@gmail.com';

// Lista de equipos/departamentos disponibles
const DEPARTMENTS = [
  { id: 'limpieza', name: 'Limpieza', prefix: 'LIM' },
  { id: 'electricidad', name: 'Electricidad', prefix: 'ELE' },
  { id: 'plomeria', name: 'Plomería', prefix: 'PLO' },
  { id: 'carpinteria', name: 'Carpintería', prefix: 'CAR' },
  { id: 'pintura', name: 'Pintura', prefix: 'PIN' },
  { id: 'mantenimiento', name: 'Mantenimiento General', prefix: 'MAN' },
];

const normalizeEcuadorPhone = (rawPhone) => {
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

function Personnel({ currentUser }) {
  const { showAuthModal, setShowAuthModal, requestAdminAuth, verifyAdminQR } = useAdminAuth();
  const isAdmin = currentUser?.role === 'admin';
  const isSupreme = (currentUser?.email || '').toLowerCase() === SUPREME_ADMIN_EMAIL;
  const [personnel, setPersonnel] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [activityFilter, setActivityFilter] = useState('all'); // all, 4weeks, 6months, 1year
  const [selectedForDelete, setSelectedForDelete] = useState(new Set());
  const [sendingWelcomeIds, setSendingWelcomeIds] = useState(new Set());
  const [profilePhotoFile, setProfilePhotoFile] = useState(null);
  const [generatedQR, setGeneratedQR] = useState({
    dataUrl: null,
    employeeId: null,
    employeeName: null,
  });
  const [formData, setFormData] = useState({
    name: '',
    nomina: '',
    email: '',
    phone: '',
    department: 'limpieza',
  });

  const generateNomina = (department) => {
    // Encontrar el departamento correspondiente
    const dept = DEPARTMENTS.find(d => d.id === department);
    const prefix = dept ? dept.prefix : 'EMP';
    
    // Contar cuántos trabajadores hay en este departamento
    const departmentCount = personnel.filter(p => p.department === department).length;
    const nextNumber = String(departmentCount + 1).padStart(4, '0');
    
    return `${prefix}-${nextNumber}`;
  };

  const resetForm = () => {
    setFormData({
      name: '',
      nomina: generateNomina('limpieza'),
      email: '',
      phone: '',
      department: 'limpieza',
    });
  };

  const calculateWorkDuration = (joinDate) => {
    const join = new Date(joinDate);
    const today = new Date();
    const months = (today.getFullYear() - join.getFullYear()) * 12 + (today.getMonth() - join.getMonth());
    
    if (months < 1) return '< 1 mes';
    if (months < 12) return `${months} mes${months > 1 ? 'es' : ''}`;
    
    const years = Math.floor(months / 12);
    const remainingMonths = months % 12;
    if (remainingMonths === 0) return `${years} año${years > 1 ? 's' : ''}`;
    return `${years}a ${remainingMonths}m`;
  };

  const isWithinActivityFilter = (lastActivityDate) => {
    if (!lastActivityDate) return true;
    
    const lastActivity = new Date(lastActivityDate);
    const today = new Date();
    const daysAgo = Math.floor((today - lastActivity) / (1000 * 60 * 60 * 24));
    
    switch (activityFilter) {
      case '4weeks':
        return daysAgo <= 28;
      case '6months':
        return daysAgo <= 180;
      case '1year':
        return daysAgo <= 365;
      default:
        return true;
    }
  };

  const handleOpenEditModal = (employee) => {
    setEditingEmployee(employee);
    setShowEditModal(true);
    setProfilePhotoFile(null);
  };

  const handleProfilePhotoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setProfilePhotoFile(file);
    }
  };

  const handleSaveEmployeeChanges = () => {
    if (!editingEmployee.profilePhoto) {
      alert('La foto de perfil es obligatoria');
      return;
    }

    // Actualizar el empleado
    setPersonnel(personnel.map(p => 
      p.id === editingEmployee.id ? editingEmployee : p
    ));

    setShowEditModal(false);
    setEditingEmployee(null);
  };

  const deleteEmployeeFromFirestore = async (employee) => {
    if (!employee) {
      return false;
    }

    if (employee.firestoreDocId || employee.docId) {
      await deleteDoc(doc(db, 'empleados', employee.firestoreDocId || employee.docId));
      return true;
    }

    const byNomina = query(collection(db, 'empleados'), where('id', '==', employee.id));
    const matches = await getDocs(byNomina);
    if (!matches.empty) {
      await Promise.all(matches.docs.map((employeeDoc) => deleteDoc(doc(db, 'empleados', employeeDoc.id))));
      return true;
    }

    return false;
  };

  const executeDeleteSelected = async (authorizedBy = null) => {
    try {
      const employeesToDelete = personnel.filter((p) => selectedForDelete.has(p.id));
      await Promise.all(employeesToDelete.map((employee) => deleteEmployeeFromFirestore(employee)));

      setPersonnel((prev) => prev.filter((p) => !selectedForDelete.has(p.id)));
      setSelectedForDelete(new Set());

      if (authorizedBy) {
        console.log(`✅ Eliminación autorizada por administrador: ${authorizedBy}`);
      }
    } catch (error) {
      console.error('Error eliminando personal:', error);
      alert('No se pudo eliminar en la base de datos. Intenta de nuevo.');
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedForDelete.size === 0) {
      alert('Selecciona al menos un trabajador para eliminar');
      return;
    }

    const confirmed = window.confirm(`¿Estás seguro de que quieres eliminar ${selectedForDelete.size} trabajador(es)?`);
    if (!confirmed) {
      return;
    }

    if (currentUser?.role === 'operator') {
      requestAdminAuth(
        async (adminData) => {
          await executeDeleteSelected(adminData?.adminName || 'Admin');
        },
        `Eliminar ${selectedForDelete.size} trabajador(es) del sistema`,
        currentUser?.name || 'Operador'
      );
      return;
    }

    await executeDeleteSelected(currentUser?.name || null);
  };

  useEffect(() => {
    loadPersonnel();
  }, []);

  const loadPersonnel = async () => {
    try {
      setLoading(true);
      const snapshot = await getDocs(collection(db, 'empleados'));
      const personelData = snapshot.docs.map(employeeDoc => ({
        ...employeeDoc.data(),
        id: employeeDoc.data().id || employeeDoc.id,
        firestoreDocId: employeeDoc.id,
      }));
      setPersonnel(personelData);
    } catch (error) {
      console.error('Error cargando personal:', error);
    } finally {
      setLoading(false);
    }
  };

  // Ajustar la lógica de permisos para operadores, admins y supremos
  const canViewOrDownloadQR = (employee) => {
    if (isSupreme) {
      return true;
    }

    if (currentUser?.role === 'operator') {
      return true;
    }

    if (isAdmin) {
      const currentEmail = (currentUser?.email || '').toLowerCase();
      const employeeEmail = (employee?.email || '').toLowerCase();
      return !!(
        (currentUser?.id && employee?.id && currentUser.id === employee.id) ||
        (currentEmail && employeeEmail && currentEmail === employeeEmail)
      );
    }

    return false;
  };

  const generateEmployeeQR = async (employeeId, employeeName, employeeData = null) => {
    try {
      const emp = employeeData || personnel.find(p => p.id === employeeId);
      if (!emp) {
        console.error('Empleado no encontrado');
        return;
      }

      if (!canViewOrDownloadQR(emp)) {
        alert('No tienes permiso para ver o descargar este carnet.');
        return;
      }

      if (!emp.qrId) {
        alert('Este empleado no tiene QR permanente registrado. Regénéralo desde su perfil.');
        return;
      }

      const qrPayload = emp.nomina || emp.id || emp.qrId;

      const qrDataUrl = emp.qrCode || await QRCode.toDataURL(String(qrPayload), {
        errorCorrectionLevel: 'H',
        type: 'image/png',
        width: 300,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      });

      setGeneratedQR({
        dataUrl: qrDataUrl,
        employeeId,
        employeeName,
        qrId: emp.qrId,
        employee: emp,
      });
      setShowQRModal(true);
    } catch (error) {
      console.error('Error generando QR:', error);
    }
  };

  const downloadQR = async () => {
    try {
      const carnetElement = document.querySelector('.carnet-card');
      if (!carnetElement) {
        alert('No se puede encontrar el carnet para descargar');
        return;
      }

      // Crear canvas con escala para mejor calidad
      const canvas = await html2canvas(carnetElement, {
        scale: 2,
        backgroundColor: '#ffffff',
        padding: 10,
        useCORS: true,
        allowTaint: true,
      });

      // Convertir canvas a blob y descargar
      canvas.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `carnet_${generatedQR.employeeId}_${generatedQR.employeeName.replace(/\s+/g, '_')}.png`;
        link.click();
        URL.revokeObjectURL(url);
      });
    } catch (error) {
      console.error('Error descargando carnet:', error);
      alert('Error al descargar el carnet. Intenta de nuevo.');
    }
  };

  const handleAddPersonnel = async (e) => {
    e.preventDefault();
    
    if (!formData.name || !formData.department) {
      alert('Por favor completa los campos requeridos');
      return;
    }

    const normalizedPhone = normalizeEcuadorPhone(formData.phone);
    if (formData.phone && !normalizedPhone) {
      alert('El celular debe ser de Ecuador. Usa formato: +5939XXXXXXX o 09XXXXXXXX.');
      return;
    }

    try {
      // Crear objeto del empleado
      const newPerson = {
        id: formData.nomina, // Usar nómina como ID principal
        name: formData.name,
        nomina: formData.nomina,
        email: (formData.email || '').trim().toLowerCase(),
        phone: normalizedPhone,
        department: formData.department,
        departmentName: DEPARTMENTS.find(d => d.id === formData.department)?.name || 'Sin departamento',
        role: 'operator', // Siempre operador (trabajador)
        isActive: true,
        joinDate: new Date().toLocaleDateString('es-ES'),
        goodUser: true,
        profilePhoto: null, // Se añade después en modal de edición
        lastActivityDate: new Date().toISOString(), // Última actividad hoy
      };

      // ⭐️ PASO CRÍTICO: Generar y registrar QR en la nube
      const qrResult = await generateAndRegisterQR('employee', newPerson.id, {
        nombre: newPerson.name,
        nombreDepartamento: newPerson.departmentName,
        email: newPerson.email,
        role: newPerson.role,
        nomina: newPerson.nomina,
      });

      // Agregar referencia al QR en el empleado
      newPerson.qrId = qrResult.qrId;
      newPerson.qrCode = qrResult.qrCode; // Para mostrar/descargar

      // ⭐️ GUARDAR EN FIRESTORE
      const createdRef = await addDoc(collection(db, 'empleados'), {
        ...newPerson,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      newPerson.firestoreDocId = createdRef.id;

      // Agregar al estado local
      setPersonnel((prev) => [...prev, newPerson]);

      let carnetMediaUrl = null;
      try {
        carnetMediaUrl = await uploadCarnetImageAndGetUrl({
          name: newPerson.name,
          nomina: newPerson.nomina,
          role: newPerson.role,
          departmentName: newPerson.departmentName,
          qrCode: newPerson.qrCode,
        });
      } catch (mediaError) {
        console.warn('No se pudo subir imagen de carnet para mensajeria:', mediaError);
      }

      const welcomeResult = await sendWelcomeMessage({
        userType: 'employee',
        name: newPerson.name,
        phone: newPerson.phone,
        nomina: newPerson.nomina,
        role: newPerson.role,
        qrId: newPerson.qrId,
        mediaUrl: carnetMediaUrl,
      });
      
      // Limpiar formulario
      resetForm();
      setShowForm(false);

      const welcomeLegend = welcomeResult.sent
        ? 'Mensaje de bienvenida enviado.'
        : 'Mensaje de bienvenida omitido (revisa celular/webhook).';

      alert(`✅ ${newPerson.name} agregado con éxito!\nQR Permanente: ${qrResult.qrId}\n${welcomeLegend}`);

      // Generar QR automáticamente para descargar
      setTimeout(() => {
        generateEmployeeQR(newPerson.id, newPerson.name, newPerson);
      }, 300);
    } catch (error) {
      console.error('❌ Error agregando empleado:', error);
      alert('Error al agregar empleado. Ver consola.');
    }
  };

  const handleSendWelcomeToEmployee = async (employee) => {
    if (!employee?.phone) {
      alert('Este empleado no tiene celular registrado.');
      return;
    }

    setSendingWelcomeIds((prev) => new Set(prev).add(employee.id));

    try {
      const welcomeResult = await sendWelcomeMessage({
        userType: 'employee',
        name: employee.name,
        phone: employee.phone,
        nomina: employee.nomina,
        role: employee.role || 'operator',
        qrId: employee.qrId || employee.nomina,
        channel: 'sms',
      });

      if (welcomeResult.sent) {
        const sidText = welcomeResult.providerMessageSid ? `\nSID: ${welcomeResult.providerMessageSid}` : '';
        const retryText = welcomeResult.retryCount > 1 ? `\nIntentos: ${welcomeResult.retryCount}` : '';
        alert(`✅ Mensaje de bienvenida enviado a ${employee.name}.${sidText}${retryText}`);
      } else {
        const reasonText = [welcomeResult.reason, welcomeResult.detail, welcomeResult.providerErrorCode]
          .filter(Boolean)
          .join(' | ');
        const retryText = welcomeResult.retryCount > 0 ? `\nIntentos: ${welcomeResult.retryCount}` : '';
        alert(`⚠️ No se pudo enviar el mensaje a ${employee.name}.${reasonText ? `\nDetalle: ${reasonText}` : ''}${retryText}`);
      }
    } catch (error) {
      console.error('Error enviando bienvenida manual:', error);
      alert(`❌ Error al enviar bienvenida a ${employee.name}.`);
    } finally {
      setSendingWelcomeIds((prev) => {
        const next = new Set(prev);
        next.delete(employee.id);
        return next;
      });
    }
  };

  if (loading) {
    return <div className="personnel-loading">Cargando personal...</div>;
  }

  return (
    <div className="personnel">
      <div className="personnel-header">
        <div>
          <h1 className="page-title">Personal - Trabajadores</h1>
          <div className="activity-filter">
            <label>Filtrar por última actividad:</label>
            <select 
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value)}
            >
              <option value="all">📊 Todos los trabajadores</option>
              <option value="4weeks">📅 Últimas 4 semanas</option>
              <option value="6months">📆 Últimos 6 meses</option>
              <option value="1year">📋 Último año</option>
            </select>
          </div>
        </div>
        <div className="header-buttons">
          <button
            className="btn btn-primary"
            onClick={() => {
              setShowForm(!showForm);
              if (!showForm) {
                resetForm();
              }
            }}
          >
            {showForm ? '❌ Cancelar' : '➕ Nuevo Trabajador'}
          </button>
          {selectedForDelete.size > 0 && (
            <button
              className="btn btn-danger"
              onClick={handleDeleteSelected}
            >
              🗑️ Eliminar {selectedForDelete.size}
            </button>
          )}
        </div>
      </div>

      {/* FORMULARIO DE NUEVO TRABAJADOR */}
      {showForm && (
        <div className="form-card">
          <h2>Registrar Nuevo Trabajador</h2>
          <p className="form-subtitle">Los trabajadores son quienes solicitan y utilizan las herramientas</p>
          <form onSubmit={handleAddPersonnel}>
            <div className="form-grid">
              <div className="input-group">
                <label className="input-label">Equipo/Departamento *</label>
                <select
                  className="input-field"
                  value={formData.department}
                  onChange={(e) => {
                    const selectedDept = e.target.value;
                    setFormData({
                      ...formData,
                      department: selectedDept,
                      nomina: generateNomina(selectedDept),
                    });
                  }}
                  required
                >
                  {DEPARTMENTS.map(dept => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="nomina-display">
              <label className="nomina-label">Nómina / ID Asignado:</label>
              <div className="nomina-badge">{formData.nomina}</div>
            </div>

            <div className="form-grid">
              <div className="input-group">
                <label className="input-label">Nombre Completo *</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: Juan Pérez"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>
              <div className="input-group">
                <label className="input-label">Email</label>
                <input
                  className="input-field"
                  type="email"
                  placeholder="correo@empresa.com"
                  value={formData.email}
                  onChange={e => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Teléfono</label>
                <input
                  className="input-field"
                  type="tel"
                  placeholder="+1234567890"
                  value={formData.phone}
                  onChange={e => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
            </div>
            <button type="submit" className="btn btn-success">
              ✅ Registrar y Generar Carnet QR
            </button>
          </form>
        </div>
      )}

      {/* MODAL DE QR */}
      {showQRModal && (
        <div className="qr-modal-overlay" onClick={() => setShowQRModal(false)}>
          <div className="qr-modal" onClick={e => e.stopPropagation()}>
            <button 
              className="qr-modal-close"
              onClick={() => setShowQRModal(false)}
            >
              ✕
            </button>
            
            <div className="qr-modal-content">
              <h2>Carnet QR Generado</h2>
              
              {/* CARNET VISUAL */}
              <div className="carnet-card">
                <div className="carnet-header">
                  <div className="carnet-logo">SAG</div>
                </div>

                <div className="carnet-body">
                  {/* FOTO DE PERFIL */}
                  <div className="carnet-photo-section">
                    {generatedQR.employee?.profilePhoto ? (
                      <img 
                        src={generatedQR.employee.profilePhoto}
                        alt="Foto perfil"
                        className="carnet-photo"
                      />
                    ) : (
                      <div className="carnet-photo-empty">📷</div>
                    )}
                  </div>

                  {/* INFORMACIÓN */}
                  <div className="carnet-info-section">
                    <div className="carnet-field">
                      <span className="carnet-label">Nombre:</span>
                      <span className="carnet-value">{generatedQR.employeeName}</span>
                    </div>
                    <div className="carnet-field">
                      <span className="carnet-label">Nómina:</span>
                      <span className="carnet-value carnet-nomina">{generatedQR.employeeId}</span>
                    </div>
                    <div className="carnet-field">
                      <span className="carnet-label">Equipo:</span>
                      <span className="carnet-value">{generatedQR.employee?.departmentName}</span>
                    </div>
                    <div className="carnet-field">
                      <span className="carnet-label">Tiempo:</span>
                      <span className="carnet-value">{calculateWorkDuration(generatedQR.employee?.joinDate)}</span>
                    </div>
                  </div>
                </div>

                {/* QR */}
                <div className="carnet-qr">
                  {generatedQR.dataUrl && (
                    <img 
                      src={generatedQR.dataUrl} 
                      alt="QR Carnet" 
                      className="carnet-qr-image"
                    />
                  )}
                </div>
              </div>

              <p className="qr-info">
                📸 Este carnet debe guardarse e imprimirse. El QR es funcional y permanente porque usa el ID real registrado en Firestore ({generatedQR.qrId || 'N/A'}).
              </p>

              <div className="qr-actions">
                <button 
                  className="btn btn-primary"
                  onClick={downloadQR}
                >
                  ⬇️ Descargar Imagen
                </button>
                <button 
                  className="btn btn-secondary"
                  onClick={() => setShowQRModal(false)}
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TABLA DE PERSONAL */}
      {personnel.filter(p => isWithinActivityFilter(p.lastActivityDate)).length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">👥</div>
          <p>No hay trabajadores registrados</p>
          <p className="empty-subtext">Haz clic en "Nuevo Trabajador" para comenzar</p>
        </div>
      ) : (
        <div className="personnel-table-container">
          <table className="personnel-table">
            <thead>
              <tr>
                <th style={{width: '30px'}}>
                  <input 
                    type="checkbox"
                    checked={selectedForDelete.size === personnel.filter(p => isWithinActivityFilter(p.lastActivityDate)).length && personnel.filter(p => isWithinActivityFilter(p.lastActivityDate)).length > 0}
                    onChange={(e) => {
                      if (e.target.checked) {
                        const newSelection = new Set();
                        personnel.filter(p => isWithinActivityFilter(p.lastActivityDate)).forEach(p => newSelection.add(p.id));
                        setSelectedForDelete(newSelection);
                      } else {
                        setSelectedForDelete(new Set());
                      }
                    }}
                  />
                </th>
                <th>Nombre</th>
                <th>Nómina</th>
                <th>Equipo/Departamento</th>
                <th>Tiempo</th>
                <th>Última Actividad</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {personnel
                .filter(person => isWithinActivityFilter(person.lastActivityDate))
                .map(person => (
                <tr key={person.id}>
                  <td>
                    <input 
                      type="checkbox"
                      checked={selectedForDelete.has(person.id)}
                      onChange={(e) => {
                        const newSelection = new Set(selectedForDelete);
                        if (e.target.checked) {
                          newSelection.add(person.id);
                        } else {
                          newSelection.delete(person.id);
                        }
                        setSelectedForDelete(newSelection);
                      }}
                    />
                  </td>
                  <td className="cell-name">
                    {person.profilePhoto ? (
                      <img
                        src={person.profilePhoto}
                        alt={person.name}
                        className="profile-photo"
                      />
                    ) : (
                      <div className="profile-photo-empty">
                        <span>📷</span>
                      </div>
                    )}
                    <span className="cell-name-text">{person.name}</span>
                  </td>
                  <td className="cell-nomina">{person.nomina}</td>
                  <td className="cell-department">
                    <span className={`department-badge department-badge-${person.department}`}>
                      {person.departmentName}
                    </span>
                  </td>
                  <td className="cell-time">
                    <span className="time-badge">{calculateWorkDuration(person.joinDate)}</span>
                  </td>
                  <td className="cell-activity">
                    <span className="activity-date">
                      {person.lastActivityDate ? new Date(person.lastActivityDate).toLocaleDateString('es-ES') : 'Sin actividad'}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${person.isActive ? 'badge-success' : 'badge-danger'}`}>
                      {person.isActive ? '🟢 Activo' : '🔴 Inactivo'}
                    </span>
                  </td>
                  <td className="cell-actions">
                    <div className="cell-actions-content">
                      <button
                        className="btn-action btn-edit"
                        onClick={() => handleOpenEditModal(person)}
                        title="Editar empleado"
                      >
                        ✏️ Editar
                      </button>
                      <button
                        className="btn-action btn-send-welcome"
                        onClick={() => handleSendWelcomeToEmployee(person)}
                        title="Enviar mensaje de bienvenida"
                        disabled={sendingWelcomeIds.has(person.id)}
                      >
                        {sendingWelcomeIds.has(person.id) ? '⏳ Enviando...' : '📩 Enviar Bienvenida'}
                      </button>
                      {canViewOrDownloadQR(person) && (
                        <button
                          className="btn-action btn-regenerate-qr"
                          onClick={() => generateEmployeeQR(person.id, person.name)}
                          title="Ver y descargar carnet con QR funcional"
                        >
                          🪪 Ver/Descargar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL DE EDICIÓN */}
      {showEditModal && editingEmployee && (
        <div className="edit-modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="edit-modal" onClick={e => e.stopPropagation()}>
            <button 
              className="edit-modal-close"
              onClick={() => setShowEditModal(false)}
            >
              ✕
            </button>
            
            <div className="edit-modal-content">
              <h2>Editar Empleado</h2>
              <p className="edit-modal-subtitle">{editingEmployee.name} - {editingEmployee.nomina}</p>

              {/* FOTO DE PERFIL */}
              <div className="profile-section">
                <label className="profile-label">📷 Foto de Perfil (Obligatoria)</label>
                <div className="profile-upload">
                  {editingEmployee.profilePhoto ? (
                    <img 
                      src={editingEmployee.profilePhoto} 
                      alt="Perfil"
                      className="profile-preview"
                    />
                  ) : (
                    <div className="profile-placeholder">
                      <span className="placeholder-icon">📸</span>
                      <p>Sin foto</p>
                    </div>
                  )}
                  <input 
                    type="file" 
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files[0];
                      if (file) {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                          setEditingEmployee({
                            ...editingEmployee,
                            profilePhoto: reader.result
                          });
                        };
                        reader.readAsDataURL(file);
                      }
                    }}
                    id="profile-file"
                    style={{display: 'none'}}
                  />
                  <button 
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => document.getElementById('profile-file').click()}
                  >
                    {editingEmployee.profilePhoto ? 'Cambiar Foto' : 'Seleccionar Foto'}
                  </button>
                </div>
              </div>

              {/* INFORMACIÓN DE TIEMPO */}
              <div className="info-section">
                <div className="info-row">
                  <label>📅 Tiempo en el Salón:</label>
                  <span className="info-value">{calculateWorkDuration(editingEmployee.joinDate)}</span>
                </div>
                <div className="info-row">
                  <label>📍 Fecha de Ingreso:</label>
                  <span className="info-value">{editingEmployee.joinDate}</span>
                </div>
                <div className="info-row">
                  <label>🏢 Departamento:</label>
                  <span className="info-value">{editingEmployee.departmentName}</span>
                </div>
                <div className="info-row">
                  <label>🎖️ Nómina:</label>
                  <span className="info-value">{editingEmployee.nomina}</span>
                </div>
              </div>

              <div className="edit-modal-actions">
                <button 
                  className="btn btn-success"
                  onClick={handleSaveEmployeeChanges}
                >
                  ✅ Guardar Cambios
                </button>
                <button 
                  className="btn btn-secondary"
                  onClick={() => setShowEditModal(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <AdminAuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onSuccess={verifyAdminQR}
        actionDescription={`Eliminar ${selectedForDelete.size} trabajador(es) del sistema`}
      />
    </div>
  );
}

export default Personnel;

