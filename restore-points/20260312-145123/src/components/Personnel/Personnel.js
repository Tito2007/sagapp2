import React, { useState, useEffect, useCallback } from 'react';
import { getDocs, collection, addDoc, deleteDoc, doc, query, where } from 'firebase/firestore';
import { AnimatePresence, motion } from 'framer-motion';
import { db } from '../../services/firebaseService';
import { getActiveLoansByNomina } from '../../services/firebaseService';
import { generateAndRegisterQR } from '../../services/qrCodeService';
import { useAdminAuth } from '../../hooks/useAdminAuth';
import QRCode from 'qrcode';
import html2canvas from 'html2canvas';
import AdminAuthModal from '../AdminPanel/AdminAuthModal';
import { sendWelcomeMessage, sendDirectMessage } from '../../services/messagingService';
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
  const [activeLoansNominas, setActiveLoansNominas] = useState(new Set());
  const [showForm, setShowForm] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [activityFilter, setActivityFilter] = useState('all'); // all, 4weeks, 6months, 1year
  const [selectedForDelete, setSelectedForDelete] = useState(new Set());
  const [searchCode, setSearchCode] = useState('');
  const [showEmployeeSearchModal, setShowEmployeeSearchModal] = useState(false);
  const [searchedEmployee, setSearchedEmployee] = useState(null);
  const [actionModalEmployee, setActionModalEmployee] = useState(null);
  const [selectedMessageTemplate, setSelectedMessageTemplate] = useState('welcome');
  const [pendingLoansCount, setPendingLoansCount] = useState(0);
  const [loadingPendingLoans, setLoadingPendingLoans] = useState(false);
  const [customWhatsappMessage, setCustomWhatsappMessage] = useState('');
  const [sendingCustomMessage, setSendingCustomMessage] = useState(false);
  const [isSubmittingEmployee, setIsSubmittingEmployee] = useState(false);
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

  // Carga el set de nóminas con préstamo activo para indicador en tiempo real
  useEffect(() => {
    const fetchActiveLoans = async () => {
      try {
        const snap = await getDocs(query(collection(db, 'loans'), where('status', '==', 'active')));
        setActiveLoansNominas(new Set(snap.docs.map(d => d.data().userNomina).filter(Boolean)));
      } catch (e) {
        // No bloquear si falla
      }
    };
    fetchActiveLoans();
    const interval = setInterval(fetchActiveLoans, 30000); // refresca cada 30s
    return () => clearInterval(interval);
  }, []);

  // Esc para cerrar modales
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (showQRModal) { setShowQRModal(false); return; }
      if (showEditModal) { setShowEditModal(false); setEditingEmployee(null); return; }
      if (actionModalEmployee) { setActionModalEmployee(null); return; }
      if (showEmployeeSearchModal) { setShowEmployeeSearchModal(false); setSearchedEmployee(null); return; }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQRModal, showEditModal, actionModalEmployee, showEmployeeSearchModal]);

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

  const parseSearchCode = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { raw: '' };

    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        return {
          raw: trimmed,
          nomina: parsed.nomina || '',
          qrId: parsed.qrId || parsed.referenceId || '',
          id: parsed.id || '',
        };
      }
    } catch {
      // texto plano
    }

    return {
      raw: trimmed,
      nomina: trimmed,
      qrId: trimmed,
      id: trimmed,
    };
  };

  const buildTemplateMessage = (template, employee, pendingCount = 0) => {
    if (!employee) return '';

    if (template === 'welcome') {
      return [
        `Hola ${employee.name || ''}, bienvenido(a) a SIGE.`,
        `Nomina: ${employee.nomina || 'N/A'}.`,
        `Equipo: ${employee.departmentName || employee.department || 'N/A'}.`,
      ].join('\n');
    }

    if (template === 'carnet') {
      return [
        `Hola ${employee.name || ''}, este es tu recordatorio de carnet en SIGE.`,
        `Nomina: ${employee.nomina || 'N/A'}.`,
        `Codigo QR/Carnet: ${employee.qrId || employee.nomina || 'N/A'}.`,
        'Guarda esta informacion para tus prestamos y devoluciones.',
      ].join('\n');
    }

    if (template === 'availability_pending') {
      const pendingText =
        pendingCount > 0
          ? `Actualmente tienes ${pendingCount} herramienta(s) pendiente(s) por devolver.`
          : 'No tienes herramientas pendientes por devolver en este momento.';

      return [
        `Hola ${employee.name || ''}, notificacion de seguimiento SIGE.`,
        pendingText,
        'Si necesitas apoyo con el proceso de devolucion, responde a este mensaje.',
      ].join('\n');
    }

    return '';
  };

  const openEmployeeMessageModal = async (employee) => {
    if (!employee) return;

    setSearchedEmployee(employee);
    setShowEmployeeSearchModal(true);
    setSelectedMessageTemplate('welcome');

    try {
      setLoadingPendingLoans(true);
      const loans = await getActiveLoansByNomina(employee.nomina);
      const count = Array.isArray(loans) ? loans.length : 0;
      setPendingLoansCount(count);
      setCustomWhatsappMessage(buildTemplateMessage('welcome', employee, count));
    } catch (error) {
      console.error('Error cargando pendientes del empleado:', error);
      setPendingLoansCount(0);
      setCustomWhatsappMessage(buildTemplateMessage('welcome', employee, 0));
    } finally {
      setLoadingPendingLoans(false);
    }
  };

  const handleSearchEmployee = async () => {
    const parsed = parseSearchCode(searchCode);
    if (!parsed.raw) {
      alert('Escribe o escanea un codigo QR o una nomina.');
      return;
    }

    const found = personnel.find((employee) => {
      const nomina = String(employee.nomina || '').trim().toLowerCase();
      const qrId = String(employee.qrId || '').trim().toLowerCase();
      const id = String(employee.id || '').trim().toLowerCase();

      const nominaCandidate = String(parsed.nomina || '').trim().toLowerCase();
      const qrCandidate = String(parsed.qrId || '').trim().toLowerCase();
      const idCandidate = String(parsed.id || '').trim().toLowerCase();

      return (
        (nominaCandidate && nomina === nominaCandidate) ||
        (qrCandidate && qrId && qrId === qrCandidate) ||
        (idCandidate && id && id === idCandidate)
      );
    });

    if (!found) {
      alert('No se encontró personal con ese código/nomina.');
      return;
    }

    await openEmployeeMessageModal(found);
  };

  const handleSendCustomWhatsappMessage = async () => {
    if (!searchedEmployee?.phone) {
      alert('Este empleado no tiene telefono registrado.');
      return;
    }

    if (!customWhatsappMessage.trim()) {
      alert('Escribe un mensaje para WhatsApp.');
      return;
    }

    try {
      setSendingCustomMessage(true);
      const result = await sendDirectMessage({
        to: searchedEmployee.phone,
        subject: 'Mensaje Personal SIGE',
        message: customWhatsappMessage,
        metadata: {
          event: 'custom_whatsapp_message',
          employeeNomina: searchedEmployee.nomina || null,
          employeeName: searchedEmployee.name || null,
        },
        channel: 'whatsapp',
      });

      if (result.sent) {
        const sid = result.providerMessageSid ? `\nSID: ${result.providerMessageSid}` : '';
        alert(`✅ Mensaje enviado por WhatsApp.${sid}`);
      } else {
        const detail = [result.reason, result.detail, result.providerErrorCode].filter(Boolean).join(' | ');
        alert(`⚠️ No se pudo enviar por WhatsApp.${detail ? `\nDetalle: ${detail}` : ''}`);
      }
    } catch (error) {
      console.error('Error enviando mensaje personalizado WhatsApp:', error);
      alert('❌ Error al enviar mensaje por WhatsApp.');
    } finally {
      setSendingCustomMessage(false);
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

    if (isSubmittingEmployee) {
      return;
    }
    
    if (!formData.name || !formData.department) {
      alert('Por favor completa los campos requeridos');
      return;
    }

    const normalizedPhone = normalizeEcuadorPhone(formData.phone);
    if (formData.phone && !normalizedPhone) {
      alert('El celular debe ser de Ecuador. Usa formato: +5939XXXXXXX o 09XXXXXXXX.');
      return;
    }

    const normalizedEmail = (formData.email || '').trim().toLowerCase();

    const duplicatedInState = personnel.find((person) => {
      const existingId = String(person.id || '').trim().toLowerCase();
      const existingNomina = String(person.nomina || '').trim().toLowerCase();
      const existingEmail = String(person.email || '').trim().toLowerCase();
      const existingPhone = String(person.phone || '').trim();
      const incomingNomina = String(formData.nomina || '').trim().toLowerCase();

      const sameNominaOrId =
        incomingNomina && (existingId === incomingNomina || existingNomina === incomingNomina);
      const sameEmail = normalizedEmail && existingEmail && existingEmail === normalizedEmail;
      const samePhone = normalizedPhone && existingPhone && existingPhone === normalizedPhone;

      return sameNominaOrId || sameEmail || samePhone;
    });

    if (duplicatedInState) {
      const incomingNomina = String(formData.nomina || '').trim().toLowerCase();
      const existingId = String(duplicatedInState.id || '').trim().toLowerCase();
      const existingNomina = String(duplicatedInState.nomina || '').trim().toLowerCase();

      if (incomingNomina && (existingId === incomingNomina || existingNomina === incomingNomina)) {
        alert('Ya existe un trabajador con esa nómina/ID.');
        return;
      }

      if (normalizedEmail && String(duplicatedInState.email || '').trim().toLowerCase() === normalizedEmail) {
        alert('Ya existe un trabajador con ese correo.');
        return;
      }

      if (normalizedPhone && String(duplicatedInState.phone || '').trim() === normalizedPhone) {
        alert('Ya existe un trabajador con ese celular.');
        return;
      }
    }

    let newPerson = null;
    let qrResult = null;

    try {
      setIsSubmittingEmployee(true);

      if (normalizedEmail) {
        const emailQuery = query(collection(db, 'empleados'), where('email', '==', normalizedEmail));
        const emailSnapshot = await getDocs(emailQuery);
        if (!emailSnapshot.empty) {
          alert('Ya existe un trabajador con ese correo.');
          return;
        }
      }

      const normalizedNominaId = String(formData.nomina || '').trim();
      if (normalizedNominaId) {
        const nominaQuery = query(collection(db, 'empleados'), where('nomina', '==', normalizedNominaId));
        const nominaSnapshot = await getDocs(nominaQuery);
        if (!nominaSnapshot.empty) {
          alert('Ya existe un trabajador con esa nómina.');
          return;
        }

        const idQuery = query(collection(db, 'empleados'), where('id', '==', normalizedNominaId));
        const idSnapshot = await getDocs(idQuery);
        if (!idSnapshot.empty) {
          alert('Ya existe un trabajador con ese ID.');
          return;
        }
      }

      if (normalizedPhone) {
        const phoneQuery = query(collection(db, 'empleados'), where('phone', '==', normalizedPhone));
        const phoneSnapshot = await getDocs(phoneQuery);
        if (!phoneSnapshot.empty) {
          alert('Ya existe un trabajador con ese celular.');
          return;
        }
      }

      // Crear objeto del empleado
      newPerson = {
        id: formData.nomina, // Usar nómina como ID principal
        name: formData.name,
        nomina: formData.nomina,
        email: normalizedEmail,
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
      qrResult = await generateAndRegisterQR('employee', newPerson.id, {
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

      // Limpiar formulario
      resetForm();
      setShowForm(false);
    } catch (error) {
      console.error('❌ Error agregando empleado:', error);
      alert('Error al agregar empleado. Ver consola.');
      return;
    } finally {
      setIsSubmittingEmployee(false);
    }

    let welcomeLegend = 'Mensaje de bienvenida omitido (revisa celular/webhook).';
    try {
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

      welcomeLegend = welcomeResult.sent
        ? 'Mensaje de bienvenida enviado.'
        : welcomeLegend;
    } catch (welcomeError) {
      console.warn('Empleado agregado, pero fallo el envio de bienvenida:', welcomeError);
    }

    alert(
      `✅ ${newPerson.name} agregado con éxito!\nQR Permanente: ${qrResult?.qrId || newPerson.qrId}\n${welcomeLegend}\n\nPuedes abrir su carnet en el botón: Ver/Descargar.`
    );
  };

  if (loading) {
    return (
      <div className="personnel">
        <div className="personnel-header">
          <div><h1 className="page-title">Personal - Trabajadores</h1></div>
        </div>
        <div className="personnel-table-container">
          <table className="personnel-table">
            <thead>
              <tr>
                <th style={{width:'30px'}}></th>
                <th>Foto</th><th>Nombre</th><th>Nómina</th>
                <th>Equipo/Departamento</th><th>Tiempo</th>
                <th>Última Actividad</th><th>Estado</th><th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {[...Array(6)].map((_, i) => (
                <tr key={i} className="skeleton-row">
                  <td><div className="skeleton skeleton-check" /></td>
                  <td><div className="skeleton skeleton-photo" /></td>
                  <td><div className="skeleton skeleton-text" /></td>
                  <td><div className="skeleton skeleton-text skeleton-short" /></td>
                  <td><div className="skeleton skeleton-badge" /></td>
                  <td><div className="skeleton skeleton-text skeleton-short" /></td>
                  <td><div className="skeleton skeleton-text skeleton-short" /></td>
                  <td><div className="skeleton skeleton-badge" /></td>
                  <td><div className="skeleton skeleton-btn" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="personnel">
      <div className="personnel-header">
        <div>
          <h1 className="page-title">Personal - Trabajadores</h1>
          <div className="personnel-search-bar">
            <input
              className="input-field"
              type="text"
              placeholder="Buscar por QR o nomina..."
              value={searchCode}
              onChange={(e) => setSearchCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearchEmployee();
                }
              }}
            />
            <button className="btn btn-secondary" type="button" onClick={handleSearchEmployee}>
              🔎 Buscar Personal
            </button>
          </div>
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
            <button type="submit" className="btn btn-success" disabled={isSubmittingEmployee}>
              {isSubmittingEmployee ? '⏳ Registrando...' : '✅ Registrar y Generar Carnet QR'}
            </button>
          </form>
        </div>
      )}

      {/* MODAL DE QR */}
      <AnimatePresence>
      {showQRModal && (
        <motion.div
          key="qr-overlay"
          className="qr-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => setShowQRModal(false)}
        >
          <motion.div
            className="qr-modal"
            initial={{ opacity: 0, scale: 0.92, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -20 }}
            transition={{ type: 'spring', damping: 22, stiffness: 320 }}
            onClick={e => e.stopPropagation()}
          >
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
                  <img
                    src={`${process.env.PUBLIC_URL || ''}/logo-salon.png`}
                    alt="Logo Salon de Asambleas"
                    className="carnet-logo-image"
                  />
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
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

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
                <th>Foto</th>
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
                  <td className="cell-photo">
                    <div className="photo-tooltip-wrapper">
                      {person.profilePhoto ? (
                        <img
                          src={person.profilePhoto}
                          alt=""
                          title={person.name}
                          className="profile-photo"
                        />
                      ) : (
                        <div className="profile-photo-empty">
                          <span>📷</span>
                        </div>
                      )}
                      <div className="photo-tooltip">
                        <strong>{person.name}</strong>
                        <span>{person.nomina}</span>
                        <span className={activeLoansNominas.has(person.nomina) ? 'tooltip-active' : 'tooltip-inactive'}>
                          {activeLoansNominas.has(person.nomina) ? '🔵 Préstamo activo' : person.isActive ? '🟢 Activo' : '🔴 Inactivo'}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="cell-name">
                    {activeLoansNominas.has(person.nomina) && (
                      <span className="loan-indicator" title="Tiene préstamo activo" />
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
                        className="btn-action btn-actions-toggle"
                        onClick={() => setActionModalEmployee(person)}
                        title="Abrir acciones"
                      >
                        Ver mas
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AnimatePresence>
      {actionModalEmployee && (
        <motion.div
          key="actions-overlay"
          className="edit-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => setActionModalEmployee(null)}
        >
          <motion.div
            className="employee-actions-modal"
            initial={{ opacity: 0, scale: 0.92, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -20 }}
            transition={{ type: 'spring', damping: 22, stiffness: 320 }}
            onClick={e => e.stopPropagation()}
          >
            <button
              className="edit-modal-close"
              onClick={() => setActionModalEmployee(null)}
            >
              ✕
            </button>
            <h2>Opciones de trabajador</h2>
            <p className="edit-modal-subtitle">{actionModalEmployee.name} - {actionModalEmployee.nomina}</p>
            <div className="actions-modal-options">
              <button
                className="btn-action btn-edit"
                onClick={() => {
                  handleOpenEditModal(actionModalEmployee);
                  setActionModalEmployee(null);
                }}
                title="Editar empleado"
              >
                ✏️ Editar
              </button>
              <button
                className="btn-action btn-send-welcome"
                onClick={() => {
                  openEmployeeMessageModal(actionModalEmployee);
                  setActionModalEmployee(null);
                }}
                title="Enviar mensaje"
              >
                📩 Enviar Mensaje
              </button>
              {canViewOrDownloadQR(actionModalEmployee) && (
                <button
                  className="btn-action btn-regenerate-qr"
                  onClick={() => {
                    generateEmployeeQR(actionModalEmployee.id, actionModalEmployee.name);
                    setActionModalEmployee(null);
                  }}
                  title="Ver y descargar carnet con QR funcional"
                >
                  🪪 Ver/Descargar
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* MODAL DE EDICIÓN */}
      <AnimatePresence>
      {showEditModal && editingEmployee && (
        <motion.div
          key="edit-overlay"
          className="edit-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => setShowEditModal(false)}
        >
          <motion.div
            className="edit-modal"
            initial={{ opacity: 0, scale: 0.92, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -20 }}
            transition={{ type: 'spring', damping: 22, stiffness: 320 }}
            onClick={e => e.stopPropagation()}
          >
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
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {showEmployeeSearchModal && searchedEmployee && (
        <div className="employee-search-modal-overlay" onClick={() => setShowEmployeeSearchModal(false)}>
          <div className="employee-search-modal" onClick={(e) => e.stopPropagation()}>
            <button
              className="employee-search-close"
              onClick={() => setShowEmployeeSearchModal(false)}
            >
              ✕
            </button>

            <h2>Ficha de Personal</h2>

            <div className="employee-search-profile">
              {searchedEmployee.profilePhoto ? (
                <img src={searchedEmployee.profilePhoto} alt={searchedEmployee.name} className="employee-search-photo" />
              ) : (
                <div className="employee-search-photo-empty">📷</div>
              )}
              <div className="employee-search-main-info">
                <h3>{searchedEmployee.name || 'Sin nombre'}</h3>
                <p>Nómina: {searchedEmployee.nomina || 'N/A'}</p>
                <p>QR ID: {searchedEmployee.qrId || 'N/A'}</p>
              </div>
            </div>

            <div className="employee-search-details">
              <p><strong>Email:</strong> {searchedEmployee.email || 'N/A'}</p>
              <p><strong>Teléfono:</strong> {searchedEmployee.phone || 'N/A'}</p>
              <p><strong>Departamento:</strong> {searchedEmployee.departmentName || searchedEmployee.department || 'N/A'}</p>
              <p><strong>Rol:</strong> {searchedEmployee.role || 'N/A'}</p>
              <p><strong>Estado:</strong> {searchedEmployee.isActive ? 'Activo' : 'Inactivo'}</p>
              <p><strong>Fecha de ingreso:</strong> {searchedEmployee.joinDate || 'N/A'}</p>
              <p><strong>Pendientes:</strong> {loadingPendingLoans ? 'Cargando...' : pendingLoansCount}</p>
            </div>

            <div className="employee-search-message-box">
              <label className="input-label">Enviar mensaje por WhatsApp</label>
              <div className="template-controls">
                <label className="input-label">Mensaje predeterminado</label>
                <select
                  className="input-field"
                  value={selectedMessageTemplate}
                  onChange={(e) => {
                    const template = e.target.value;
                    setSelectedMessageTemplate(template);
                    setCustomWhatsappMessage(
                      buildTemplateMessage(template, searchedEmployee, pendingLoansCount)
                    );
                  }}
                >
                  <option value="welcome">Bienvenida</option>
                  <option value="carnet">Enviar su carnet</option>
                  <option value="availability_pending">Disponibilidad / Herramientas pendientes</option>
                  <option value="custom">Mensaje personalizado</option>
                </select>
              </div>
              <textarea
                className="input-field"
                rows="4"
                value={customWhatsappMessage}
                onChange={(e) => {
                  setCustomWhatsappMessage(e.target.value);
                  setSelectedMessageTemplate('custom');
                }}
                placeholder="Escribe el mensaje para el trabajador..."
              />
              <button
                className="btn btn-success"
                type="button"
                onClick={handleSendCustomWhatsappMessage}
                disabled={sendingCustomMessage}
              >
                {sendingCustomMessage ? '⏳ Enviando...' : '📲 Enviar por WhatsApp'}
              </button>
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

