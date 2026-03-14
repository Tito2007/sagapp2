import React, { useState, useEffect, useContext, useRef } from 'react';
import {
  getAllTools,
  getAllEmployees,
  createTool,
  updateTool,
  deleteTool,
  appendToolHistory,
} from '../../services/firebaseService';
import { sendMaintenanceAssignedMessage } from '../../services/messagingService';
import { printBarcode } from '../../utils/qrGenerator';
import { TOOL_STATUS, getStatusLabel } from '../../utils/validators';
import { AppContext } from '../../renderer/App';
import { useAdminAuth } from '../../hooks/useAdminAuth';
import MaintenanceForm from './MaintenanceForm';
import AdminAuthModal from '../AdminPanel/AdminAuthModal';
import * as XLSX from 'xlsx';
import './Inventory.css';

const Inventory = () => {
  const { currentUser } = useContext(AppContext);
  const { showAuthModal, setShowAuthModal, requestAdminAuth, verifyAdminQR, requestAdminApprovalFromPhone, remoteApprovalState, closeAuthModal } = useAdminAuth();
  const isAdmin = currentUser?.role === 'admin';
  const importFileRef = useRef(null);
  const searchInputRef = useRef(null);
  const kitScanInputRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [tools, setTools] = useState([]);
  const [filter, setFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedKitId, setExpandedKitId] = useState(null);
  const [kitScanValue, setKitScanValue] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [showEditForm, setShowEditForm] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showMaintenanceForm, setShowMaintenanceForm] = useState(false);
  const [showConsumptionModal, setShowConsumptionModal] = useState(false);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState(false);
  const [expandedToolId, setExpandedToolId] = useState(null);
  const [isImportingTools, setIsImportingTools] = useState(false);

  const [toolToEdit, setToolToEdit] = useState(null);
  const [toolToDelete, setToolToDelete] = useState(null);
  const [toolForHistory, setToolForHistory] = useState(null);
  const [toolForMaintenance, setToolForMaintenance] = useState(null);
  const [toolForConsumption, setToolForConsumption] = useState(null);
  const [consumptionData, setConsumptionData] = useState({ amount: '', notes: '' });

  const [kitItems, setKitItems] = useState([{ toolId: '', toolName: '', nomina: '' }]);

  // Kit delete modal
  const [kitDeleteModal, setKitDeleteModal] = useState(null); // { kit, items: [{toolId, toolName, selected}] }
  const [kitDeleteLoading, setKitDeleteLoading] = useState(false);

  // Mantenimiento crítico
  const [maintAssignModal, setMaintAssignModal] = useState(null); // { tool }
  const [maintAssignForm, setMaintAssignForm] = useState({ operatorId: '', startDate: new Date().toISOString().slice(0, 10), notes: '' });
  const [maintAssignLoading, setMaintAssignLoading] = useState(false);
  const [maintAssignEmployees, setMaintAssignEmployees] = useState([]);
  const [removingMaintIds, setRemovingMaintIds] = useState(new Set()); // IDs con animación de salida

  // Kit edit modal
  const [showKitEditModal, setShowKitEditModal] = useState(false);
  const [kitToEdit, setKitToEdit] = useState(null);
  const [editKitItems, setEditKitItems] = useState([]);
  const [kitEditName, setKitEditName] = useState('');
  const [kitEditDescription, setKitEditDescription] = useState('');
  const [kitEditSaving, setKitEditSaving] = useState(false);
  const [kitEditToolSearch, setKitEditToolSearch] = useState(''); // búsqueda en selector de herramienta
  const [kitEditMaintenanceTool, setKitEditMaintenanceTool] = useState(null); // herramienta con ficha abierta

  // Agregar herramienta a kit al crear
  const [addToKitId, setAddToKitId] = useState(''); // id del kit existente al que agregar

  const [formData, setFormData] = useState({
    name: '',
    itemType: 'traceable',
    description: '',
    category: '',
    toolFamily: '',
    sizeValue: '',
    sizeUnit: '',
    technicalSpec: '',
    serialNumber: '',
    model: '',
    brand: '',
    nfcEnabled: false,
    nfcTagId: '',
    initialCondition: 'nueva',
    isReplaced: false,
    replacedAt: '',
    replacementNotes: '',
    manufactureDate: '',
    expirationDate: '',
    consumableStock: '',
    consumableUnit: 'unidad',
    minStockAlert: '',
  });

  const [editFormData, setEditFormData] = useState({
    name: '',
    itemType: 'traceable',
    description: '',
    category: '',
    toolFamily: '',
    sizeValue: '',
    sizeUnit: '',
    technicalSpec: '',
    serialNumber: '',
    model: '',
    brand: '',
    nfcEnabled: false,
    nfcTagId: '',
    initialCondition: 'nueva',
    isReplaced: false,
    replacedAt: '',
    replacementNotes: '',
    manufactureDate: '',
    expirationDate: '',
    consumableStockTotal: '',
    consumableStockAvailable: '',
    consumableUnit: 'unidad',
    minStockAlert: '',
  });

  const isNonTraceableConsumable = (name = '', category = '') => {
    const text = `${name} ${category}`.toLowerCase();
    const isGlovesException = /guante|nitrilo|caucho/.test(text);
    const isConsumable = /trapo|wipe|lija|toalla|pano|paño|consumible/.test(text);
    return isConsumable && !isGlovesException;
  };

  const resolveConsumableType = (tool) => {
    if (!tool) return false;
    if (tool.itemType === 'consumable') return true;
    if (tool.itemType === 'traceable') return false;
    if (typeof tool.isConsumable === 'boolean') return tool.isConsumable;
    return isNonTraceableConsumable(tool.name, tool.category);
  };

  const toPositiveInt = (value) => {
    const parsed = Number.parseInt(String(value || '0'), 10);
    if (Number.isNaN(parsed) || parsed < 0) return 0;
    return parsed;
  };

  const toPositiveNumber = (value) => {
    const parsed = Number.parseFloat(String(value || '0').replace(',', '.'));
    if (Number.isNaN(parsed) || parsed < 0) return 0;
    return Math.round(parsed * 1000) / 1000;
  };

  const formatQuantity = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '0';
    return Number.isInteger(numeric) ? String(numeric) : String(Math.round(numeric * 1000) / 1000);
  };

  const normalizeToolNomina = (value) => String(value || '').trim().toUpperCase();

  const normalizeTechSegment = (value) =>
    String(value || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ');

  const buildTechnicalKey = ({ toolFamily, sizeValue, sizeUnit, technicalSpec }) => {
    const family = normalizeTechSegment(toolFamily);
    const measure = normalizeTechSegment(sizeValue);
    const unit = normalizeTechSegment(sizeUnit);
    const spec = normalizeTechSegment(technicalSpec);

    if (!family && !measure && !unit && !spec) {
      return '';
    }

    return [family || '-', measure || '-', unit || '-', spec || '-'].join('|');
  };

  const generateToolNomina = (seed = '') => {
    const cleanSeed = String(seed || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase();
    const prefix = (cleanSeed.slice(0, 4) || 'TOOL');
    const timePart = Date.now().toString(36).toUpperCase();
    const randomPart = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `${prefix}-${timePart}-${randomPart}`;
  };

  const generateUniqueToolNomina = (seed = '', excludeToolId = null, preferred = '') => {
    const takenNominas = new Set(
      tools
        .filter((tool) => tool.id !== excludeToolId)
        .map((tool) => normalizeToolNomina(tool.nomina))
        .filter(Boolean)
    );

    const preferredNomina = normalizeToolNomina(preferred);
    if (preferredNomina && !takenNominas.has(preferredNomina)) {
      return preferredNomina;
    }

    for (let attempt = 0; attempt < 50; attempt += 1) {
      const candidate = generateToolNomina(`${seed}${attempt > 0 ? `-${attempt}` : ''}`);
      if (!takenNominas.has(candidate)) {
        return candidate;
      }
    }

    return generateToolNomina(`${seed}-${Date.now()}`);
  };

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

  // IDs de herramientas que pertenecen a algún kit
  const toolIdsInKits = new Set(
    tools
      .filter(t => t.itemType === 'kit' || t.isKit)
      .flatMap(t => (Array.isArray(t.kitItems) ? t.kitItems : []).map(i => i.toolId))
      .filter(Boolean)
  );

  const filteredTools = tools.filter((tool) => {
    // Ocultar herramientas que están dentro de un kit (a menos que se busque explícitamente)
    const isInsideKit = toolIdsInKits.has(tool.id);
    if (isInsideKit && !searchTerm.trim()) return false;

    // Filtro especial: mantenimiento crítico
    if (filter === 'needs-maintenance') {
      if (removingMaintIds.has(tool.id)) return false; // en animación de salida
      return !!tool.needsMaintenance;
    }

    const matchesStatus = filter === 'all' ? true : tool.status === filter;

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const searchableText = [
      tool.name,
      tool.serialNumber,
      tool.model,
      tool.brand,
      tool.nfcTagId,
      tool.category,
      tool.toolFamily,
      tool.sizeValue,
      tool.sizeUnit,
      tool.technicalSpec,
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
      replacement: 'Reemplazo',
      consumption: 'Consumo de inventario',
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

  // Abre el modal de asignación de mantenimiento y carga empleados
  const handleOpenMaintAssign = async (tool) => {
    setMaintAssignModal({ tool });
    setMaintAssignForm({ operatorId: '', startDate: new Date().toISOString().slice(0, 10), notes: '' });
    if (maintAssignEmployees.length === 0) {
      try {
        const emps = await getAllEmployees();
        setMaintAssignEmployees(emps);
      } catch (_) {}
    }
  };

  // Confirma asignación: graba en historial, envía WhatsApp y cierra modal
  const handleConfirmMaintAssign = async () => {
    if (!maintAssignModal?.tool) return;
    const { tool } = maintAssignModal;
    const operator = maintAssignEmployees.find(e => (e.firestoreDocId || e.id) === maintAssignForm.operatorId);
    if (!operator) return;
    setMaintAssignLoading(true);
    try {
      await appendToolHistory(tool.id, {
        type: 'maintenance_assigned',
        notes: `Operador: ${operator.name}. Fecha inicio: ${maintAssignForm.startDate}. Notas: ${maintAssignForm.notes || 'Sin notas'}.`,
        operator: operator.name,
        operatorNomina: operator.nomina || '',
        startDate: maintAssignForm.startDate,
        technicalNotes: maintAssignForm.notes,
        createdAt: new Date().toISOString(),
      });
      if (operator.phone) {
        sendMaintenanceAssignedMessage({
          operatorName: operator.name,
          phone: operator.phone,
          toolName: tool.name,
          notes: maintAssignForm.notes,
        }).catch(() => {});
      }
      setMaintAssignModal(null);
    } catch (err) {
      console.error('Error asignando mantenimiento:', err);
    } finally {
      setMaintAssignLoading(false);
    }
  };

  // Marca mantenimiento como completado: quita needsMaintenance y anima la salida
  const handleCompleteMaintenance = async (tool) => {
    setRemovingMaintIds(prev => new Set(prev).add(tool.id));
    setTimeout(async () => {
      try {
        await updateTool(tool.id, { needsMaintenance: false });
        setTools(prev => prev.map(t => t.id === tool.id ? { ...t, needsMaintenance: false } : t));
      } catch (err) {
        console.error('Error completando mantenimiento:', err);
      } finally {
        setRemovingMaintIds(prev => { const s = new Set(prev); s.delete(tool.id); return s; });
      }
    }, 400);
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

    const nonTraceableConsumable = formData.itemType === 'consumable';
    const isKit = formData.itemType === 'kit';

    if (!formData.name.trim()) {
      alert('El nombre es obligatorio.');
      return;
    }

    // Validación específica para kits
    if (isKit) {
      const validItems = kitItems.filter(i => i.toolId);
      if (validItems.length === 0) {
        alert('El kit debe tener al menos una herramienta asignada.');
        return;
      }
    }

    if (nonTraceableConsumable && toPositiveNumber(formData.consumableStock) <= 0) {
      alert('Para consumibles debes indicar una cantidad inicial mayor a 0.');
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

    const normalizedNfcTagId = !nonTraceableConsumable && formData.nfcEnabled
      ? (formData.nfcTagId || '').trim() || generateNfcToolId(formData.serialNumber || formData.name)
      : '';

    if (!nonTraceableConsumable && formData.nfcEnabled && !formData.nfcTagId.trim()) {
      setFormData((prev) => ({ ...prev, nfcTagId: normalizedNfcTagId }));
    }

    if (!nonTraceableConsumable && formData.nfcEnabled) {
      const duplicatedNfc = tools.some(
        (tool) => (tool.nfcTagId || '').trim().toLowerCase() === normalizedNfcTagId.toLowerCase()
      );
      if (duplicatedNfc) {
        alert('Este Tag NFC ya está asignado a otra herramienta.');
        return;
      }
    }

    const normalizedNomina = generateUniqueToolNomina(formData.name || formData.toolFamily);

    const technicalKey = buildTechnicalKey(formData);
    if (technicalKey) {
      const duplicatedTechnical = tools.some(
        (tool) => buildTechnicalKey(tool) === technicalKey
      );
      if (duplicatedTechnical) {
        alert('Ya existe una herramienta con la misma combinación técnica (familia + medida + unidad + especificación).');
        return;
      }
    }

    try {
      const consumableStock = toPositiveNumber(formData.consumableStock);
      const minStockAlert = toPositiveNumber(formData.minStockAlert);

      // ──────────── KIT ────────────
      if (isKit) {
        const validItems = kitItems.filter(i => i.toolId);
        const kitPayload = {
          name: formData.name.trim(),
          nomina: normalizedNomina,
          itemType: 'kit',
          isKit: true,
          kitItems: validItems.map(i => ({
            toolId: i.toolId,
            toolName: i.toolName,
            nomina: i.nomina || '',
          })),
          description: formData.description,
          category: formData.category || 'Kit',
          status: TOOL_STATUS.AVAILABLE,
          qrCode: normalizedNomina,
          isConsumable: false,
          nfcEnabled: false,
          nfcTagId: null,
        };
        const created = await createTool(kitPayload);
        setTools((prev) => [...prev, created]);
        setKitItems([{ toolId: '', toolName: '', nomina: '' }]);
        setFormData({
          name: '', itemType: 'traceable', description: '', category: '',
          toolFamily: '', sizeValue: '', sizeUnit: '', technicalSpec: '',
          serialNumber: '', model: '', brand: '', nfcEnabled: false, nfcTagId: '',
          initialCondition: 'nueva', isReplaced: false, replacedAt: '',
          replacementNotes: '', manufactureDate: '', expirationDate: '',
          consumableStock: '', consumableUnit: 'unidad', minStockAlert: '',
        });
        setShowForm(false);
        if (created.qrCode) printBarcode(created.qrCode, created.name);
        return;
      }
      // ─────────────────────────────

      const payload = {
        name: formData.name.trim(),
        nomina: normalizedNomina,
        itemType: nonTraceableConsumable ? 'consumable' : 'traceable',
        description: formData.description,
        category: formData.category,
        toolFamily: formData.toolFamily,
        sizeValue: formData.sizeValue,
        sizeUnit: formData.sizeUnit,
        technicalSpec: formData.technicalSpec,
        technicalKey,
        initialCondition: formData.initialCondition,
        isReplaced: false,
        replacedAt: null,
        replacementNotes: '',
        isConsumable: nonTraceableConsumable,
        serialNumber: nonTraceableConsumable ? '' : formData.serialNumber.trim(),
        model: nonTraceableConsumable ? '' : formData.model.trim(),
        brand: nonTraceableConsumable ? '' : formData.brand.trim(),
        nfcEnabled: nonTraceableConsumable ? false : !!formData.nfcEnabled,
        nfcTagId: nonTraceableConsumable ? null : (formData.nfcEnabled ? normalizedNfcTagId : null),
        stockTotal: nonTraceableConsumable ? consumableStock : null,
        stockAvailable: nonTraceableConsumable ? consumableStock : null,
        consumableUnit: nonTraceableConsumable ? (formData.consumableUnit || 'unidad') : null,
        minStockAlert: nonTraceableConsumable ? minStockAlert : null,
        status:
          formData.initialCondition === 'danada'
            ? TOOL_STATUS.DAMAGED
            : TOOL_STATUS.AVAILABLE,
        qrCode: nonTraceableConsumable ? null : normalizedNomina,
        manufactureDate: formData.manufactureDate || null,
        expirationDate: formData.expirationDate || null,
      };

      const created = await createTool(payload);
      setTools((prev) => [...prev, created]);

      // Si se seleccionó un kit al que agregar esta herramienta
      if (addToKitId && created.id) {
        const targetKit = tools.find(t => t.id === addToKitId);
        if (targetKit) {
          const updatedKitItems = [
            ...(Array.isArray(targetKit.kitItems) ? targetKit.kitItems : []),
            { toolId: created.id, toolName: created.name, nomina: created.nomina || '' },
          ];
          await updateTool(addToKitId, { kitItems: updatedKitItems });
          setTools(prev => prev.map(t =>
            t.id === addToKitId ? { ...t, kitItems: updatedKitItems } : t
          ));
        }
      }

      setAddToKitId('');
      setFormData({
        name: '',
        itemType: 'traceable',
        description: '',
        category: '',
        toolFamily: '',
        sizeValue: '',
        sizeUnit: '',
        technicalSpec: '',
        serialNumber: '',
        model: '',
        brand: '',
        nfcEnabled: false,
        nfcTagId: '',
        initialCondition: 'nueva',
        isReplaced: false,
        replacedAt: '',
        replacementNotes: '',
        manufactureDate: '',
        expirationDate: '',
        consumableStock: '',
        consumableUnit: 'unidad',
        minStockAlert: '',
      });
      setShowForm(false);
      if (!nonTraceableConsumable && created.qrCode) {
        printBarcode(created.qrCode, created.name);
      }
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
    // Cargar empleados si aún no se han cargado
    if (maintAssignEmployees.length === 0) {
      getAllEmployees().then(emps => setMaintAssignEmployees(emps)).catch(() => {});
    }
  };

  const handleOpenConsumption = (tool) => {
    setToolForConsumption(tool);
    setConsumptionData({ amount: '', notes: '' });
    setShowConsumptionModal(true);
  };

  const handleRegisterConsumption = async () => {
    if (!toolForConsumption?.id) {
      return;
    }

    const amount = toPositiveNumber(consumptionData.amount);
    if (amount <= 0) {
      alert('Debes indicar una cantidad consumida mayor a 0.');
      return;
    }

    const currentAvailable = toPositiveNumber(toolForConsumption.stockAvailable);
    if (amount > currentAvailable) {
      alert('La cantidad consumida no puede ser mayor al stock disponible.');
      return;
    }

    const newAvailable = Math.max(0, Math.round((currentAvailable - amount) * 1000) / 1000);

    try {
      await updateTool(toolForConsumption.id, {
        stockAvailable: newAvailable,
      });

      await appendToolHistory(toolForConsumption.id, {
        type: 'consumption',
        userName: currentUser?.name || 'Sistema',
        userNomina: currentUser?.nomina || 'N/A',
        consumedAmount: amount,
        stockBefore: currentAvailable,
        stockAfter: newAvailable,
        unit: toolForConsumption.consumableUnit || 'unidad',
        notes: consumptionData.notes || '',
      });

      setTools((prev) =>
        prev.map((tool) =>
          tool.id === toolForConsumption.id
            ? { ...tool, stockAvailable: newAvailable }
            : tool
        )
      );

      setShowConsumptionModal(false);
      setToolForConsumption(null);
      setConsumptionData({ amount: '', notes: '' });
    } catch (error) {
      console.error('Error registrando consumo:', error);
      alert('No se pudo registrar el consumo. Intenta de nuevo.');
    }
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
          issue: maintenanceData.issue || '',
          tool: {
            name: toolForMaintenance.name || '',
            serialNumber: toolForMaintenance.serialNumber || '',
            model: toolForMaintenance.model || '',
            brand: toolForMaintenance.brand || '',
          },
        },
        notes: `Técnico: ${maintenanceData.technician}. Problema: ${maintenanceData.issue}.`,
      });

      // Enviar WhatsApp al técnico si tiene teléfono
      if (maintenanceData.technicianPhone) {
        sendMaintenanceAssignedMessage({
          operatorName: maintenanceData.technician,
          phone: maintenanceData.technicianPhone,
          toolName: toolForMaintenance.name,
          notes: maintenanceData.issue,
        }).catch(() => {});
      }

      return true;
    } catch (error) {
      console.error('Error guardando mantenimiento:', error);
      alert('No se pudo guardar la ficha de mantenimiento.');
      return false;
    }
  };

  const handleMarkOutOfMaintenance = async (tool) => {
    if (!tool?.id) return;
    try {
      await updateTool(tool.id, { needsMaintenance: false, status: TOOL_STATUS.AVAILABLE });
      setTools(prev => prev.map(t => t.id === tool.id ? { ...t, needsMaintenance: false, status: TOOL_STATUS.AVAILABLE } : t));
      setShowMaintenanceForm(false);
      setToolForMaintenance(null);
    } catch (err) {
      console.error('Error marcando fuera de mantenimiento:', err);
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

  // ── Edición de Kit ──
  const handleOpenKitEdit = (kit) => {
    setKitToEdit(kit);
    setKitEditName(kit.name || '');
    setKitEditDescription(kit.description || '');
    setEditKitItems(
      Array.isArray(kit.kitItems) && kit.kitItems.length > 0
        ? kit.kitItems.map(i => ({ ...i }))
        : [{ toolId: '', toolName: '', nomina: '' }]
    );
    setShowKitEditModal(true);
  };

  const handleSaveKitEdit = async () => {
    if (!kitToEdit) return;
    if (!kitEditName.trim()) { alert('El nombre del kit es obligatorio.'); return; }
    const filledItems = editKitItems.filter(i => i.toolId);
    if (filledItems.length === 0) { alert('El kit debe tener al menos una herramienta.'); return; }

    setKitEditSaving(true);
    try {
      await updateTool(kitToEdit.id, {
        name: kitEditName.trim(),
        description: kitEditDescription.trim(),
        kitItems: filledItems,
      });
      setTools(prev => prev.map(t =>
        t.id === kitToEdit.id
          ? { ...t, name: kitEditName.trim(), description: kitEditDescription.trim(), kitItems: filledItems }
          : t
      ));
      setShowKitEditModal(false);
      setKitToEdit(null);
    } catch (err) {
      console.error('Error guardando kit:', err);
      alert('Error al guardar el kit.');
    } finally {
      setKitEditSaving(false);
    }
  };

  const handleOpenEditTool = (tool) => {
    const isConsumableTool = resolveConsumableType(tool);
    setToolToEdit(tool);
    setEditFormData({
      name: tool.name || '',
      itemType: isConsumableTool ? 'consumable' : 'traceable',
      description: tool.description || '',
      category: tool.category || '',
      toolFamily: tool.toolFamily || '',
      sizeValue: tool.sizeValue || '',
      sizeUnit: tool.sizeUnit || '',
      technicalSpec: tool.technicalSpec || '',
      serialNumber: tool.serialNumber || '',
      model: tool.model || '',
      brand: tool.brand || '',
      nfcEnabled: isConsumableTool ? false : (!!tool.nfcEnabled || !!tool.nfcTagId),
      nfcTagId: isConsumableTool ? '' : (tool.nfcTagId || ''),
      initialCondition: tool.initialCondition || 'nueva',
      isReplaced: !!tool.isReplaced,
      replacedAt: tool.replacedAt ? String(tool.replacedAt).slice(0, 10) : '',
      replacementNotes: tool.replacementNotes || '',
      manufactureDate: tool.manufactureDate || '',
      expirationDate: tool.expirationDate || '',
      consumableStockTotal: Number.isFinite(Number(tool.stockTotal)) ? String(Number(tool.stockTotal)) : '',
      consumableStockAvailable: Number.isFinite(Number(tool.stockAvailable)) ? String(Number(tool.stockAvailable)) : '',
      consumableUnit: tool.consumableUnit || 'unidad',
      minStockAlert: Number.isFinite(Number(tool.minStockAlert)) ? String(Number(tool.minStockAlert)) : '',
    });
    setShowEditForm(true);
  };

  const handleUpdateTool = async (e) => {
    e.preventDefault();

    const nonTraceableConsumable = editFormData.itemType === 'consumable';

    if (!editFormData.name.trim()) {
      alert('El nombre es obligatorio.');
      return;
    }

    const consumableStockTotal = toPositiveNumber(editFormData.consumableStockTotal);
    const consumableStockAvailable = toPositiveNumber(editFormData.consumableStockAvailable);
    const minStockAlert = toPositiveNumber(editFormData.minStockAlert);
    if (nonTraceableConsumable) {
      if (consumableStockTotal <= 0) {
        alert('El stock total del consumible debe ser mayor a 0.');
        return;
      }
      if (consumableStockAvailable > consumableStockTotal) {
        alert('El stock disponible no puede ser mayor al stock total.');
        return;
      }
    }

    if (editFormData.manufactureDate && editFormData.expirationDate && editFormData.expirationDate < editFormData.manufactureDate) {
      alert('La fecha de caducidad no puede ser menor a la fecha de fabricación.');
      return;
    }

    const normalizedNfcTagId = !nonTraceableConsumable && editFormData.nfcEnabled
      ? (editFormData.nfcTagId || '').trim() || generateNfcToolId(editFormData.serialNumber || editFormData.name)
      : '';

    if (!nonTraceableConsumable && editFormData.nfcEnabled && !editFormData.nfcTagId.trim()) {
      setEditFormData((prev) => ({ ...prev, nfcTagId: normalizedNfcTagId }));
    }

    if (!nonTraceableConsumable && editFormData.nfcEnabled) {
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

    const normalizedNomina = generateUniqueToolNomina(
      editFormData.name || editFormData.toolFamily,
      toolToEdit?.id,
      toolToEdit?.nomina || ''
    );

    if (editFormData.isReplaced && !editFormData.replacedAt) {
      alert('Si la herramienta fue reemplazada debes indicar la fecha de reemplazo.');
      return;
    }

    const technicalKey = buildTechnicalKey(editFormData);
    if (technicalKey) {
      const duplicatedTechnical = tools.some(
        (tool) => tool.id !== toolToEdit?.id && buildTechnicalKey(tool) === technicalKey
      );
      if (duplicatedTechnical) {
        alert('Ya existe una herramienta con la misma combinación técnica (familia + medida + unidad + especificación).');
        return;
      }
    }

    if (!toolToEdit) {
      return;
    }

    try {
      const updates = {
        name: editFormData.name.trim(),
        nomina: normalizedNomina,
        itemType: nonTraceableConsumable ? 'consumable' : 'traceable',
        description: editFormData.description,
        category: editFormData.category,
        toolFamily: editFormData.toolFamily,
        sizeValue: editFormData.sizeValue,
        sizeUnit: editFormData.sizeUnit,
        technicalSpec: editFormData.technicalSpec,
        technicalKey,
        initialCondition: editFormData.initialCondition,
        isReplaced: !!editFormData.isReplaced,
        replacedAt: editFormData.isReplaced ? (editFormData.replacedAt || null) : null,
        replacementNotes: editFormData.isReplaced ? (editFormData.replacementNotes || '') : '',
        isConsumable: nonTraceableConsumable,
        serialNumber: nonTraceableConsumable ? '' : editFormData.serialNumber.trim(),
        model: nonTraceableConsumable ? '' : editFormData.model.trim(),
        brand: nonTraceableConsumable ? '' : editFormData.brand.trim(),
        nfcEnabled: nonTraceableConsumable ? false : !!editFormData.nfcEnabled,
        nfcTagId: nonTraceableConsumable ? null : (editFormData.nfcEnabled ? normalizedNfcTagId : null),
        qrCode: nonTraceableConsumable ? null : normalizedNomina,
        stockTotal: nonTraceableConsumable ? consumableStockTotal : null,
        stockAvailable: nonTraceableConsumable ? consumableStockAvailable : null,
        consumableUnit: nonTraceableConsumable ? (editFormData.consumableUnit || 'unidad') : null,
        minStockAlert: nonTraceableConsumable ? minStockAlert : null,
        manufactureDate: editFormData.manufactureDate || null,
        expirationDate: editFormData.expirationDate || null,
      };

      if (editFormData.isReplaced) {
        updates.status = TOOL_STATUS.INACTIVE;
      } else if (editFormData.initialCondition === 'danada') {
        updates.status = TOOL_STATUS.DAMAGED;
      } else if (toolToEdit?.status === TOOL_STATUS.INACTIVE) {
        updates.status = TOOL_STATUS.AVAILABLE;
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
    const isKitTool = tool.isKit || tool.itemType === 'kit';

    const doDelete = (authorizedBy) => {
      if (isKitTool) {
        // Abrir modal especial de eliminación de kit
        const items = Array.isArray(tool.kitItems)
          ? tool.kitItems.map(i => ({ toolId: i.toolId, toolName: i.toolName || i.toolId, selected: true }))
          : [];
        setKitDeleteModal({ kit: tool, items, authorizedBy });
      } else {
        executeDeleteTool(tool.id, tool.name, authorizedBy);
      }
    };

    if (currentUser?.role === 'operator') {
      setToolToDelete(tool);
      setAccessDeniedMessage(true);
      setTimeout(() => {
        requestAdminAuth(
          (adminData) => doDelete(adminData.adminName),
          `Eliminar ${isKitTool ? 'kit' : 'herramienta'} "${tool.name}" del inventario`,
          currentUser.name
        );
        setAccessDeniedMessage(false);
      }, 1500);
    } else {
      doDelete(currentUser?.name);
    }
  };

  const executeDeleteTool = async (toolId, toolName, authorizedBy) => {
    try {
      await deleteTool(toolId);
      setTools(prev => prev.filter(t => t.id !== toolId));
      setToolToDelete(null);
      console.log(`✅ Herramienta "${toolName}" eliminada. Autorizado por: ${authorizedBy}`);
    } catch (error) {
      console.error('Error eliminando herramienta:', error);
    }
  };

  // Confirma eliminación de kit según el modo elegido
  const handleConfirmKitDelete = async (mode) => {
    if (!kitDeleteModal) return;
    setKitDeleteLoading(true);
    const { kit, items, authorizedBy } = kitDeleteModal;
    setKitDeleteModal(null);

    try {
      if (mode === 'all') {
        // Eliminar kit + todas las herramientas del kit
        for (const item of items) {
          try { await deleteTool(item.toolId); } catch (_) {}
        }
        await deleteTool(kit.id);
        setTools(prev => prev.filter(t => t.id !== kit.id && !items.some(i => i.toolId === t.id)));

      } else if (mode === 'selected') {
        // Eliminar kit + herramientas seleccionadas; las no seleccionadas se desvinculan
        const toDelete = items.filter(i => i.selected);
        const toKeep = items.filter(i => !i.selected);
        for (const item of toDelete) {
          try { await deleteTool(item.toolId); } catch (_) {}
        }
        // Desvincular las que se conservan (quitar kitId)
        for (const item of toKeep) {
          try {
            await updateTool(item.toolId, { kitId: null, kitName: null });
          } catch (_) {}
        }
        await deleteTool(kit.id);
        setTools(prev => prev
          .filter(t => t.id !== kit.id && !toDelete.some(i => i.toolId === t.id))
          .map(t => toKeep.some(i => i.toolId === t.id) ? { ...t, kitId: null, kitName: null } : t)
        );

      } else if (mode === 'kit-only') {
        // Solo eliminar el kit; las herramientas quedan en inventario sin el kit
        for (const item of items) {
          try {
            await updateTool(item.toolId, { kitId: null, kitName: null });
          } catch (_) {}
        }
        await deleteTool(kit.id);
        setTools(prev => prev
          .filter(t => t.id !== kit.id)
          .map(t => items.some(i => i.toolId === t.id) ? { ...t, kitId: null, kitName: null } : t)
        );
      }

      console.log(`✅ Kit "${kit.name}" eliminado (modo: ${mode}). Autorizado por: ${authorizedBy}`);
    } catch (error) {
      console.error('Error eliminando kit:', error);
    } finally {
      setKitDeleteLoading(false);
    }
  };

  const toggleExtraActions = (toolId) => {
    setExpandedToolId((prev) => (prev === toolId ? null : toolId));
  };

  const createConsumableNoTrace = formData.itemType === 'consumable';
  const createKitType = formData.itemType === 'kit';
  const editConsumableNoTrace = editFormData.itemType === 'consumable';

  const normalizeColumnKey = (value) =>
    String(value || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');

  const toBool = (value) => {
    const normalized = String(value || '').trim().toLowerCase();
    return ['1', 'true', 'si', 'sí', 'yes', 'y', 'x'].includes(normalized);
  };

  const getMappedCell = (row, aliases) => {
    for (const alias of aliases) {
      const cell = row[alias];
      if (cell !== undefined && cell !== null && String(cell).trim() !== '') {
        return String(cell).trim();
      }
    }
    return '';
  };

  const mapImportedRow = (rawRow) => {
    const normalizedRow = Object.entries(rawRow || {}).reduce((acc, [key, value]) => {
      acc[normalizeColumnKey(key)] = value;
      return acc;
    }, {});

    const name = getMappedCell(normalizedRow, ['name', 'nombre']);
    const serialNumber = getMappedCell(normalizedRow, ['serialnumber', 'serie', 'numerodeserie']);
    const model = getMappedCell(normalizedRow, ['model', 'modelo']);
    const brand = getMappedCell(normalizedRow, ['brand', 'marca']);

    const initialCondition =
      getMappedCell(normalizedRow, ['initialcondition', 'estadoinicial', 'condicioninicial']) || 'nueva';

    return {
      name,
      serialNumber,
      model,
      brand,
      itemType: getMappedCell(normalizedRow, ['itemtype', 'tipoitem', 'tipo']) || 'traceable',
      category: getMappedCell(normalizedRow, ['category', 'categoria']),
      toolFamily: getMappedCell(normalizedRow, ['toolfamily', 'familiatecnica', 'familia']),
      sizeValue: getMappedCell(normalizedRow, ['sizevalue', 'medida', 'tamano']),
      sizeUnit: getMappedCell(normalizedRow, ['sizeunit', 'unidadmedida', 'unidad']),
      technicalSpec: getMappedCell(normalizedRow, ['technicalspec', 'especificaciontecnica', 'especificacion']),
      description: getMappedCell(normalizedRow, ['description', 'descripcion']),
      stockTotal: getMappedCell(normalizedRow, ['stocktotal', 'stock', 'cantidad']),
      consumableUnit: getMappedCell(normalizedRow, ['consumableunit', 'unidadconsumo', 'unidad']) || 'unidad',
      minStockAlert: getMappedCell(normalizedRow, ['minstockalert', 'stockminimo', 'minimo']),
      nfcEnabled: toBool(getMappedCell(normalizedRow, ['nfcenabled', 'nfc', 'usenfc'])),
      nfcTagId: getMappedCell(normalizedRow, ['nfctagid', 'tagnfc', 'nfctag']),
      manufactureDate: getMappedCell(normalizedRow, ['manufacturedate', 'fechafabricacion']),
      expirationDate: getMappedCell(normalizedRow, ['expirationdate', 'fechacaducidad']),
      initialCondition: initialCondition.toLowerCase(),
    };
  };

  const handleImportFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) {
      return;
    }

    if (!isAdmin) {
      alert('Solo los administradores pueden importar CSV/Excel.');
      return;
    }

    setIsImportingTools(true);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      if (!rows.length) {
        alert('El archivo no contiene filas para importar.');
        return;
      }

      const existingSerials = new Set(
        tools
          .map((tool) => String(tool.serialNumber || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const existingNominas = new Set(
        tools
          .map((tool) => normalizeToolNomina(tool.nomina))
          .filter(Boolean)
      );
      const existingTechnicalKeys = new Set(
        tools
          .map((tool) => buildTechnicalKey(tool))
          .filter(Boolean)
      );

      const createdTools = [];
      const skipped = [];

      for (let i = 0; i < rows.length; i += 1) {
        const mapped = mapImportedRow(rows[i]);
        const rowNumber = i + 2;
        const isConsumableImport = String(mapped.itemType || '').trim().toLowerCase() === 'consumable';

        if (!mapped.name) {
          skipped.push(`Fila ${rowNumber}: falta nombre.`);
          continue;
        }

        const importStock = toPositiveNumber(mapped.stockTotal);
        if (isConsumableImport && importStock <= 0) {
          skipped.push(`Fila ${rowNumber}: en consumibles falta stock total (> 0).`);
          continue;
        }

        const importMinStock = toPositiveNumber(mapped.minStockAlert);

        const normalizedSerial = mapped.serialNumber.toLowerCase();
        if (normalizedSerial && existingSerials.has(normalizedSerial)) {
          skipped.push(`Fila ${rowNumber}: serie duplicada (${mapped.serialNumber}).`);
          continue;
        }

        let importNomina = generateToolNomina(mapped.name || mapped.toolFamily);
        let nominaAttempts = 0;
        while (existingNominas.has(importNomina) && nominaAttempts < 50) {
          nominaAttempts += 1;
          importNomina = generateToolNomina(`${mapped.name || mapped.toolFamily}-${nominaAttempts}`);
        }

        const importTechnicalKey = buildTechnicalKey(mapped);
        if (importTechnicalKey && existingTechnicalKeys.has(importTechnicalKey)) {
          skipped.push(`Fila ${rowNumber}: combinación técnica duplicada (${importTechnicalKey}).`);
          continue;
        }

        if (mapped.expirationDate && mapped.manufactureDate && mapped.expirationDate < mapped.manufactureDate) {
          skipped.push(`Fila ${rowNumber}: caducidad menor que fabricacion.`);
          continue;
        }

        const nfcTagId = mapped.nfcEnabled
          ? mapped.nfcTagId || generateNfcToolId(mapped.serialNumber || mapped.name)
          : null;

        const payload = {
          name: mapped.name,
          nomina: importNomina,
          itemType: isConsumableImport ? 'consumable' : 'traceable',
          serialNumber: isConsumableImport ? '' : mapped.serialNumber,
          model: isConsumableImport ? '' : mapped.model,
          brand: isConsumableImport ? '' : mapped.brand,
          category: mapped.category,
          toolFamily: mapped.toolFamily,
          sizeValue: mapped.sizeValue,
          sizeUnit: mapped.sizeUnit,
          technicalSpec: mapped.technicalSpec,
          technicalKey: importTechnicalKey,
          description: mapped.description,
          isConsumable: isConsumableImport,
          stockTotal: isConsumableImport ? importStock : null,
          stockAvailable: isConsumableImport ? importStock : null,
          consumableUnit: isConsumableImport ? (mapped.consumableUnit || 'unidad') : null,
          minStockAlert: isConsumableImport ? importMinStock : null,
          nfcEnabled: isConsumableImport ? false : mapped.nfcEnabled,
          nfcTagId: isConsumableImport ? null : nfcTagId,
          initialCondition: mapped.initialCondition || 'nueva',
          status: mapped.initialCondition === 'danada' ? TOOL_STATUS.DAMAGED : TOOL_STATUS.AVAILABLE,
          qrCode: isConsumableImport ? null : String(mapped.serialNumber || `TOOL-${Date.now().toString(36).toUpperCase()}`),
          manufactureDate: mapped.manufactureDate || null,
          expirationDate: mapped.expirationDate || null,
        };

        const created = await createTool(payload);
        createdTools.push(created);
        if (normalizedSerial) {
          existingSerials.add(normalizedSerial);
        }
        existingNominas.add(importNomina);
        if (importTechnicalKey) {
          existingTechnicalKeys.add(importTechnicalKey);
        }
      }

      if (createdTools.length > 0) {
        setTools((prev) => [...prev, ...createdTools]);
      }

      const summary = [
        `Importacion completada.`,
        `Creadas: ${createdTools.length}`,
        `Omitidas: ${skipped.length}`,
      ];

      if (skipped.length) {
        summary.push('', 'Detalles de omitidas:', ...skipped.slice(0, 8));
        if (skipped.length > 8) {
          summary.push(`...y ${skipped.length - 8} mas.`);
        }
      }

      alert(summary.join('\n'));
    } catch (error) {
      console.error('Error importando archivo:', error);
      alert('No se pudo importar el archivo CSV/Excel. Verifica el formato de columnas.');
    } finally {
      setIsImportingTools(false);
    }
  };

  if (loading) {
    return <div className="inventory-loading">Cargando inventario...</div>;
  }

  return (
    <div className="inventory">
      <div className="inventory-header">
        <h1 className="page-title">Inventario y Gestión</h1>
        <div className="inventory-header-actions">
          {isAdmin && (
            <>
              <input
                ref={importFileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                style={{ display: 'none' }}
                onChange={handleImportFileChange}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => importFileRef.current?.click()}
                disabled={isImportingTools}
              >
                {isImportingTools ? '⏳ Importando...' : '📥 Importar CSV/Excel'}
              </button>
            </>
          )}
          <button
            className="btn btn-primary"
            onClick={() => setShowForm(!showForm)}
          >
            {showForm ? '❌ Cancelar' : '➕ Nueva Herramienta'}
          </button>
        </div>
      </div>

      <div className="inventory-search">
        <div className="search-scanner-wrapper">
          <span className="search-scan-icon" title="Puedes escanear código de barras aquí">📷</span>
          <input
            ref={searchInputRef}
            className="input-field inventory-search-input"
            type="text"
            placeholder="Buscar o escanear código de barras / nómina..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                // El filtro ya reactúa en tiempo real; Enter solo enfoca resultado
                searchInputRef.current?.select();
              }
            }}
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
                <label className="input-label">Nómina herramienta</label>
                <input
                  className="input-field"
                  type="text"
                  value="Se genera automáticamente al guardar"
                  disabled
                />
              </div>
              <div className="input-group">
                <label className="input-label">Tipo de ítem *</label>
                <select
                  className="input-field"
                  value={formData.itemType}
                  onChange={e => setFormData({ ...formData, itemType: e.target.value })}
                >
                  <option value="traceable">Trazable (por unidad)</option>
                  <option value="consumable">Consumible (por cantidad)</option>
                  <option value="kit">🧰 Kit / Maletín</option>
                </select>
              </div>

              {/* ── UI DE KIT ── */}
              {createKitType && (
                <div className="input-group full-width kit-builder">
                  <label className="input-label">Herramientas en el kit</label>
                  {kitItems.map((item, idx) => (
                    <div key={idx} className="kit-item-row">
                      <input
                        type="text"
                        className="input-field kit-scan-input"
                        placeholder="📷 Escanear nómina..."
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const val = e.target.value.trim();
                            if (!val) return;
                            const found = tools.find(
                              t => (t.nomina && t.nomina === val) || (t.qrCode && t.qrCode === val)
                            );
                            if (found) {
                              const updated = [...kitItems];
                              updated[idx] = { toolId: found.id, toolName: found.name, nomina: found.nomina || '' };
                              setKitItems(updated);
                              e.target.value = '';
                            }
                          }
                        }}
                      />
                      <select
                        className="input-field kit-item-select"
                        value={item.toolId}
                        onChange={e => {
                          const selected = tools.find(t => t.id === e.target.value);
                          const updated = [...kitItems];
                          updated[idx] = {
                            toolId: e.target.value,
                            toolName: selected ? selected.name : '',
                            nomina: selected ? (selected.nomina || '') : '',
                          };
                          setKitItems(updated);
                        }}
                      >
                        <option value="">— Selecciona herramienta —</option>
                        {tools
                          .filter(t => {
                            if (t.isKit || t.itemType === 'kit' || t.itemType === 'consumable') return false;
                            // La herramienta ya seleccionada en esta fila siempre es visible
                            if (t.id === item.toolId) return true;
                            // Excluir si ya está en algún kit
                            if (toolIdsInKits.has(t.id)) return false;
                            // Excluir si ya está seleccionada en otra fila de este builder
                            if (kitItems.some((other, oIdx) => oIdx !== idx && other.toolId === t.id)) return false;
                            return true;
                          })
                          .map(t => (
                            <option key={t.id} value={t.id}>{t.name} {t.nomina ? `(${t.nomina})` : ''}</option>
                          ))
                        }
                      </select>
                      {item.toolId && (
                        <span className="kit-item-badge">✓ {item.toolName}</span>
                      )}
                      {kitItems.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-danger kit-remove-btn"
                          onClick={() => setKitItems(kitItems.filter((_, i) => i !== idx))}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn btn-secondary kit-add-btn"
                    onClick={() => setKitItems([...kitItems, { toolId: '', toolName: '', nomina: '' }])}
                  >
                    ➕ Agregar otra herramienta
                  </button>
                </div>
              )}
              {createConsumableNoTrace && (
                <div className="input-group">
                  <label className="input-label">Cantidad inicial *</label>
                  <input
                    className="input-field"
                    type="number"
                    min="1"
                    step="0.001"
                    placeholder="Ej: 50"
                    value={formData.consumableStock}
                    onChange={e => setFormData({ ...formData, consumableStock: e.target.value })}
                    required={createConsumableNoTrace}
                  />
                </div>
              )}
              {createConsumableNoTrace && (
                <>
                  <div className="input-group">
                    <label className="input-label">Unidad de consumo *</label>
                    <select
                      className="input-field"
                      value={formData.consumableUnit}
                      onChange={e => setFormData({ ...formData, consumableUnit: e.target.value })}
                    >
                      <option value="unidad">Unidad</option>
                      <option value="litro">Litro</option>
                      <option value="ml">Mililitro</option>
                      <option value="galon">Galón</option>
                      <option value="kg">Kilogramo</option>
                      <option value="g">Gramo</option>
                    </select>
                  </div>
                  <div className="input-group">
                    <label className="input-label">Stock mínimo alerta</label>
                    <input
                      className="input-field"
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder="Ej: 2"
                      value={formData.minStockAlert}
                      onChange={e => setFormData({ ...formData, minStockAlert: e.target.value })}
                    />
                  </div>
                </>
              )}
              <div className="input-group">
                <label className="input-label">Familia técnica</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: Hexagonal, Destornillador, Copa, Disco"
                  value={formData.toolFamily}
                  onChange={e => setFormData({ ...formData, toolFamily: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Medida</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: 10, 1/2, PH2, T25, 4.5"
                  value={formData.sizeValue}
                  onChange={e => setFormData({ ...formData, sizeValue: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Unidad</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: mm, in, pulg, Torx"
                  value={formData.sizeUnit}
                  onChange={e => setFormData({ ...formData, sizeUnit: e.target.value })}
                />
              </div>
              <div className="input-group full-width">
                <label className="input-label">Especificación técnica</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder="Ej: Acople 1/4, largo 150mm, disco corte acero"
                  value={formData.technicalSpec}
                  onChange={e => setFormData({ ...formData, technicalSpec: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Número de serie</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder={createConsumableNoTrace ? 'Opcional para consumibles' : 'Ej: SR-001'}
                  value={formData.serialNumber}
                  onChange={e => setFormData({ ...formData, serialNumber: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Modelo</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder={createConsumableNoTrace ? 'Opcional para consumibles' : 'Ej: XRT-900'}
                  value={formData.model}
                  onChange={e => setFormData({ ...formData, model: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Marca</label>
                <input
                  className="input-field"
                  type="text"
                  placeholder={createConsumableNoTrace ? 'Opcional para consumibles' : 'Ej: Bosch'}
                  value={formData.brand}
                  onChange={e => setFormData({ ...formData, brand: e.target.value })}
                />
              </div>
              {!createConsumableNoTrace && (
                <div className="input-group full-width">
                  <small style={{ color: '#6b7280' }}>
                    Si no tiene serie/modelo/marca, el sistema genera un codigo interno y QR para controlar la pieza.
                  </small>
                </div>
              )}
              {!createConsumableNoTrace && (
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
              )}
              {!createConsumableNoTrace && formData.nfcEnabled && (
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
              {createConsumableNoTrace && (
                <div className="input-group full-width">
                  <small style={{ color: '#6b7280' }}>
                    Consumible seleccionado: no requiere NFC ni codigo de barras.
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

            {/* ── OPCIÓN: AGREGAR A KIT EXISTENTE ── */}
            {!createKitType && (
              <div className="add-to-kit-section">
                <label className="input-label">
                  📦 Agregar esta herramienta a un kit/maletín existente
                  <span className="add-to-kit-optional"> (opcional)</span>
                </label>
                <select
                  className="input-field"
                  value={addToKitId}
                  onChange={e => setAddToKitId(e.target.value)}
                >
                  <option value="">— No agregar a ningún kit —</option>
                  {tools
                    .filter(t => t.itemType === 'kit' || t.isKit)
                    .map(t => (
                      <option key={t.id} value={t.id}>
                        🧰 {t.name}{t.nomina ? ` (${t.nomina})` : ''} — {Array.isArray(t.kitItems) ? t.kitItems.length : 0} herramientas
                      </option>
                    ))
                  }
                </select>
              </div>
            )}

            <button type="submit" className="btn btn-success">
              {createKitType ? '🧰 Registrar Kit y Generar QR' : createConsumableNoTrace ? '✅ Registrar Consumible' : '✅ Registrar y Generar Codigo de Barras'}
            </button>
          </form>
        </div>
      )}

      {/* FORMULARIO DE MANTENIMIENTO OPCIONAL */}
      {showMaintenanceForm && toolForMaintenance && (
        <div className="modal-overlay" onClick={() => setShowMaintenanceForm(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <MaintenanceForm
              tool={toolForMaintenance}
              employees={maintAssignEmployees}
              onSave={handleSaveMaintenance}
              onMarkOutOfMaintenance={() => handleMarkOutOfMaintenance(toolForMaintenance)}
            />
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
                    <label className="input-label">Nómina herramienta</label>
                    <input
                      className="input-field"
                      type="text"
                      value={toolToEdit?.nomina || 'Se asigna automáticamente'}
                      disabled
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Tipo de ítem *</label>
                    <select
                      className="input-field"
                      value={editFormData.itemType}
                      onChange={e => setEditFormData({ ...editFormData, itemType: e.target.value })}
                    >
                      <option value="traceable">Trazable (por unidad)</option>
                      <option value="consumable">Consumible (por cantidad)</option>
                    </select>
                  </div>
                  {editConsumableNoTrace && (
                    <>
                      <div className="input-group">
                        <label className="input-label">Stock total *</label>
                        <input
                          className="input-field"
                          type="number"
                          min="1"
                          step="0.001"
                          value={editFormData.consumableStockTotal}
                          onChange={e => setEditFormData({ ...editFormData, consumableStockTotal: e.target.value })}
                          required={editConsumableNoTrace}
                        />
                      </div>
                      <div className="input-group">
                        <label className="input-label">Stock disponible *</label>
                        <input
                          className="input-field"
                          type="number"
                          min="0"
                          step="0.001"
                          value={editFormData.consumableStockAvailable}
                          onChange={e => setEditFormData({ ...editFormData, consumableStockAvailable: e.target.value })}
                          required={editConsumableNoTrace}
                        />
                      </div>
                      <div className="input-group">
                        <label className="input-label">Unidad de consumo *</label>
                        <select
                          className="input-field"
                          value={editFormData.consumableUnit}
                          onChange={e => setEditFormData({ ...editFormData, consumableUnit: e.target.value })}
                        >
                          <option value="unidad">Unidad</option>
                          <option value="litro">Litro</option>
                          <option value="ml">Mililitro</option>
                          <option value="galon">Galón</option>
                          <option value="kg">Kilogramo</option>
                          <option value="g">Gramo</option>
                        </select>
                      </div>
                      <div className="input-group">
                        <label className="input-label">Stock mínimo alerta</label>
                        <input
                          className="input-field"
                          type="number"
                          min="0"
                          step="0.001"
                          value={editFormData.minStockAlert}
                          onChange={e => setEditFormData({ ...editFormData, minStockAlert: e.target.value })}
                        />
                      </div>
                    </>
                  )}
                  <div className="input-group">
                    <label className="input-label">Familia técnica</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.toolFamily}
                      onChange={e => setEditFormData({ ...editFormData, toolFamily: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Medida</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.sizeValue}
                      onChange={e => setEditFormData({ ...editFormData, sizeValue: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Unidad</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.sizeUnit}
                      onChange={e => setEditFormData({ ...editFormData, sizeUnit: e.target.value })}
                    />
                  </div>
                  <div className="input-group full-width">
                    <label className="input-label">Especificación técnica</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.technicalSpec}
                      onChange={e => setEditFormData({ ...editFormData, technicalSpec: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Serie</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.serialNumber}
                      onChange={e => setEditFormData({ ...editFormData, serialNumber: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Modelo</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.model}
                      onChange={e => setEditFormData({ ...editFormData, model: e.target.value })}
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Marca</label>
                    <input
                      className="input-field"
                      type="text"
                      value={editFormData.brand}
                      onChange={e => setEditFormData({ ...editFormData, brand: e.target.value })}
                    />
                  </div>
                  {!editConsumableNoTrace && (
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
                  )}
                  {!editConsumableNoTrace && editFormData.nfcEnabled && (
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
                  {editConsumableNoTrace && (
                    <div className="input-group full-width">
                      <small style={{ color: '#6b7280' }}>
                        Consumible seleccionado: no requiere NFC ni codigo de barras.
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
                    <label className="input-label">¿Fue reemplazada?</label>
                    <select
                      className="input-field"
                      value={editFormData.isReplaced ? 'si' : 'no'}
                      onChange={e =>
                        setEditFormData({
                          ...editFormData,
                          isReplaced: e.target.value === 'si',
                          replacedAt: e.target.value === 'si' ? editFormData.replacedAt : '',
                          replacementNotes: e.target.value === 'si' ? editFormData.replacementNotes : '',
                        })
                      }
                    >
                      <option value="no">No</option>
                      <option value="si">Sí</option>
                    </select>
                  </div>
                  {editFormData.isReplaced && (
                    <>
                      <div className="input-group">
                        <label className="input-label">Fecha de reemplazo *</label>
                        <input
                          className="input-field"
                          type="date"
                          value={editFormData.replacedAt}
                          onChange={e => setEditFormData({ ...editFormData, replacedAt: e.target.value })}
                          required={editFormData.isReplaced}
                        />
                      </div>
                      <div className="input-group full-width">
                        <label className="input-label">Notas de reemplazo</label>
                        <input
                          className="input-field"
                          type="text"
                          value={editFormData.replacementNotes}
                          onChange={e => setEditFormData({ ...editFormData, replacementNotes: e.target.value })}
                          placeholder="Ej: Reemplazada por desgaste, enviada a baja"
                        />
                      </div>
                    </>
                  )}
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
          Todas ({tools.filter(t => !toolIdsInKits.has(t.id)).length})
        </button>
        <button
          className={`filter-btn ${filter === TOOL_STATUS.AVAILABLE ? 'active' : ''}`}
          onClick={() => setFilter(TOOL_STATUS.AVAILABLE)}
        >
          🟢 Disponibles ({tools.filter(t => !toolIdsInKits.has(t.id) && t.status === TOOL_STATUS.AVAILABLE).length})
        </button>
        <button
          className={`filter-btn ${filter === TOOL_STATUS.IN_USE ? 'active' : ''}`}
          onClick={() => setFilter(TOOL_STATUS.IN_USE)}
        >
          🟡 En Uso ({tools.filter(t => !toolIdsInKits.has(t.id) && t.status === TOOL_STATUS.IN_USE).length})
        </button>
        <button
          className={`filter-btn ${filter === TOOL_STATUS.DAMAGED ? 'active' : ''}`}
          onClick={() => setFilter(TOOL_STATUS.DAMAGED)}
        >
          🔴 Dañadas ({tools.filter(t => !toolIdsInKits.has(t.id) && t.status === TOOL_STATUS.DAMAGED).length})
        </button>
        <button
          className={`filter-btn ${filter === 'needs-maintenance' ? 'active' : ''}`}
          onClick={() => setFilter('needs-maintenance')}
          style={tools.filter(t => t.needsMaintenance).length > 0 ? { borderColor: '#f59e0b', color: '#b45309', fontWeight: 700 } : {}}
        >
          🔧 Mantenimiento Crítico ({tools.filter(t => t.needsMaintenance).length})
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
            <div key={tool.id} className={`tool-card${removingMaintIds.has(tool.id) ? ' tool-card-exit' : ''}${tool.needsMaintenance ? ' tool-card-needs-maint' : ''}`}>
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
                {(tool.itemType === 'kit' || tool.isKit) ? (
                  <>
                    <p><strong>Tipo:</strong> 🧰 Kit / Maletín</p>
                    {(() => {
                      const items = Array.isArray(tool.kitItems) ? tool.kitItems : [];
                      const total = items.length;
                      const inUseCount = items.filter(item => {
                        const t = tools.find(t2 => t2.id === item.toolId);
                        return t && t.status === TOOL_STATUS.IN_USE;
                      }).length;
                      return (
                        <p>
                          <strong>Herramientas:</strong> {total} item{total !== 1 ? 's' : ''}
                          {total > 0 && inUseCount > 0 && (
                            <span style={{ marginLeft: '8px', color: '#d97706', fontWeight: 700 }}>
                              · {inUseCount}/{total} en uso
                            </span>
                          )}
                          {total > 0 && inUseCount === 0 && (
                            <span style={{ marginLeft: '8px', color: '#16a34a', fontWeight: 600 }}>
                              · todas disponibles
                            </span>
                          )}
                        </p>
                      );
                    })()}
                  </>
                ) : resolveConsumableType(tool) ? (
                  <>
                    <p><strong>Tipo:</strong> Consumible</p>
                    <p><strong>Stock disponible:</strong> {formatQuantity(tool.stockAvailable)} {tool.consumableUnit || 'unidad'}</p>
                    <p><strong>Stock total:</strong> {formatQuantity(tool.stockTotal)} {tool.consumableUnit || 'unidad'}</p>
                    {toPositiveNumber(tool.minStockAlert) > 0 && (
                      <p>
                        <strong>Stock mínimo:</strong> {formatQuantity(tool.minStockAlert)} {tool.consumableUnit || 'unidad'}
                      </p>
                    )}
                    {toPositiveNumber(tool.minStockAlert) > 0 && toPositiveNumber(tool.stockAvailable) <= toPositiveNumber(tool.minStockAlert) && (
                      <p><strong>Alerta:</strong> ⚠️ Stock bajo</p>
                    )}
                  </>
                ) : (
                  <p><strong>Tipo:</strong> Trazable</p>
                )}
                {tool.toolFamily && <p><strong>Familia:</strong> {tool.toolFamily}</p>}
                {(tool.sizeValue || tool.sizeUnit) && <p><strong>Medida:</strong> {`${tool.sizeValue || ''} ${tool.sizeUnit || ''}`.trim()}</p>}
                {tool.technicalSpec && <p><strong>Especificación:</strong> {tool.technicalSpec}</p>}
                {tool.isReplaced && (
                  <>
                    <p><strong>Reemplazada:</strong> Sí</p>
                    <p><strong>Fecha reemplazo:</strong> {formatToolDate(tool.replacedAt)}</p>
                    {tool.replacementNotes ? <p><strong>Nota reemplazo:</strong> {tool.replacementNotes}</p> : null}
                  </>
                )}
                {tool.nfcEnabled && <p><strong>NFC:</strong> {tool.nfcTagId || 'Sin tag'}</p>}
                <p><strong>Estado Inicial:</strong> {tool.initialCondition || 'No definido'}</p>
                {tool.status === TOOL_STATUS.DAMAGED && (
                  <p><strong>Bloqueo:</strong> ⛔ BLOQUEADA POR DANO (requiere reparacion)</p>
                )}
                <p><strong>Fabricación:</strong> {formatToolDate(tool.manufactureDate)}</p>
                <p><strong>Caducidad:</strong> {formatToolDate(tool.expirationDate)}</p>
                {tool.description && <p><strong>Descripción:</strong> {tool.description}</p>}
              </div>
              <div className="tool-actions">
                {(tool.itemType === 'kit' || tool.isKit) && (
                  <button
                    className="btn btn-small btn-kit-members"
                    onClick={() => setExpandedKitId(expandedKitId === tool.id ? null : tool.id)}
                  >
                    🧰 Herramientas ({Array.isArray(tool.kitItems) ? tool.kitItems.length : 0})
                  </button>
                )}
                <button
                  className="btn btn-small btn-secondary btn-more-actions"
                  onClick={() => toggleExtraActions(tool.id)}
                >
                  {expandedToolId === tool.id ? '▲ Ocultar acciones' : '▼ Ver acciones'}
                </button>
              </div>

              {expandedKitId === tool.id && (tool.itemType === 'kit' || tool.isKit) && (
                <div className="kit-members-panel">
                  <h4 className="kit-members-title">🧰 Herramientas en este kit</h4>
                  {Array.isArray(tool.kitItems) && tool.kitItems.length > 0 ? (
                    <ul className="kit-members-list">
                      {tool.kitItems.map((item, i) => (
                        <li key={i} className="kit-member-item">
                          <span className="kit-member-name">{item.toolName || item.nomina || 'Sin nombre'}</span>
                          {item.nomina && <span className="kit-member-nomina">Nómina: {item.nomina}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="kit-members-empty">Este kit no tiene herramientas asignadas.</p>
                  )}
                </div>
              )}

              {expandedToolId === tool.id && (
                <div className="tool-actions extra-actions">
                  {!(tool.itemType === 'kit' || tool.isKit) && (
                    <button
                      className="btn btn-small btn-info"
                      onClick={() => handleOpenMaintenance(tool)}
                    >
                      🛠️ Mantenimiento
                    </button>
                  )}
                  {!(tool.itemType === 'kit' || tool.isKit) && tool.needsMaintenance && (
                    <>
                      <button
                        className="btn btn-small btn-warning"
                        onClick={() => handleOpenMaintAssign(tool)}
                      >
                        👷 Iniciar Mantenimiento
                      </button>
                      <button
                        className="btn btn-small btn-success"
                        onClick={() => handleCompleteMaintenance(tool)}
                      >
                        ✅ Mantenimiento Completado
                      </button>
                    </>
                  )}
                  {resolveConsumableType(tool) && (
                    <button
                      className="btn btn-small btn-secondary"
                      onClick={() => handleOpenConsumption(tool)}
                    >
                      ➖ Registrar consumo
                    </button>
                  )}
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
                  {(tool.itemType === 'kit' || tool.isKit) && (
                    <button
                      className="btn btn-small btn-kit-edit"
                      onClick={() => handleOpenKitEdit(tool)}
                    >
                      🧰 Editar Kit
                    </button>
                  )}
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

      {/* MODAL EDITAR KIT */}
      {showKitEditModal && kitToEdit && (
        <div className="modal-overlay" onClick={() => { setShowKitEditModal(false); setKitEditMaintenanceTool(null); }}>
          <div className="modal kit-edit-modal" onClick={e => e.stopPropagation()}>
            <div className="kit-edit-header">
              <h2>🧰 Editar Kit: {kitToEdit.name}</h2>
              <button className="modal-close-btn" onClick={() => { setShowKitEditModal(false); setKitEditMaintenanceTool(null); }}>✕</button>
            </div>

            <div className="kit-edit-body">
              {/* Nombre y descripción */}
              <div className="kit-edit-meta-row">
                <div className="input-group kit-edit-name-group">
                  <label className="input-label">Nombre del kit *</label>
                  <input
                    className="input-field"
                    type="text"
                    value={kitEditName}
                    onChange={e => setKitEditName(e.target.value)}
                  />
                </div>
                <div className="input-group kit-edit-desc-group">
                  <label className="input-label">Descripción</label>
                  <input
                    className="input-field"
                    type="text"
                    placeholder="Descripción opcional..."
                    value={kitEditDescription}
                    onChange={e => setKitEditDescription(e.target.value)}
                  />
                </div>
              </div>

              {/* Lista de herramientas */}
              <div className="kit-edit-items-section">
                <div className="kit-edit-items-header">
                  <label className="input-label">Herramientas en el kit ({editKitItems.filter(i => i.toolId).length})</label>
                  <input
                    type="text"
                    className="input-field kit-edit-tool-search"
                    placeholder="🔍 Buscar herramienta por nombre..."
                    value={kitEditToolSearch}
                    onChange={e => setKitEditToolSearch(e.target.value)}
                  />
                </div>

                {editKitItems.map((item, idx) => (
                  <div key={idx} className="kit-edit-item-block">
                    {/* Fila de selección */}
                    <div className="kit-item-row">
                      <input
                        type="text"
                        className="input-field kit-scan-input"
                        placeholder="📷 Escanear o buscar..."
                        value={item.scanText || ''}
                        onChange={e => {
                          const updated = [...editKitItems];
                          updated[idx] = { ...item, scanText: e.target.value };
                          setEditKitItems(updated);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const val = (item.scanText || '').trim();
                            if (!val) return;
                            const found = tools.find(
                              t => (t.nomina && t.nomina === val) || (t.qrCode && t.qrCode === val)
                            );
                            if (found) {
                              const updated = [...editKitItems];
                              updated[idx] = { toolId: found.id, toolName: found.name, nomina: found.nomina || '', scanText: '' };
                              setEditKitItems(updated);
                            }
                          }
                        }}
                      />
                      <select
                        className="input-field kit-item-select"
                        value={item.toolId}
                        onChange={e => {
                          const selected = tools.find(t => t.id === e.target.value);
                          const updated = [...editKitItems];
                          updated[idx] = {
                            toolId: e.target.value,
                            toolName: selected ? selected.name : '',
                            nomina: selected ? (selected.nomina || '') : '',
                            scanText: '',
                          };
                          setEditKitItems(updated);
                          // Reset ficha si cambió la herramienta
                          if (kitEditMaintenanceTool?.toolId === item.toolId) setKitEditMaintenanceTool(null);
                        }}
                      >
                        <option value="">— Selecciona herramienta —</option>
                        {tools
                          .filter(t => {
                            if (t.isKit || t.itemType === 'kit') return false;
                            // La herramienta ya seleccionada en esta fila siempre es visible
                            if (t.id === item.toolId) return true;
                            // Ocultar herramientas ya usadas en otras filas de este kit
                            if (editKitItems.some((other, oIdx) => oIdx !== idx && other.toolId === t.id)) return false;
                            // Ocultar herramientas que pertenecen a OTRO kit distinto al que se edita
                            if (toolIdsInKits.has(t.id)) {
                              const belongsToThisKit = Array.isArray(kitToEdit?.kitItems) &&
                                kitToEdit.kitItems.some(ki => ki.toolId === t.id);
                              if (!belongsToThisKit) return false;
                            }
                            // Filtrar por texto del input de esta fila (o por el buscador global del modal)
                            const rowSearch = (item.scanText || '').trim();
                            const globalSearch = kitEditToolSearch.trim();
                            const searchTerm = rowSearch || globalSearch;
                            if (!searchTerm) return true;
                            return (
                              (t.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                              (t.nomina || '').toLowerCase().includes(searchTerm.toLowerCase())
                            );
                          })
                          .map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name}{t.nomina ? ` (${t.nomina})` : ''}{t.itemType === 'consumable' ? ' 📦' : ''}
                            </option>
                          ))
                        }
                      </select>
                      {item.toolId && (
                        <span className="kit-item-badge">✓ {item.toolName}</span>
                      )}
                      {/* Botón ficha de mantenimiento (solo herramientas trazables) */}
                      {item.toolId && (() => {
                        const resolvedTool = tools.find(t => t.id === item.toolId);
                        const isConsumable = resolvedTool && (resolvedTool.itemType === 'consumable' || resolvedTool.isConsumable);
                        if (isConsumable) return null;
                        const isOpen = kitEditMaintenanceTool === item.toolId;
                        return (
                          <button
                            type="button"
                            className={`btn btn-small kit-edit-maint-btn${isOpen ? ' active' : ''}`}
                            title="Ficha de mantenimiento"
                            onClick={() => setKitEditMaintenanceTool(isOpen ? null : item.toolId)}
                          >
                            🛠️
                          </button>
                        );
                      })()}
                      {editKitItems.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-danger kit-remove-btn"
                          onClick={() => {
                            if (kitEditMaintenanceTool === item.toolId) setKitEditMaintenanceTool(null);
                            setEditKitItems(editKitItems.filter((_, i) => i !== idx));
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    {/* Ficha de mantenimiento expandible */}
                    {kitEditMaintenanceTool === item.toolId && (() => {
                      const resolvedTool = tools.find(t => t.id === item.toolId);
                      if (!resolvedTool) return null;
                      return (
                        <div className="kit-edit-maint-panel">
                          <MaintenanceForm
                            tool={resolvedTool}
                            onSave={async (data) => {
                              const prevTarget = toolForMaintenance;
                              setToolForMaintenance(resolvedTool);
                              // Reusar handleSaveMaintenance con la herramienta correcta
                              try {
                                await appendToolHistory(resolvedTool.id, {
                                  type: 'maintenance',
                                  userName: currentUser?.name || 'Sistema',
                                  userNomina: currentUser?.nomina || 'N/A',
                                  maintenanceRecord: {
                                    technician: data.technician || '',
                                    materials: data.materials || '',
                                    issue: data.issue || '',
                                    fixed: data.fixed || '',
                                    finalState: data.finalState || '',
                                    tool: {
                                      name: resolvedTool.name || '',
                                      serialNumber: resolvedTool.serialNumber || '',
                                      model: resolvedTool.model || '',
                                      brand: resolvedTool.brand || '',
                                    },
                                  },
                                  notes: `Tecnico: ${data.technician}. Falla: ${data.issue}. Estado final: ${data.finalState}.`,
                                });
                                setKitEditMaintenanceTool(null);
                                setToolForMaintenance(prevTarget);
                                return true;
                              } catch {
                                alert('No se pudo guardar la ficha.');
                                setToolForMaintenance(prevTarget);
                                return false;
                              }
                            }}
                          />
                        </div>
                      );
                    })()}
                  </div>
                ))}

                <button
                  type="button"
                  className="btn btn-secondary kit-add-btn"
                  onClick={() => setEditKitItems([...editKitItems, { toolId: '', toolName: '', nomina: '' }])}
                >
                  ➕ Agregar herramienta
                </button>
              </div>
            </div>

            <div className="kit-edit-footer">
              <button className="btn btn-secondary" onClick={() => { setShowKitEditModal(false); setKitEditMaintenanceTool(null); }}>
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                onClick={handleSaveKitEdit}
                disabled={kitEditSaving}
              >
                {kitEditSaving ? '⏳ Guardando...' : '💾 Guardar Kit'}
              </button>
            </div>
          </div>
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
                      {entry.type === 'consumption' && (
                        <p>
                          <strong>Consumo:</strong> {formatQuantity(entry.consumedAmount)} {entry.unit || 'unidad'} | Antes: {formatQuantity(entry.stockBefore)} | Después: {formatQuantity(entry.stockAfter)}
                        </p>
                      )}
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

      {showConsumptionModal && toolForConsumption && (
        <div className="modal-overlay" onClick={() => setShowConsumptionModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">Registrar consumo</div>
            <div className="modal-body">
              <p><strong>Producto:</strong> {toolForConsumption.name}</p>
              <p>
                <strong>Disponible:</strong> {formatQuantity(toolForConsumption.stockAvailable)} {toolForConsumption.consumableUnit || 'unidad'}
              </p>
              <div className="input-group">
                <label className="input-label">Cantidad consumida *</label>
                <input
                  className="input-field"
                  type="number"
                  min="0"
                  step="0.001"
                  value={consumptionData.amount}
                  onChange={(e) => setConsumptionData((prev) => ({ ...prev, amount: e.target.value }))}
                />
              </div>
              <div className="input-group">
                <label className="input-label">Nota (opcional)</label>
                <textarea
                  className="input-field"
                  rows="3"
                  placeholder="Ej: Cambio de aceite motor camioneta 3"
                  value={consumptionData.notes}
                  onChange={(e) => setConsumptionData((prev) => ({ ...prev, notes: e.target.value }))}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowConsumptionModal(false)}>
                Cancelar
              </button>
              <button className="btn btn-success" onClick={handleRegisterConsumption}>
                Guardar consumo
              </button>
            </div>
          </div>
        </div>
      )}


      {/* MODAL ASIGNACIÓN DE MANTENIMIENTO */}
      {maintAssignModal && (
        <div className="modal-overlay" onClick={() => !maintAssignLoading && setMaintAssignModal(null)}>
          <div className="modal kit-delivery-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="kit-delivery-header">
              <h2>👷 Iniciar Mantenimiento: <strong>{maintAssignModal.tool.name}</strong></h2>
              <button className="modal-close-btn" onClick={() => setMaintAssignModal(null)} disabled={maintAssignLoading}>✕</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '0.5rem 0 1rem' }}>
              {/* Operador responsable */}
              <div>
                <label className="kit-delivery-label">Operador Responsable</label>
                <select
                  className="input-field"
                  value={maintAssignForm.operatorId}
                  onChange={e => setMaintAssignForm(prev => ({ ...prev, operatorId: e.target.value }))}
                >
                  <option value="">— Selecciona un operador —</option>
                  {maintAssignEmployees.map(emp => (
                    <option key={emp.firestoreDocId || emp.id} value={emp.firestoreDocId || emp.id}>
                      {emp.name}{emp.nomina ? ` (${emp.nomina})` : ''}{emp.role === 'admin' ? ' 🔑' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Fecha de inicio */}
              <div>
                <label className="kit-delivery-label">Fecha de Inicio</label>
                <input
                  type="date"
                  className="input-field"
                  value={maintAssignForm.startDate}
                  onChange={e => setMaintAssignForm(prev => ({ ...prev, startDate: e.target.value }))}
                />
              </div>

              {/* Notas técnicas */}
              <div>
                <label className="kit-delivery-label">Notas Técnicas</label>
                <textarea
                  className="input-field"
                  rows={3}
                  placeholder="Describe qué se va a reparar o revisar…"
                  value={maintAssignForm.notes}
                  onChange={e => setMaintAssignForm(prev => ({ ...prev, notes: e.target.value }))}
                  style={{ resize: 'vertical' }}
                />
              </div>
            </div>

            <div className="kit-delivery-footer">
              <button className="btn btn-secondary" onClick={() => setMaintAssignModal(null)} disabled={maintAssignLoading}>
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                onClick={handleConfirmMaintAssign}
                disabled={maintAssignLoading || !maintAssignForm.operatorId || !maintAssignForm.startDate}
              >
                {maintAssignLoading ? '⏳ Asignando…' : '✅ Asignar y notificar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ELIMINACIÓN DE KIT */}
      {kitDeleteModal && (
        <div className="modal-overlay" onClick={() => !kitDeleteLoading && setKitDeleteModal(null)}>
          <div className="modal kit-delivery-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="kit-delivery-header">
              <h2>🗑️ Eliminar kit: <strong>{kitDeleteModal.kit.name}</strong></h2>
              <button className="modal-close-btn" onClick={() => setKitDeleteModal(null)} disabled={kitDeleteLoading}>✕</button>
            </div>
            <p className="kit-delivery-subtitle">
              ¿Qué deseas hacer con las herramientas que pertenecen a este kit?
            </p>

            {/* Opción 1: solo el kit */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', margin: '1rem 0' }}>
              <button
                className="btn btn-secondary"
                style={{ textAlign: 'left', padding: '0.75rem 1rem' }}
                onClick={() => handleConfirmKitDelete('kit-only')}
                disabled={kitDeleteLoading}
              >
                <strong>📦 Solo eliminar el kit</strong>
                <br />
                <span style={{ fontSize: '0.83rem', opacity: 0.8 }}>
                  Las herramientas quedan en el inventario como ítems independientes.
                </span>
              </button>

              {/* Opción 2: seleccionar cuáles eliminar (solo si hay herramientas) */}
              {kitDeleteModal.items.length > 0 && (
                <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: '0.75rem 1rem' }}>
                  <strong>☑️ Seleccionar qué herramientas también eliminar</strong>
                  <p style={{ fontSize: '0.83rem', opacity: 0.8, margin: '0.3rem 0 0.6rem' }}>
                    Marca las que quieres borrar. Las desmarcadas quedarán en el inventario.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: 200, overflowY: 'auto' }}>
                    {kitDeleteModal.items.map((item, idx) => (
                      <label key={item.toolId} className="kit-delivery-checkbox-label">
                        <input
                          type="checkbox"
                          className="kit-delivery-checkbox"
                          checked={!!item.selected}
                          onChange={e => {
                            const updated = [...kitDeleteModal.items];
                            updated[idx] = { ...item, selected: e.target.checked };
                            setKitDeleteModal(prev => ({ ...prev, items: updated }));
                          }}
                        />
                        <span className="kit-delivery-item-name">{item.toolName}</span>
                      </label>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
                    <button type="button" className="btn btn-small btn-secondary"
                      onClick={() => setKitDeleteModal(prev => ({ ...prev, items: prev.items.map(i => ({ ...i, selected: true })) }))}>
                      Seleccionar todo
                    </button>
                    <button type="button" className="btn btn-small btn-secondary"
                      onClick={() => setKitDeleteModal(prev => ({ ...prev, items: prev.items.map(i => ({ ...i, selected: false })) }))}>
                      Ninguna
                    </button>
                    <button
                      className="btn btn-small btn-danger"
                      style={{ marginLeft: 'auto' }}
                      onClick={() => handleConfirmKitDelete('selected')}
                      disabled={kitDeleteLoading}
                    >
                      {kitDeleteLoading ? '⏳ Eliminando…' : `🗑️ Eliminar seleccionadas + kit`}
                    </button>
                  </div>
                </div>
              )}

              {/* Opción 3: eliminar todo */}
              {kitDeleteModal.items.length > 0 && (
                <button
                  className="btn btn-danger"
                  style={{ textAlign: 'left', padding: '0.75rem 1rem' }}
                  onClick={() => handleConfirmKitDelete('all')}
                  disabled={kitDeleteLoading}
                >
                  <strong>🗑️ Eliminar kit y TODAS sus herramientas</strong>
                  <br />
                  <span style={{ fontSize: '0.83rem', opacity: 0.85 }}>
                    Se borran permanentemente {kitDeleteModal.items.length} herramienta(s) del inventario.
                  </span>
                </button>
              )}
            </div>

            <div className="kit-delivery-footer" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setKitDeleteModal(null)} disabled={kitDeleteLoading}>
                Cancelar
              </button>
            </div>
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
        onClose={closeAuthModal}
        onSuccess={verifyAdminQR}
        actionDescription={`Eliminar herramienta "${toolToDelete?.name}" del inventario`}
        onRequestPhoneApproval={requestAdminApprovalFromPhone}
        remoteApprovalState={remoteApprovalState}
      />
    </div>
  );
};

export default Inventory;
