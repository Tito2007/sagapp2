import React, { useState, useEffect, useContext } from 'react';
import {
  getAllTools,
  createTool,
  updateTool,
  deleteTool,
  appendToolHistory,
} from '../../services/firebaseService';
import { printBarcode } from '../../utils/qrGenerator';
import { TOOL_STATUS, getStatusLabel } from '../../utils/validators';
import { AppContext } from '../../renderer/App';
import { useAdminAuth } from '../../hooks/useAdminAuth';
import MaintenanceForm from './MaintenanceForm';
import AdminAuthModal from '../AdminPanel/AdminAuthModal';
import './Inventory.css';

const Inventory = () => {
  const { currentUser } = useContext(AppContext);
  const { showAuthModal, setShowAuthModal, requestAdminAuth, verifyAdminQR } = useAdminAuth();

  const [loading, setLoading] = useState(true);
  const [tools, setTools] = useState([]);
  const [filter, setFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [showEditForm, setShowEditForm] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showMaintenanceForm, setShowMaintenanceForm] = useState(false);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState(false);
  const [expandedToolId, setExpandedToolId] = useState(null);

  const [toolToEdit, setToolToEdit] = useState(null);
  const [toolToDelete, setToolToDelete] = useState(null);
  const [toolForHistory, setToolForHistory] = useState(null);
  const [toolForMaintenance, setToolForMaintenance] = useState(null);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    category: '',
    serialNumber: '',
    model: '',
    brand: '',
    nfcEnabled: false,
    nfcTagId: '',
    initialCondition: 'nueva',
    manufactureDate: '',
    expirationDate: '',
  });

  const [editFormData, setEditFormData] = useState({
    name: '',
    description: '',
    category: '',
    serialNumber: '',
    model: '',
    brand: '',
    nfcEnabled: false,
    nfcTagId: '',
    initialCondition: 'nueva',
    manufactureDate: '',
    expirationDate: '',
  });

  useEffect(() => {
    const loadTools = async () => {
      try {
        const allTools = await getAllTools();
        setTools(allTools);
      } catch (error) {
        console.error('Error cargando inventario:', error);
      } finally {
        setLoading(false);
      }
    };

    loadTools();
  }, []);

  const filteredTools = tools.filter((tool) => {
    const matchesStatus = filter === 'all' ? true : tool.status === filter;

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const searchableText = [
      tool.name,
      tool.serialNumber,
      tool.model,
      tool.brand,
      tool.nfcTagId,
      tool.category,
      tool.nomina,
      tool.description,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const matchesSearch = !normalizedSearch || searchableText.includes(normalizedSearch);

    return matchesStatus && matchesSearch;
  });

  const formatToolDate = (dateValue) => {
    if (!dateValue) return 'No definida';
    const parsed = new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) return 'No definida';
    return parsed.toLocaleDateString('es-MX');
  };

  const formatDateTime = (dateValue) => {
    if (!dateValue) return 'N/A';
    const parsed = new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) return 'N/A';
    return parsed.toLocaleString('es-MX');
  };

  const getHistoryTypeLabel = (type) => {
    const labels = {
      create: 'Alta de herramienta',
      update: 'Actualización',
      maintenance: 'Mantenimiento',
      loan: 'Préstamo',
      return: 'Devolución',
      repair: 'Reparación',
      delete: 'Eliminación',
    };
    return labels[type] || type || 'Registro';
  };

  const generateNfcToolId = (seed = '') => {
    const cleanSeed = String(seed || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
    const timePart = Date.now().toString(36).toUpperCase();
    return cleanSeed ? `NFC-${cleanSeed}-${timePart}` : `NFC-TOOL-${timePart}`;
  };

  const ensureNfcTagForCreate = () => {
    const existing = (formData.nfcTagId || '').trim();
    if (existing) {
      return existing;
    }

    const generated = generateNfcToolId(formData.serialNumber || formData.name);
    setFormData((prev) => ({ ...prev, nfcTagId: generated }));
    return generated;
  };

  const ensureNfcTagForEdit = () => {
    const existing = (editFormData.nfcTagId || '').trim();
    if (existing) {
      return existing;
    }

    const generated = generateNfcToolId(editFormData.serialNumber || editFormData.name);
    setEditFormData((prev) => ({ ...prev, nfcTagId: generated }));
    return generated;
  };

  const writeNfcTag = async (nfcValue) => {
    if (!('NDEFReader' in window)) {
      alert(`Tu equipo no soporta Web NFC para escribir desde esta app.\nID generado: ${nfcValue}\nPuedes escribirlo con un programador NFC externo.`);
      return false;
    }

    try {
      const ndef = new window.NDEFReader();
      await ndef.write(nfcValue);
      alert(`✅ NFC escrito correctamente: ${nfcValue}`);
      return true;
    } catch (error) {
      console.error('Error escribiendo NFC:', error);
      alert('No se pudo escribir el NFC. Verifica permisos/lector y vuelve a intentar.');
      return false;
    }
  };

  const handleWriteNfc = async (target) => {
    const nfcValue = target === 'create' ? ensureNfcTagForCreate() : ensureNfcTagForEdit();
    if (!nfcValue) {
      alert('Primero define al menos nombre o serie para generar un ID NFC.');
      return;
    }

    await writeNfcTag(nfcValue);
  };

  const buildMaintenanceHtml = (entry, toolNameFallback = 'Herramienta') => {
    const data = entry?.maintenanceRecord || {};
    const toolData = data.tool || {};
    const title = `Ficha de mantenimiento - ${toolData.name || toolNameFallback}`;

    return `
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${title}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; color: #0f172a; }
            h1 { font-size: 20px; margin-bottom: 16px; }
            .block { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
            .row { margin: 6px 0; }
            .label { font-weight: 700; }
          </style>
        </head>
        <body>
          <h1>${title}</h1>
          <div class="block">
            <div class="row"><span class="label">Fecha:</span> ${formatDateTime(entry?.createdAt)}</div>
            <div class="row"><span class="label">Registrado por:</span> ${entry?.userName || 'N/A'} (${entry?.userNomina || 'N/A'})</div>
          </div>
          <div class="block">
            <div class="row"><span class="label">Herramienta:</span> ${toolData.name || toolNameFallback}</div>
            <div class="row"><span class="label">Serie:</span> ${toolData.serialNumber || 'N/A'}</div>
            <div class="row"><span class="label">Modelo:</span> ${toolData.model || 'N/A'}</div>
            <div class="row"><span class="label">Marca:</span> ${toolData.brand || 'N/A'}</div>
          </div>
          <div class="block">
            <div class="row"><span class="label">Técnico:</span> ${data.technician || 'N/A'}</div>
            <div class="row"><span class="label">Materiales:</span> ${data.materials || 'N/A'}</div>
            <div class="row"><span class="label">Falla:</span> ${data.issue || 'N/A'}</div>
            <div class="row"><span class="label">¿Se arregló?:</span> ${data.fixed || 'N/A'}</div>
            <div class="row"><span class="label">Estado final:</span> ${data.finalState || 'N/A'}</div>
          </div>
        </body>
      </html>
    `;
  };

  const printMaintenanceFromHistory = (entry, toolNameFallback) => {
    const html = buildMaintenanceHtml(entry, toolNameFallback);
    const printWindow = window.open('', '', 'width=900,height=700');
    if (!printWindow) return;
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const downloadMaintenanceFromHistory = (entry, toolNameFallback) => {
    const html = buildMaintenanceHtml(entry, toolNameFallback);
    const safeName = (toolNameFallback || 'herramienta').replace(/\s+/g, '-').toLowerCase();
    const fileDate = new Date().toISOString().slice(0, 10);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ficha-mantenimiento-${safeName}-${fileDate}.html`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteHistoryEntry = async (entryIndex) => {
    if (!toolForHistory?.id || !Array.isArray(toolForHistory.history)) {
      return;
    }

    const confirmed = window.confirm('¿Eliminar esta entrada del historial? Esta acción no se puede deshacer.');
    if (!confirmed) {
      return;
    }

    try {
      const sortedHistory = [...toolForHistory.history].sort(
        (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
      );

      const entryToDelete = sortedHistory[entryIndex];
      const originalHistory = [...toolForHistory.history];
      const deletionIndex = originalHistory.findIndex(
        (entry) =>
          entry.createdAt === entryToDelete?.createdAt &&
          entry.type === entryToDelete?.type &&
          entry.notes === entryToDelete?.notes
      );

      if (deletionIndex < 0) {
        alert('No se encontró la entrada a eliminar.');
        return;
      }

      const updatedHistory = originalHistory.filter((_, idx) => idx !== deletionIndex);
      await updateTool(toolForHistory.id, { history: updatedHistory });

      setTools((prev) =>
        prev.map((tool) =>
          tool.id === toolForHistory.id
            ? { ...tool, history: updatedHistory }
            : tool
        )
      );

      setToolForHistory((prev) => ({ ...prev, history: updatedHistory }));
    } catch (error) {
      console.error('Error eliminando entrada de historial:', error);
      alert('No se pudo eliminar la entrada del historial.');
    }
  };

  const handleAddTool = async (e) => {
    e.preventDefault();

    if (!formData.name.trim() || !formData.serialNumber.trim() || !formData.model.trim() || !formData.brand.trim()) {
      alert('Nombre, serie, modelo y marca son obligatorios.');
      return;
    }

    if (
      formData.manufactureDate &&
      formData.expirationDate &&
      formData.expirationDate < formData.manufactureDate
    ) {
      alert('La fecha de caducidad no puede ser menor a la fecha de fabricación.');
      return;
    }

    const normalizedNfcTagId = formData.nfcEnabled
      ? (formData.nfcTagId || '').trim() || generateNfcToolId(formData.serialNumber || formData.name)
      : '';

    if (formData.nfcEnabled && !formData.nfcTagId.trim()) {
      setFormData((prev) => ({ ...prev, nfcTagId: normalizedNfcTagId }));
    }

    if (formData.nfcEnabled) {
      const duplicatedNfc = tools.some(
        (tool) => (tool.nfcTagId || '').trim().toLowerCase() === normalizedNfcTagId.toLowerCase()
      );
      if (duplicatedNfc) {
        alert('Este Tag NFC ya está asignado a otra herramienta.');
        return;
      }
    }

    try {
      const payload = {
        ...formData,
        name: formData.name.trim(),
        serialNumber: formData.serialNumber.trim(),
        model: formData.model.trim(),
        brand: formData.brand.trim(),
        nfcEnabled: !!formData.nfcEnabled,
        nfcTagId: formData.nfcEnabled ? normalizedNfcTagId : null,
        status:
          formData.initialCondition === 'danada'
            ? TOOL_STATUS.DAMAGED
            : TOOL_STATUS.AVAILABLE,
        qrCode: String(formData.nomina || formData.serialNumber || `TOOL-${Date.now().toString(36).toUpperCase()}`).trim(),
        manufactureDate: formData.manufactureDate || null,
        expirationDate: formData.expirationDate || null,
      };

      const created = await createTool(payload);
      setTools((prev) => [...prev, created]);
      setFormData({
        name: '',
        description: '',
        category: '',
        serialNumber: '',
        model: '',
        brand: '',
        nfcEnabled: false,
        nfcTagId: '',
        initialCondition: 'nueva',
        manufactureDate: '',
        expirationDate: '',
      });
      setShowForm(false);
      printBarcode(created.qrCode, created.name);
    } catch (error) {
      console.error('Error creando herramienta:', error);
      alert('No se pudo registrar la herramienta.');
    }
  };

  const openHistoryModal = (tool) => {
    setToolForHistory(tool);
    setShowHistoryModal(true);
  };

  const handleOpenMaintenance = (tool) => {
    setToolForMaintenance(tool);
    setShowMaintenanceForm(true);
  };

  const handleSaveMaintenance = async (maintenanceData) => {
    if (!toolForMaintenance?.id) return false;

    try {
      await appendToolHistory(toolForMaintenance.id, {
        type: 'maintenance',
        userName: currentUser?.name || 'Sistema',
        userNomina: currentUser?.nomina || 'N/A',
        maintenanceRecord: {
          technician: maintenanceData.technician || '',
          materials: maintenanceData.materials || '',
          issue: maintenanceData.issue || '',
          fixed: maintenanceData.fixed || '',
          finalState: maintenanceData.finalState || '',
          tool: {
            name: toolForMaintenance.name || '',
            serialNumber: toolForMaintenance.serialNumber || '',
            model: toolForMaintenance.model || toolForMaintenance.modelo || '',
            brand: toolForMaintenance.brand || toolForMaintenance.marca || '',
          },
        },
        notes: `Tecnico: ${maintenanceData.technician}. Falla: ${maintenanceData.issue}. Estado final: ${maintenanceData.finalState}.`,
      });

      const refreshed = await getAllTools();
      setTools(refreshed);
      setShowMaintenanceForm(false);
      setToolForMaintenance(null);
      return true;
    } catch (error) {
      console.error('Error guardando mantenimiento:', error);
      alert('No se pudo guardar la ficha de mantenimiento.');
      return false;
    }
  };

  const handleMarkAsRepaired = async (toolId) => {
    try {
      await updateTool(toolId, { status: TOOL_STATUS.AVAILABLE });
      setTools((prev) =>
        prev.map((tool) =>
          tool.id === toolId ? { ...tool, status: TOOL_STATUS.AVAILABLE } : tool
        )
      );
    } catch (error) {
      console.error('Error marcando reparada:', error);
      alert('No se pudo actualizar el estado de la herramienta.');
    }
  };

  const handleOpenEditTool = (tool) => {
    setToolToEdit(tool);
    setEditFormData({
      name: tool.name || '',
      description: tool.description || '',
      category: tool.category || '',
      serialNumber: tool.serialNumber || '',
      model: tool.model || '',
      brand: tool.brand || '',
      nfcEnabled: !!tool.nfcEnabled || !!tool.nfcTagId,
      nfcTagId: tool.nfcTagId || '',
      initialCondition: tool.initialCondition || 'nueva',
      manufactureDate: tool.manufactureDate || '',
      expirationDate: tool.expirationDate || '',
    });
    setShowEditForm(true);
  };

  const handleUpdateTool = async (e) => {
    e.preventDefault();

    if (editFormData.manufactureDate && editFormData.expirationDate && editFormData.expirationDate < editFormData.manufactureDate) {
      alert('La fecha de caducidad no puede ser menor a la fecha de fabricación.');
      return;
    }

    const normalizedNfcTagId = editFormData.nfcEnabled
      ? (editFormData.nfcTagId || '').trim() || generateNfcToolId(editFormData.serialNumber || editFormData.name)
      : '';

    if (editFormData.nfcEnabled && !editFormData.nfcTagId.trim()) {
      setEditFormData((prev) => ({ ...prev, nfcTagId: normalizedNfcTagId }));
    }

    if (editFormData.nfcEnabled) {
      const duplicatedNfc = tools.some(
        (tool) =>
          tool.id !== toolToEdit?.id &&
            (tool.nfcTagId || '').trim().toLowerCase() === normalizedNfcTagId.toLowerCase()
      );
      if (duplicatedNfc) {
        alert('Este Tag NFC ya está asignado a otra herramienta.');
        return;
      }
    }

    if (!toolToEdit) {
      return;
    }

    try {
      const updates = {
        ...editFormData,
        serialNumber: editFormData.serialNumber.trim(),
        model: editFormData.model.trim(),
        brand: editFormData.brand.trim(),
        nfcEnabled: !!editFormData.nfcEnabled,
        nfcTagId: editFormData.nfcEnabled ? normalizedNfcTagId : null,
        manufactureDate: editFormData.manufactureDate || null,
        expirationDate: editFormData.expirationDate || null,
      };

      if (editFormData.initialCondition === 'danada') {
        updates.status = TOOL_STATUS.DAMAGED;
      }

      await updateTool(toolToEdit.id, updates);

      setTools((prev) =>
        prev.map((tool) =>
          tool.id === toolToEdit.id
            ? { ...tool, ...updates }
            : tool
        )
      );

      setShowEditForm(false);
      setToolToEdit(null);
    } catch (error) {
      console.error('Error actualizando herramienta:', error);
      alert('No se pudo actualizar la herramienta. Intenta de nuevo.');
    }
  };

  const handleDeleteTool = async (tool) => {
    // Mostrar mensaje de acceso denegado si es operador
    if (currentUser?.role === 'operator') {
      setToolToDelete(tool);
      setAccessDeniedMessage(true);
      
      // Solicitar autenticación de administrador
      setTimeout(() => {
        requestAdminAuth(
          (adminData) => {
            // Ejecutar eliminación después de autenticación exitosa
            executeDeleteTool(tool.id, tool.name, adminData.adminName);
          },
          `Eliminar herramienta "${tool.name}" del inventario`,
          currentUser.name
        );
        setAccessDeniedMessage(false);
      }, 1500);
    } else {
      // Admin puede eliminar directamente
      executeDeleteTool(tool.id, tool.name, currentUser?.name);
    }
  };

  const executeDeleteTool = async (toolId, toolName, authorizedBy) => {
    try {
      await deleteTool(toolId);
      setTools(tools.filter(t => t.id !== toolId));
      setToolToDelete(null);
      console.log(`✅ Herramienta "${toolName}" eliminada. Autorizado por: ${authorizedBy}`);
    } catch (error) {
      console.error('Error eliminando herramienta:', error);
    }
  };

  const toggleExtraActions = (toolId) => {
    setExpandedToolId((prev) => (prev === toolId ? null : toolId));
  };

  if (loading) {
    return <div className="inventory-loading">Cargando inventario...</div>;
  }

  return (
    <div className="inventory">
      <div className="inventory-header">
        <h1 className="page-title">Inventario y Gestión</h1>
        <button
          className="btn btn-primary"
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? '❌ Cancelar' : '➕ Nueva Herramienta'}
        </button>
      </div>

      <div className="inventory-search">
        <input
          className="input-field inventory-search-input"
          type="text"
          placeholder="Buscar por nombre, serie, modelo, marca, categoría o nómina..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        {searchTerm && (
          <button
            className="btn btn-secondary inventory-search-clear"
            onClick={() => setSearchTerm('')}
          >
            Limpiar
          </button>
        )}
      </div>

      {/* FORMULARIO DE NUEVA HERRAMIENTA */}
      {showForm && (
        <div className="form-card">
          <h2>Registrar Nueva Herramienta</h2>
          <form onSubmit={handleAddTool}>
            <div className="form-grid">
              <div className="input-group">
                <label className="input-label">Nombre de la herramienta *</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: Taladro, Martillo, etc."
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>
              <div className="input-group">
                <label className="input-label">Categoría</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: power-tools"
                  value={formData.category}
                  onChange={e => setFormData({ ...formData, category: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Número de serie</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: SR-001"
                  value={formData.serialNumber}
                  onChange={e => setFormData({ ...formData, serialNumber: e.target.value })}
                  required
                />
              </div>
              <div className="input-group">
                <label className="input-label">Modelo *</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: XRT-900"
                  value={formData.model}
                  onChange={e => setFormData({ ...formData, model: e.target.value })}
                  required
                />
              </div>
              <div className="input-group">
                <label className="input-label">Marca *</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: Bosch"
                  value={formData.brand}
                  onChange={e => setFormData({ ...formData, brand: e.target.value })}
                  required
                />
              </div>
              <div className="input-group full-width">
                <label className="input-label">Implementar NFC</label>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="checkbox"
                    checked={formData.nfcEnabled}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        nfcEnabled: e.target.checked,
                        nfcTagId: e.target.checked ? formData.nfcTagId : '',
                      })
                    }
                  />
                  <span>{formData.nfcEnabled ? 'NFC habilitado' : 'NFC deshabilitado'}</span>
                </div>
              </div>
              {formData.nfcEnabled && (
                <div className="input-group full-width">
                  <label className="input-label">Tag NFC *</label>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <input
                      className="input-field"
                      type="text"
                      placeholder="ID único para la etiqueta NFC"
                      value={formData.nfcTagId}
                      onChange={(e) => setFormData({ ...formData, nfcTagId: e.target.value })}
                      required={formData.nfcEnabled}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          nfcTagId: prev.nfcTagId || generateNfcToolId(prev.serialNumber || prev.name),
                        }))
                      }
                    >
                      Generar ID NFC
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => handleWriteNfc('create')}>
                      Escribir NFC
                    </button>
                  </div>
                  <small style={{ color: '#6b7280' }}>
                    Genera un ID y luego usa "Escribir NFC" para grabarlo en la etiqueta.
                  </small>
                </div>
              )}
              <div className="input-group">
                <label className="input-label">Estado inicial</label>
                <select
                  className="input-field"
                  value={formData.initialCondition}
                  onChange={e => setFormData({ ...formData, initialCondition: e.target.value })}
                >
                  <option value="nueva">Nueva</option>
                  <option value="usada">Usada</option>
                  <option value="danada">Dañada</option>
                </select>
              </div>
              <div className="input-group">
                <label className="input-label">Fecha de fabricación</label>
                <input
                  className="input-field"
                  type="date"
                  value={formData.manufactureDate}
                  onChange={e => setFormData({ ...formData, manufactureDate: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Fecha de caducidad</label>
                <input
                  className="input-field"
                  type="date"
                  value={formData.expirationDate}
                  onChange={e => setFormData({ ...formData, expirationDate: e.target.value })}
                />
              </div>
              <div className="input-group full-width">
                <label className="input-label">Descripción</label>
                <textarea
                  className="input-field"
                  rows="3"
                  placeholder="Detalles de la herramienta"
                  value={formData.description}
                  onChange={e => setFormData({ ...formData, description: e.target.value })}
                />
              </div>
            </div>
            <button type="submit" className="btn btn-success">
              ✅ Registrar y Generar Codigo de Barras
            </button>
          </form>
        </div>
      )}

      {/* FORMULARIO DE MANTENIMIENTO OPCIONAL */}
      {showMaintenanceForm && toolForMaintenance && (
        <div className="modal-overlay" onClick={() => setShowMaintenanceForm(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <MaintenanceForm tool={toolForMaintenance} onSave={handleSaveMaintenance} />
            <button className="modal-close" onClick={() => setShowMaintenanceForm(false)}>✕</button>
          </div>
        </div>
      )}

      {showEditForm && toolToEdit && (
        <div className="modal-overlay" onClick={() => setShowEditForm(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="form-card">
              <h2>Editar herramienta</h2>
              <form onSubmit={handleUpdateTool}>
                <div className="form-grid">
                  <div className="input-group">
                    <label className="input-label">Nombre *</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.name}
                      onChange={e => setEditFormData({ ...editFormData, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Categoría</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.category}
                      onChange={e => setEditFormData({ ...editFormData, category: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Serie</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.serialNumber}
                      onChange={e => setEditFormData({ ...editFormData, serialNumber: e.target.value })}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Modelo *</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.model}
                      onChange={e => setEditFormData({ ...editFormData, model: e.target.value })}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Marca *</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.brand}
                      onChange={e => setEditFormData({ ...editFormData, brand: e.target.value })}
                      required
                    />
                  </div>
                  <div className="input-group full-width">
                    <label className="input-label">Implementar NFC</label>
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        type="checkbox"
                        checked={editFormData.nfcEnabled}
                        onChange={(e) =>
                          setEditFormData({
                            ...editFormData,
                            nfcEnabled: e.target.checked,
                            nfcTagId: e.target.checked ? editFormData.nfcTagId : '',
                          })
                        }
                      />
                      <span>{editFormData.nfcEnabled ? 'NFC habilitado' : 'NFC deshabilitado'}</span>
                    </div>
                  </div>
                  {editFormData.nfcEnabled && (
                    <div className="input-group full-width">
                      <label className="input-label">Tag NFC *</label>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <input
                          className="input-field"
                          type="text"
                          placeholder="ID único para la etiqueta NFC"
                          value={editFormData.nfcTagId}
                          onChange={(e) => setEditFormData({ ...editFormData, nfcTagId: e.target.value })}
                          required={editFormData.nfcEnabled}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() =>
                            setEditFormData((prev) => ({
                              ...prev,
                              nfcTagId: prev.nfcTagId || generateNfcToolId(prev.serialNumber || prev.name),
                            }))
                          }
                        >
                          Generar ID NFC
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => handleWriteNfc('edit')}>
                          Escribir NFC
                        </button>
                      </div>
                      <small style={{ color: '#6b7280' }}>
                        Si cambias el ID, vuelve a escribir la etiqueta NFC para mantener consistencia.
                      </small>
                    </div>
                  )}
                  <div className="input-group">
                    <label className="input-label">Estado inicial</label>
                    <select
                      className="input-field"
                      value={editFormData.initialCondition}
                      onChange={e => setEditFormData({ ...editFormData, initialCondition: e.target.value })}
                    >
                      <option value="nueva">Nueva</option>
                      <option value="usada">Usada</option>
                      <option value="danada">Dañada</option>
                    </select>
                  </div>
                  <div className="input-group">
                    <label className="input-label">Fabricación</label>
                    <input
                      className="input-field"
                      type="date"
                      value={editFormData.manufactureDate}
                      onChange={e => setEditFormData({ ...editFormData, manufactureDate: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Caducidad</label>
                    <input
                      className="input-field"
                      type="date"
                      value={editFormData.expirationDate}
                      onChange={e => setEditFormData({ ...editFormData, expirationDate: e.target.value })}
                    />
                  </div>
                  <div className="input-group full-width">
                    <label className="input-label">Descripción</label>
                    <textarea
                      className="input-field"
                      rows="3"
                      value={editFormData.description}
                      onChange={e => setEditFormData({ ...editFormData, description: e.target.value })}
                    />
                  </div>
                </div>
                <div className="tool-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowEditForm(false)}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="btn btn-success">
                    Guardar cambios
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* FILTROS */}
      <div className="filters">
        <button
          className={`filter-btn ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          Todas ({tools.length})
        </button>
        <button
          className={`filter-btn ${filter === TOOL_STATUS.AVAILABLE ? 'active' : ''}`}
          onClick={() => setFilter(TOOL_STATUS.AVAILABLE)}
        >
          🟢 Disponibles ({tools.filter(t => t.status === TOOL_STATUS.AVAILABLE).length})
        </button>
        <button
          className={`filter-btn ${filter === TOOL_STATUS.IN_USE ? 'active' : ''}`}
          onClick={() => setFilter(TOOL_STATUS.IN_USE)}
        >
          🟡 En Uso ({tools.filter(t => t.status === TOOL_STATUS.IN_USE).length})
        </button>
        <button
          className={`filter-btn ${filter === TOOL_STATUS.DAMAGED ? 'active' : ''}`}
          onClick={() => setFilter(TOOL_STATUS.DAMAGED)}
        >
          🔴 Dañadas ({tools.filter(t => t.status === TOOL_STATUS.DAMAGED).length})
        </button>
      </div>

      {/* TABLA DE HERRAMIENTAS */}
      {filteredTools.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">📦</div>
          <p>No hay herramientas en este estado</p>
        </div>
      ) : (
        <div className="tools-grid">
          {filteredTools.map(tool => (
            <div key={tool.id} className="tool-card">
              <div className="tool-header">
                <h3 className="tool-name">{tool.name}</h3>
                <span className={`status-badge status-${tool.status}`}>
                  {getStatusLabel(tool.status)}
                </span>
              </div>
              <div className="tool-details">
                <p><strong>Nómina:</strong> {tool.nomina || 'Sin nómina'}</p>
                <p><strong>Serie:</strong> {tool.serialNumber}</p>
                <p><strong>Modelo:</strong> {tool.model || tool.modelo || 'Sin modelo'}</p>
                <p><strong>Marca:</strong> {tool.brand || tool.marca || 'Sin marca'}</p>
                {tool.nfcEnabled && <p><strong>NFC:</strong> {tool.nfcTagId || 'Sin tag'}</p>}
                <p><strong>Categoría:</strong> {tool.category}</p>
                <p><strong>Estado Inicial:</strong> {tool.initialCondition || 'No definido'}</p>
                {tool.status === TOOL_STATUS.DAMAGED && (
                  <p><strong>Bloqueo:</strong> ⛔ BLOQUEADA POR DANO (requiere reparacion)</p>
                )}
                <p><strong>Fabricación:</strong> {formatToolDate(tool.manufactureDate)}</p>
                <p><strong>Caducidad:</strong> {formatToolDate(tool.expirationDate)}</p>
                {tool.description && <p><strong>Descripción:</strong> {tool.description}</p>}
              </div>
              <div className="tool-actions">
                <button
                  className="btn btn-small btn-secondary btn-more-actions"
                  onClick={() => toggleExtraActions(tool.id)}
                >
                  {expandedToolId === tool.id ? '▲ Ocultar acciones' : '▼ Ver acciones'}
                </button>
              </div>

              {expandedToolId === tool.id && (
                <div className="tool-actions extra-actions">
                  <button
                    className="btn btn-small btn-info"
                    onClick={() => handleOpenMaintenance(tool)}
                  >
                    🛠️ Mantenimiento
                  </button>
                  <button
                    className="btn btn-small btn-secondary"
                    onClick={() => printBarcode(tool.qrCode || tool.serialNumber, tool.name)}
                  >
                    🖨️ Imprimir Codigo
                  </button>
                  <button
                    className="btn btn-small btn-secondary"
                    onClick={() => openHistoryModal(tool)}
                  >
                    📜 Historial
                  </button>
                  <button
                    className="btn btn-small btn-primary"
                    onClick={() => handleOpenEditTool(tool)}
                  >
                    ✏️ Editar
                  </button>
                  {tool.status === TOOL_STATUS.DAMAGED && (
                    <button
                      className="btn btn-small btn-success"
                      onClick={() => handleMarkAsRepaired(tool.id)}
                    >
                      ✅ Reparado
                    </button>
                  )}
                  <button
                    className="btn btn-small btn-danger"
                    onClick={() => handleDeleteTool(tool)}
                  >
                    🗑️ Eliminar
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* MODAL HISTORIAL DE HERRAMIENTA */}
      {showHistoryModal && toolForHistory && (
        <div className="overlay-modal" onClick={() => setShowHistoryModal(false)}>
          <div className="history-modal" onClick={(e) => e.stopPropagation()}>
            <div className="history-modal-header">
              <h2>📜 Historial de {toolForHistory.name}</h2>
              <button
                className="history-close"
                onClick={() => setShowHistoryModal(false)}
              >
                ✕
              </button>
            </div>

            {!Array.isArray(toolForHistory.history) || toolForHistory.history.length === 0 ? (
              <p className="history-empty">No hay novedades registradas para esta herramienta.</p>
            ) : (
              <div className="history-list">
                {[...toolForHistory.history]
                  .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
                  .map((entry, index) => (
                    <div key={`${entry.createdAt || 'entry'}-${index}`} className="history-item">
                      <div className="history-item-top">
                        <strong>{getHistoryTypeLabel(entry.type)}</strong>
                        <span>{formatDateTime(entry.createdAt)}</span>
                      </div>
                      <p><strong>Usuario:</strong> {entry.userName || 'N/A'} ({entry.userNomina || 'N/A'})</p>
                      <p><strong>Detalle:</strong> {entry.notes || 'Sin detalle'}</p>
                      {entry.type === 'maintenance' && (
                        <div className="tool-actions" style={{ marginTop: '0.5rem' }}>
                          <button
                            className="btn btn-small btn-secondary"
                            onClick={() => printMaintenanceFromHistory(entry, toolForHistory.name)}
                          >
                            🖨️ Imprimir ficha
                          </button>
                          <button
                            className="btn btn-small btn-info"
                            onClick={() => downloadMaintenanceFromHistory(entry, toolForHistory.name)}
                          >
                            💾 Descargar ficha
                          </button>
                        </div>
                      )}
                      <div className="tool-actions" style={{ marginTop: '0.5rem' }}>
                        <button
                          className="btn btn-small btn-danger"
                          onClick={() => handleDeleteHistoryEntry(index)}
                        >
                          🗑️ Eliminar registro
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL ACCESO DENEGADO */}
      {accessDeniedMessage && (
        <div className="overlay-modal">
          <div className="access-denied-modal">
            <h2>🔒 Acceso Denegado</h2>
            <p>Escanee el Carnet de Administrador para Autorizar esta acción.</p>
            <div className="modal-loading">
              <span className="spinner"></span>
              Abriendo lector QR...
            </div>
          </div>
        </div>
      )}

      {/* MODAL AUTENTICACIÓN DE ADMINISTRADOR */}
      <AdminAuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onSuccess={verifyAdminQR}
        actionDescription={`Eliminar herramienta "${toolToDelete?.name}" del inventario`}
      />
    </div>
  );
};

export default Inventory;
