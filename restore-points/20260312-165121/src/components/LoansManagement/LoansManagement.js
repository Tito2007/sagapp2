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
  getToolByName,
  getAllTools,
  getEmployeeByNomina,
  getEmployeeByReferenceId,
  getEmployeeByQrId,
  getActiveLoansByNomina,
  getActiveLoanByToolId,
  logAction,
} from '../../services/firebaseService';
import { isValidQRCode, TOOL_STATUS, LOAN_STATUS } from '../../utils/validators';
import { validateAdminCredential } from '../../utils/adminAuth';
import { sendAllToolsReturnedMessage } from '../../services/messagingService';
import QRFlash from '../Shared/QRFlash';
import './LoansManagement.css';

const DEFAULT_RETURN_DATA = {
  condition: '',
  damageNotes: '',
  usageIncidentNotes: '',
  consumableReturnedQty: 0,
  consumableDamagedQty: 0,
  consumableLostQty: 0,
  consumableUsedQty: 0,
};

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
  const [returnData, setReturnData] = useState(DEFAULT_RETURN_DATA);
  const [showConsumableLoanModal, setShowConsumableLoanModal] = useState(false);
  const [pendingConsumableTool, setPendingConsumableTool] = useState(null);
  const [consumableLoanQty, setConsumableLoanQty] = useState(1);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [kioskMode, setKioskMode] = useState(false);
  const [flash, setFlash] = useState({ result: null, text: '' });
  const [kitLoanResult, setKitLoanResult] = useState(null); // { kitName, ok: [], failed: [] }
  const [kitDeliveryModal, setKitDeliveryModal] = useState(null); // { user, kit, items: [] }
  const [kitDeliveryLoading, setKitDeliveryLoading] = useState(false);
  const [kitReturnModal, setKitReturnModal] = useState(null); // { user, kit, items: [] }
  const [kitReturnLoading, setKitReturnLoading] = useState(false);
  const [kitReturnScanInput, setKitReturnScanInput] = useState('');
  const [allKits, setAllKits] = useState([]); // kits cargados al montar, para lookup de pertenencia
  const qrRef = useRef(null);

  const triggerFlash = (type, text) => {
    setFlash({ result: type, text: text || '' });
  };

  // Precarga los kits para poder detectar a qué kit pertenece una herramienta al escanearla
  useEffect(() => {
    getAllTools()
      .then(ts => setAllKits(ts.filter(t => t.isKit || t.itemType === 'kit')))
      .catch(() => {});
  }, []);

  // Devuelve el kit al que pertenece la herramienta, o null si no pertenece a ninguno
  const findKitForTool = (toolId) =>
    allKits.find(k =>
      Array.isArray(k.kitItems) && k.kitItems.some(i => i.toolId === toolId)
    ) || null;

  useEffect(() => {
    qrRef.current?.focus();
  }, []);

  // Atajo Ctrl+B: enfocar escáner
  useEffect(() => {
    const handleFocusScanner = () => qrRef.current?.focus();
    window.addEventListener('focusLoanScanner', handleFocusScanner);
    return () => window.removeEventListener('focusLoanScanner', handleFocusScanner);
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

  // Envía mensaje de agradecimiento si el usuario ya no tiene préstamos activos
  const maybeSendAllReturnedMessage = async (loans, user) => {
    const phone = user?.phone || user?.whatsapp;
    if (loans.length === 0 && phone) {
      sendAllToolsReturnedMessage({ name: user.name, phone }).catch(() => {});
    }
  };

  const isConsumableTool = (tool) => {
    if (!tool) return false;
    if (tool.itemType === 'consumable') return true;
    if (tool.itemType === 'traceable') return false;
    if (tool.isConsumable === true) return true;
    const text = `${tool.name || ''} ${tool.category || ''}`.toLowerCase();
    const isGlovesException = /guante|nitrilo|caucho/.test(text);
    const isConsumable = /trapo|wipe|lija|toalla|pano|paño|consumible/.test(text);
    return isConsumable && !isGlovesException;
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

  const getConsumableUnit = (tool, loan = null) => {
    return (loan?.consumableUnit || tool?.consumableUnit || 'unidad').toLowerCase();
  };

  const getQtyStepByUnit = (unit) => (unit === 'unidad' ? 1 : 0.001);

  const shouldDeferConsumableQtyToReturn = (tool, loan = null) => {
    const unit = getConsumableUnit(tool, loan);
    const deferredFlag = Boolean(loan?.quantityDeferredAtReturn);
    return unit !== 'unidad' && (deferredFlag || toPositiveNumber(loan?.quantityRequested || 0) <= 0);
  };

  const normalizeQtyByUnit = (value, unit) => {
    if (unit === 'unidad') {
      return Math.max(0, Math.round(toPositiveNumber(value)));
    }
    return toPositiveNumber(value);
  };

  const getConsumableLoanMetrics = (tool, loan, returnState = DEFAULT_RETURN_DATA) => {
    const unit = getConsumableUnit(tool, loan);
    const deferredToReturn = shouldDeferConsumableQtyToReturn(tool, loan);
    const requested = toPositiveNumber(loan?.quantityRequested || 0);
    const alreadyReturned = toPositiveNumber(loan?.quantityReturned || 0);
    const alreadyDamaged = toPositiveNumber(loan?.quantityDamaged || 0);
    const alreadyLost = toPositiveNumber(loan?.quantityLost || 0);
    const pendingBefore = Math.max(0, Math.round((requested - alreadyReturned - alreadyDamaged - alreadyLost) * 1000) / 1000);

    const returnedInput = normalizeQtyByUnit(returnState?.consumableReturnedQty || 0, unit);
    const damagedInput = normalizeQtyByUnit(returnState?.consumableDamagedQty || 0, unit);
    const lostInput = normalizeQtyByUnit(returnState?.consumableLostQty || 0, unit);
    const usedInput = normalizeQtyByUnit(returnState?.consumableUsedQty || 0, unit);
    const totalProcessed = returnedInput + damagedInput + lostInput;
    const pendingAfter = Math.max(0, Math.round((pendingBefore - totalProcessed) * 1000) / 1000);

    const consumedApprox = Math.max(0, Math.round((pendingBefore - returnedInput) * 1000) / 1000);
    const currentAvailable = getConsumableStockAvailable(tool);
    const estimatedStockAfter = deferredToReturn
      ? Math.max(0, Math.round((currentAvailable - usedInput) * 1000) / 1000)
      : Math.max(0, Math.round((currentAvailable + returnedInput) * 1000) / 1000);
    const minAlert = toPositiveNumber(tool?.minStockAlert || 0);
    const reachedMin = minAlert > 0 && estimatedStockAfter <= minAlert;

    return {
      unit,
      requested,
      deferredToReturn,
      pendingBefore,
      returnedInput,
      damagedInput,
      lostInput,
      usedInput,
      consumedApprox,
      totalProcessed,
      pendingAfter,
      estimatedStockAfter,
      minAlert,
      reachedMin,
    };
  };

  const getConsumableStockAvailable = (tool) => {
    if (!tool) return 0;
    const available = Number(tool.stockAvailable);
    if (Number.isFinite(available)) {
      return Math.max(0, Math.round(available * 1000) / 1000);
    }
    return 0;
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

    const bySerialOrId = await getToolBySerialOrId(trimmed);
    if (bySerialOrId) return bySerialOrId;

    return getToolByName(trimmed);
  };

  // Registra préstamo de cada herramienta dentro de un kit
  // deliveryItems: array con { toolId, qty, novelty } pre-capturados en el modal
  const handleKitLoan = async (user, kit, deliveryItems = null) => {
    const items = Array.isArray(kit.kitItems) ? kit.kitItems : [];
    if (items.length === 0) {
      setMessage(`⚠️ El kit "${kit.name}" no tiene herramientas configuradas.`);
      triggerFlash('warning', 'Kit vacío');
      return;
    }

    const allTools = await getAllTools();
    const toolMap = Object.fromEntries(allTools.map(t => [t.id, t]));

    const ok = [];
    const failed = [];

    for (const item of items) {
      const tool = toolMap[item.toolId];
      if (!tool) { failed.push({ name: item.toolName || item.toolId, reason: 'No encontrada' }); continue; }

      const deliveryItem = deliveryItems?.find(d => d.toolId === item.toolId);

      // Si hay deliveryItems y este no está seleccionado, omitirlo (préstamo parcial)
      if (deliveryItems && deliveryItem && deliveryItem.selected === false) continue;

      const itemIsConsumable = isConsumableTool(tool);

      // Consumibles: verificar stock; trazables: verificar disponibilidad
      if (!itemIsConsumable && tool.status !== TOOL_STATUS.AVAILABLE) {
        failed.push({ name: tool.name, reason: `No disponible (${tool.status})` });
        continue;
      }

      const qty = itemIsConsumable
        ? Math.max(0.001, toPositiveNumber(deliveryItem?.qty ?? 1))
        : 1;

      if (itemIsConsumable) {
        const available = getConsumableStockAvailable(tool);
        if (available < qty) {
          failed.push({ name: tool.name, reason: `Stock insuficiente (${available} ${tool.consumableUnit || 'unidad'} disponible)` });
          continue;
        }
      }

      const novelty = (deliveryItem?.novelty || '').trim();

      try {
        const loanId = await createLoan({
          userId: user.id || user.firestoreDocId || user.nomina,
          userNomina: user.nomina,
          userName: user.name,
          toolId: tool.id,
          toolNomina: tool.nomina || null,
          toolName: tool.name,
          isConsumable: itemIsConsumable,
          consumableUnit: itemIsConsumable ? getConsumableUnit(tool) : null,
          quantityRequested: qty,
          quantityReturned: 0,
          status: LOAN_STATUS.ACTIVE,
          kitId: kit.id,
          kitName: kit.name,
          notes: novelty || null,
        });

        if (itemIsConsumable) {
          const newAvailable = Math.max(0, Math.round((getConsumableStockAvailable(tool) - qty) * 1000) / 1000);
          await updateTool(tool.id, { stockAvailable: newAvailable, currentUser: user.nomina, lastUser: user.nomina });
        } else {
          await updateTool(tool.id, { status: TOOL_STATUS.IN_USE, currentUser: user.nomina, lastUser: user.nomina });
        }

        if (novelty) {
          await appendToolHistory(tool.id, {
            type: 'NOVEDAD_PRESTAMO',
            notes: novelty,
            user: user.name,
            userNomina: user.nomina,
            createdAt: new Date().toISOString(),
          });
        }

        await logAction('LOAN_CREATED', { user: user.name, tool: tool.name, loanId, kitName: kit.name });
        ok.push({ name: tool.name, loanId, isConsumable: itemIsConsumable, qty });
      } catch (err) {
        failed.push({ name: tool.name, reason: 'Error al registrar' });
      }
    }

    await updateTool(kit.id, { status: TOOL_STATUS.IN_USE, currentUser: user.nomina, lastUser: user.nomina });
    await refreshActiveLoans(user.nomina);

    // Agregar el kit como una sola entrada en la lista de sesión
    if (ok.length > 0) {
      setSessionLoans(prev => [...prev, {
        id: `kit-${kit.id}-${Date.now()}`,
        toolId: kit.id,
        toolName: `🧰 ${kit.name}`,
        isKit: true,
        kitItems: ok,
        quantityRequested: ok.length,
      }]);
    }

    setKitLoanResult({ kitName: kit.name, ok, failed });
    triggerFlash(failed.length === 0 ? 'success' : 'warning', `Kit: ${kit.name}`);
    setMessage(`🧰 Kit "${kit.name}": ${ok.length} préstamos registrados${failed.length > 0 ? `, ${failed.length} fallidos` : ''}`);
  };

  // Carga las herramientas del kit y abre el modal de configuración de entrega
  const openKitDeliveryModal = async (user, kit) => {
    const kitItems = Array.isArray(kit.kitItems) ? kit.kitItems : [];
    if (kitItems.length === 0) {
      setMessage(`⚠️ El kit "${kit.name}" no tiene herramientas configuradas.`);
      triggerFlash('warning', 'Kit vacío');
      setLoading(false);
      return;
    }

    const allTools = await getAllTools();
    const toolMap = Object.fromEntries(allTools.map(t => [t.id, t]));

    const modalItems = kitItems.map(item => {
      const tool = toolMap[item.toolId];
      const itemIsConsumable = tool ? isConsumableTool(tool) : false;
      const stockAvail = tool ? getConsumableStockAvailable(tool) : 0;
      const unit = tool ? getConsumableUnit(tool) : 'unidad';
      const available = !tool
        ? false
        : itemIsConsumable ? stockAvail > 0 : tool.status === TOOL_STATUS.AVAILABLE;
      return {
        toolId: item.toolId,
        toolName: tool ? tool.name : (item.toolName || item.toolId),
        nomina: tool ? (tool.nomina || '') : (item.nomina || ''),
        tool: tool || null,
        isConsumable: itemIsConsumable,
        unit,
        stockAvailable: stockAvail,
        qty: itemIsConsumable ? 1 : null,
        novelty: '',
        available,
        selected: available, // solo pre-selecciona las disponibles
      };
    });

    setKitDeliveryModal({ user, kit, items: modalItems });
    setLoading(false);
  };

  // Confirma la entrega del kit con los datos del modal
  const handleConfirmKitDelivery = async () => {
    if (!kitDeliveryModal) return;
    setKitDeliveryLoading(true);
    const { user, kit, items } = kitDeliveryModal;
    setKitDeliveryModal(null);
    await handleKitLoan(user, kit, items);
    setKitDeliveryLoading(false);
  };

  // Abre modal de devolución de kit: muestra los préstamos activos de este kit para este usuario
  const openKitReturnModal = async (user, kit) => {
    const kitLoans = activeLoans.filter(l => l.kitId === kit.id);
    if (kitLoans.length === 0) {
      setMessage(`⚠️ No hay herramientas pendientes del kit "${kit.name}" para este usuario.`);
      setLoading(false);
      return;
    }
    const items = kitLoans.map(loan => ({
      loanId: loan.id,
      toolId: loan.toolId,
      toolName: loan.toolName,
      isConsumable: loan.isConsumable,
      quantityRequested: loan.quantityRequested,
      selected: true,
      condition: 'clean',
      notes: '',
    }));
    setKitReturnModal({ user, kit, items });
    setKitReturnScanInput('');
    setLoading(false);
  };

  // Confirma la devolución del kit registrando cada herramienta seleccionada
  const handleConfirmKitReturn = async () => {
    if (!kitReturnModal) return;
    setKitReturnLoading(true);
    const { user, kit, items } = kitReturnModal;
    const selected = items.filter(i => i.selected);
    setKitReturnModal(null);

    let returnedCount = 0;
    let failedCount = 0;
    for (const item of selected) {
      try {
        const isClean = item.condition !== 'damaged';
        await closeLoan(item.loanId, {
          returnedBy: user.name,
          isClean,
          notes: item.notes || (item.condition === 'dirty' ? 'Herramienta devuelta no limpia.' : ''),
        });
        await updateTool(item.toolId, {
          status: item.condition === 'damaged' ? TOOL_STATUS.DAMAGED : TOOL_STATUS.AVAILABLE,
          currentUser: null,
        });
        await logAction('LOAN_RETURNED', {
          user: user.name,
          tool: item.toolName,
          kitName: kit.name,
          condition: item.condition,
        });
        returnedCount++;
      } catch (err) {
        console.error('Error devolviendo herramienta del kit:', err);
        failedCount++;
      }
    }

    // Si todas las herramientas del kit ya fueron devueltas, marcar kit como disponible
    const loansAfter = await refreshActiveLoans(user.nomina);
    const kitStillActive = loansAfter.some(l => l.kitId === kit.id);
    if (!kitStillActive) {
      await updateTool(kit.id, { status: TOOL_STATUS.AVAILABLE, currentUser: null });
    }

    const msg = failedCount === 0
      ? `✅ Kit "${kit.name}": ${returnedCount} herramienta(s) devuelta(s)`
      : `⚠️ Kit "${kit.name}": ${returnedCount} devuelta(s), ${failedCount} con error`;
    setMessage(msg);
    triggerFlash(failedCount === 0 ? 'success' : 'warning', msg);
    await maybeSendAllReturnedMessage(loansAfter, user);
    setKitReturnLoading(false);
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
            triggerFlash('error', 'No encontrado');
            setLoading(false);
            return;
          }

          setLostReturnFlow((prev) => ({ ...prev, finderUser: finder }));
          setShowLostAdminModal(true);
          setLostAdminCredential('');
          setLostAdminError('');
          setMessage(`✅ Encontró: ${finder.name}. Falta autorización de admin.`);
          triggerFlash('success', finder.name);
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
          triggerFlash('error', 'Usuario no encontrado');
          setLoading(false);
          return;
        }

        setCurrentUser(user);
        const loans = await refreshActiveLoans(user.nomina);
        setMessage(`✅ Usuario encontrado: ${user.name} (${loans.length} pendiente(s))`);
        triggerFlash('success', user.name);
        setTimeout(() => setMessage(''), 3000);
      } else {
        const tool = await fetchToolFromScan(value);
        if (!tool) {
          setMessage('❌ Herramienta no encontrada');
          triggerFlash('error', 'Herramienta no encontrada');
          setLoading(false);
          return;
        }

        const toolIsConsumable = isConsumableTool(tool);
        if (!toolIsConsumable && tool.status !== TOOL_STATUS.AVAILABLE && mode === 'scan') {
          setMessage(`⚠️ Herramienta no disponible: ${tool.status}`);
          setLoading(false);
          return;
        }

        setCurrentTool(tool);
        const ownerKit = findKitForTool(tool.id);
        setMessage(
          ownerKit
            ? `✅ Herramienta: ${tool.name} — 🧰 Pertenece al kit "${ownerKit.name}"`
            : `✅ Herramienta: ${tool.name}`
        );

        if (mode === 'scan') {
          // ── Kit: abrir modal de entrega con configuración por herramienta ──
          if (tool.isKit || tool.itemType === 'kit') {
            await openKitDeliveryModal(currentUser, tool);
            setCurrentTool(null);
            setLoading(false);
            return;
          }

          if (toolIsConsumable) {
            const available = getConsumableStockAvailable(tool);
            if (available <= 0) {
              setMessage('⚠️ Consumible sin stock disponible. Ajusta existencias en Inventario.');
              setCurrentTool(null);
              setLoading(false);
              return;
            }

            const unit = getConsumableUnit(tool);
            if (unit !== 'unidad') {
              await recordLoan(currentUser, tool, 0, { deferQuantityToReturn: true });
              setLoading(false);
              return;
            }

            setPendingConsumableTool(tool);
            setConsumableLoanQty(getQtyStepByUnit(unit));
            setShowConsumableLoanModal(true);
            setLoading(false);
            return;
          }

          await recordLoan(currentUser, tool, 1);
        } else {
          // Modo devolución: detectar kit primero
          if (tool.isKit || tool.itemType === 'kit') {
            await openKitReturnModal(currentUser, tool);
            setCurrentTool(null);
            setLoading(false);
            return;
          }

          const matchedLoan = activeLoans.find((loan) => loan.toolId === tool.id);
          if (!matchedLoan) {
            setMessage('⚠️ Esta herramienta no está pendiente para este usuario');
            setCurrentTool(null);
            setLoading(false);
            return;
          }

          setCurrentTool({ ...tool, currentLoanId: matchedLoan.id, currentLoan: matchedLoan });
          setReturnData((prev) => ({
            ...prev,
            consumableReturnedQty: 0,
            consumableDamagedQty: 0,
            consumableLostQty: 0,
            consumableUsedQty: 0,
          }));
          setShowReturnModal(true);
        }
      }
    } catch (error) {
      console.error('Error procesando QR:', error);
      setMessage('❌ Error al procesar');
      triggerFlash('error', 'Error al procesar');
    } finally {
      setLoading(false);
      qrRef.current?.focus();
    }
  };

  const recordLoan = async (user, tool, requestedQuantity = 1, options = {}) => {
    try {
      const isConsumable = isConsumableTool(tool);
      const unit = getConsumableUnit(tool);
      const deferredToReturn = isConsumable && Boolean(options.deferQuantityToReturn) && unit !== 'unidad';
      const minQty = getQtyStepByUnit(unit);
      const quantity = isConsumable
        ? (deferredToReturn ? 0 : Math.max(minQty, normalizeQtyByUnit(requestedQuantity, unit)))
        : Math.max(1, toPositiveInt(requestedQuantity));

      if (isConsumable && !deferredToReturn) {
        const available = getConsumableStockAvailable(tool);
        if (available < quantity) {
          setMessage(`⚠️ Solo hay ${available} unidad(es) disponibles de ${tool.name}.`);
          return;
        }
      }

      const loanId = await createLoan({
        userId: user.id || user.firestoreDocId || user.nomina,
        userNomina: user.nomina,
        userName: user.name,
        toolId: tool.id,
        toolNomina: tool.nomina || null,
        toolName: tool.name,
        isConsumable,
        quantityRequested: quantity,
        quantityReturned: 0,
        quantityDamaged: 0,
        quantityLost: 0,
        remainingQuantity: deferredToReturn ? null : quantity,
        consumableUnit: isConsumable ? unit : null,
        quantityDeferredAtReturn: deferredToReturn,
        status: LOAN_STATUS.ACTIVE,
      });

      if (isConsumable && !deferredToReturn) {
        const available = getConsumableStockAvailable(tool);
        await updateTool(tool.id, {
          status: TOOL_STATUS.AVAILABLE,
          stockAvailable: Math.max(0, Math.round((available - quantity) * 1000) / 1000),
          stockTotal: Number.isFinite(Number(tool.stockTotal)) ? Math.max(0, Math.round(Number(tool.stockTotal) * 1000) / 1000) : available,
          lastUser: user.nomina,
        });
      } else {
        await updateTool(tool.id, {
          status: TOOL_STATUS.IN_USE,
          currentUser: user.nomina,
          lastUser: user.nomina,
        });
      }

      await logAction('LOAN_CREATED', {
        user: user.name,
        tool: tool.name,
        toolNomina: tool.nomina || 'N/A',
        quantity,
        unit: isConsumable ? unit : 'unidad',
        isConsumable,
        quantityDeferredAtReturn: deferredToReturn,
        loanId,
      });

      setSessionLoans((prev) => [...prev, {
        id: loanId,
        toolId: tool.id,
        toolName: tool.name,
        quantityRequested: quantity,
        isConsumable,
        consumableUnit: isConsumable ? unit : null,
        quantityDeferredAtReturn: deferredToReturn,
      }]);
      await refreshActiveLoans(user.nomina);

      setMessage(
        `✅ ${tool.name} agregado` +
        (isConsumable
          ? (deferredToReturn ? ` (consumo en ${unit} se registra al devolver)` : ` (${formatQuantity(quantity)} ${unit})`)
          : '')
      );
      triggerFlash('success', tool.name);
      setCurrentTool(null);
      setPendingConsumableTool(null);
      setShowConsumableLoanModal(false);
      setConsumableLoanQty(getQtyStepByUnit(unit));
    } catch (error) {
      console.error('Error registrando préstamo:', error);
      setMessage('❌ Error al registrar préstamo');
      triggerFlash('error', 'Error al registrar');
    }
  };

  const handleReturn = async () => {
    const currentLoan = currentTool?.currentLoan;
    const loanIsConsumable = isConsumableTool(currentTool) || currentLoan?.isConsumable;

    if (loanIsConsumable) {
      const unit = getConsumableUnit(currentTool, currentLoan);
      const deferredToReturn = shouldDeferConsumableQtyToReturn(currentTool, currentLoan);

      if (deferredToReturn) {
        const usedQty = normalizeQtyByUnit(returnData.consumableUsedQty, unit);
        if (usedQty <= 0) {
          setMessage(`⚠️ Ingresa el consumo real en ${unit}.`);
          return;
        }

        try {
          setLoading(true);

          const loanId = currentTool.currentLoanId;
          const currentAvailable = getConsumableStockAvailable(currentTool);
          const currentTotal = Number.isFinite(Number(currentTool?.stockTotal))
            ? Math.max(0, Math.round(Number(currentTool.stockTotal) * 1000) / 1000)
            : currentAvailable;

          if (usedQty > currentAvailable) {
            setMessage(`⚠️ El consumo (${formatQuantity(usedQty)} ${unit}) supera el stock disponible (${formatQuantity(currentAvailable)} ${unit}).`);
            setLoading(false);
            return;
          }

          const stockAfter = Math.max(0, Math.round((currentAvailable - usedQty) * 1000) / 1000);

          await updateTool(currentTool.id, {
            status: TOOL_STATUS.AVAILABLE,
            stockAvailable: stockAfter,
            stockTotal: Math.max(0, Math.round((currentTotal - usedQty) * 1000) / 1000),
            currentUser: null,
            lastUser: currentUser.nomina,
          });

          const summaryNotes = `Consumo real registrado: ${formatQuantity(usedQty)} ${unit}`;

          await closeLoan(loanId, {
            returnedBy: currentUser.name,
            isClean: true,
            notes: summaryNotes,
          });

          await updateLoan(loanId, {
            quantityRequested: usedQty,
            quantityReturned: 0,
            quantityDamaged: 0,
            quantityLost: 0,
            remainingQuantity: 0,
            notes: summaryNotes,
            quantityDeferredAtReturn: true,
          });

          await logAction('CONSUMABLE_USAGE_RECORDED', {
            user: currentUser.name,
            tool: currentTool.name,
            usedQty,
            unit,
            loanId,
          });

          const minAlert = toPositiveNumber(currentTool?.minStockAlert || 0);
          const reachedMin = minAlert > 0 && stockAfter <= minAlert;

          setMessage(
            `✅ Consumo registrado: ${formatQuantity(usedQty)} ${unit}.` +
            (reachedMin ? ` | ⚠️ Stock en mínimo (${formatQuantity(stockAfter)} ${unit}). Hora de reponer/reemplazar.` : '')
          );
          setShowReturnModal(false);
          setCurrentTool(null);
          setReturnData(DEFAULT_RETURN_DATA);
          const loansAfter1 = await refreshActiveLoans(currentUser.nomina);
          await maybeSendAllReturnedMessage(loansAfter1, currentUser);
        } catch (error) {
          console.error('Error registrando consumo de consumible:', error);
          setMessage('❌ Error al registrar consumo real del consumible');
        } finally {
          setLoading(false);
        }
        return;
      }

      const returnedQty = normalizeQtyByUnit(returnData.consumableReturnedQty, unit);
      const damagedQty = normalizeQtyByUnit(returnData.consumableDamagedQty, unit);
      const lostQty = normalizeQtyByUnit(returnData.consumableLostQty, unit);
      const totalProcessed = returnedQty + damagedQty + lostQty;

      const requested = toPositiveNumber(currentLoan?.quantityRequested || 0);
      const alreadyReturned = toPositiveNumber(currentLoan?.quantityReturned || 0);
      const alreadyDamaged = toPositiveNumber(currentLoan?.quantityDamaged || 0);
      const alreadyLost = toPositiveNumber(currentLoan?.quantityLost || 0);
      const pending = Math.max(0, Math.round((requested - alreadyReturned - alreadyDamaged - alreadyLost) * 1000) / 1000);

      if (totalProcessed <= 0) {
        setMessage('⚠️ Ingresa al menos una cantidad para devolución/daño/extravío.');
        return;
      }

      if (totalProcessed > pending) {
        setMessage(`⚠️ La cantidad procesada (${formatQuantity(totalProcessed)} ${unit}) supera lo pendiente (${formatQuantity(pending)} ${unit}).`);
        return;
      }

      try {
        setLoading(true);

        const loanId = currentTool.currentLoanId;
        const updatedReturned = alreadyReturned + returnedQty;
        const updatedDamaged = alreadyDamaged + damagedQty;
        const updatedLost = alreadyLost + lostQty;
        const remaining = Math.max(0, Math.round((requested - updatedReturned - updatedDamaged - updatedLost) * 1000) / 1000);

        const currentAvailable = getConsumableStockAvailable(currentTool);
        const currentTotal = Number.isFinite(Number(currentTool?.stockTotal))
          ? Math.max(0, Math.round(Number(currentTool.stockTotal) * 1000) / 1000)
          : currentAvailable + pending;

        await updateTool(currentTool.id, {
          status: TOOL_STATUS.AVAILABLE,
          stockAvailable: Math.max(0, Math.round((currentAvailable + returnedQty) * 1000) / 1000),
          stockTotal: Math.max(0, Math.round((currentTotal - damagedQty - lostQty) * 1000) / 1000),
          currentUser: null,
          lastUser: currentUser.nomina,
        });

        const noteParts = [];
        if (returnedQty > 0) noteParts.push(`Devueltas: ${formatQuantity(returnedQty)} ${unit}`);
        if (damagedQty > 0) noteParts.push(`Dañadas: ${formatQuantity(damagedQty)} ${unit}`);
        if (lostQty > 0) noteParts.push(`Extraviadas: ${formatQuantity(lostQty)} ${unit}`);
        const summaryNotes = noteParts.join(' | ');

        if (remaining === 0) {
          await closeLoan(loanId, {
            returnedBy: currentUser.name,
            isClean: true,
            notes: summaryNotes,
          });
        }

        await updateLoan(loanId, {
          quantityReturned: updatedReturned,
          quantityDamaged: updatedDamaged,
          quantityLost: updatedLost,
          remainingQuantity: remaining,
          notes: summaryNotes,
        });

        await logAction('CONSUMABLE_RETURN_UPDATED', {
          user: currentUser.name,
          tool: currentTool.name,
          returnedQty,
          damagedQty,
          lostQty,
          unit,
          remaining,
          loanId,
        });

        const minAlert = toPositiveNumber(currentTool?.minStockAlert || 0);
        const stockAfter = Math.max(0, Math.round((currentAvailable + returnedQty) * 1000) / 1000);
        const reachedMin = minAlert > 0 && stockAfter <= minAlert;

        setMessage(
          `✅ Movimiento registrado. Pendiente por devolver: ${formatQuantity(remaining)} ${unit}` +
          (reachedMin ? ` | ⚠️ Stock en mínimo (${formatQuantity(stockAfter)} ${unit}). Hora de reponer/reemplazar.` : '')
        );
        setShowReturnModal(false);
        setCurrentTool(null);
        setReturnData(DEFAULT_RETURN_DATA);
        const loansAfter2 = await refreshActiveLoans(currentUser.nomina);
        await maybeSendAllReturnedMessage(loansAfter2, currentUser);
      } catch (error) {
        console.error('Error en devolución de consumible:', error);
        setMessage('❌ Error al registrar movimiento del consumible');
      } finally {
        setLoading(false);
      }
      return;
    }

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
      triggerFlash('success', 'Devolución registrada');
      setShowReturnModal(false);
      setCurrentTool(null);
      setReturnData(DEFAULT_RETURN_DATA);
      const loansAfter3 = await refreshActiveLoans(currentUser.nomina);
      await maybeSendAllReturnedMessage(loansAfter3, currentUser);
    } catch (error) {
      console.error('Error en devolución:', error);
      setMessage('❌ Error al registrar devolución');
      triggerFlash('error', 'Error al registrar');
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
    setReturnData(DEFAULT_RETURN_DATA);
    setShowConsumableLoanModal(false);
    setPendingConsumableTool(null);
    setConsumableLoanQty(1);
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

      const toolIsConsumable = Boolean(pendingRemovalLoan.isConsumable);
      if (toolIsConsumable) {
        const currentToolData = await getToolBySerialOrId(pendingRemovalLoan.toolId);
        const currentAvailable = Number(currentToolData?.stockAvailable);
        const safeAvailable = Number.isFinite(currentAvailable) ? Math.max(0, Math.round(currentAvailable * 1000) / 1000) : 0;
        const qtyToRestore = toPositiveNumber(pendingRemovalLoan.quantityRequested || 1);
        const deferredToReturn = Boolean(pendingRemovalLoan.quantityDeferredAtReturn);

        await updateTool(pendingRemovalLoan.toolId, {
          status: TOOL_STATUS.AVAILABLE,
          stockAvailable: deferredToReturn ? safeAvailable : Math.round((safeAvailable + qtyToRestore) * 1000) / 1000,
          currentUser: null,
        });
      } else {
        await updateTool(pendingRemovalLoan.toolId, {
          status: TOOL_STATUS.AVAILABLE,
          currentUser: null,
        });
      }

      await updateLoan(pendingRemovalLoan.id, {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledBy: admin.adminName || admin.adminEmail || admin.adminId,
        cancelReason: 'Cancelación manual durante operación',
      });

      await logAction('LOAN_CANCELLED', {
        user: currentUser?.name || 'N/A',
        tool: pendingRemovalLoan.toolName,
        quantity: toPositiveNumber(pendingRemovalLoan.quantityRequested || 1),
        isConsumable: toolIsConsumable,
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

  const consumableMetrics = (isConsumableTool(currentTool) || currentTool?.currentLoan?.isConsumable)
    ? getConsumableLoanMetrics(currentTool, currentTool?.currentLoan, returnData)
    : null;

  return (
    <div className="loans-management">
      <QRFlash
        result={flash.result}
        message={flash.text}
        onDone={() => setFlash({ result: null, text: '' })}
      />
      <h1 className="page-title">Préstamos y Devoluciones</h1>

      {/* MODAL ENTREGA DE KIT: consumo + novedades por herramienta */}
      {kitDeliveryModal && (
        <div className="modal-overlay" onClick={() => setKitDeliveryModal(null)}>
          <div className="modal kit-delivery-modal" onClick={e => e.stopPropagation()}>
            <div className="kit-delivery-header">
              <h2>🧰 Entrega del kit: <strong>{kitDeliveryModal.kit.name}</strong></h2>
              <button className="modal-close-btn" onClick={() => setKitDeliveryModal(null)}>✕</button>
            </div>
            <p className="kit-delivery-subtitle">
              Configura el consumo y registra cualquier novedad por herramienta antes de confirmar.
            </p>
            <div className="kit-delivery-items">
              {(() => {
                const selectedCount = kitDeliveryModal.items.filter(i => i.selected).length;
                const total = kitDeliveryModal.items.length;
                return (
                  <div className="kit-delivery-selection-bar">
                    <span className="kit-delivery-selection-count">
                      {selectedCount === total
                        ? `✅ Kit completo (${total} herramienta${total !== 1 ? 's' : ''})`
                        : `📦 Préstamo parcial: ${selectedCount} de ${total} herramienta${total !== 1 ? 's' : ''}`}
                    </span>
                    <div className="kit-delivery-selection-btns">
                      <button
                        type="button"
                        className="btn btn-small btn-secondary"
                        onClick={() => setKitDeliveryModal(prev => ({
                          ...prev,
                          items: prev.items.map(i => ({ ...i, selected: i.available }))
                        }))}
                      >Seleccionar disponibles</button>
                      <button
                        type="button"
                        className="btn btn-small btn-secondary"
                        onClick={() => setKitDeliveryModal(prev => ({
                          ...prev,
                          items: prev.items.map(i => ({ ...i, selected: false }))
                        }))}
                      >Limpiar selección</button>
                    </div>
                  </div>
                );
              })()}
              {kitDeliveryModal.items.map((item, idx) => (
                <div
                  key={item.toolId}
                  className={`kit-delivery-item${!item.available ? ' kit-delivery-item-unavail' : ''}${!item.selected ? ' kit-delivery-item-unselected' : ''}`}
                >
                  <div className="kit-delivery-item-header">
                    <label className="kit-delivery-checkbox-label">
                      <input
                        type="checkbox"
                        className="kit-delivery-checkbox"
                        checked={!!item.selected}
                        disabled={!item.available}
                        onChange={e => {
                          const updated = [...kitDeliveryModal.items];
                          updated[idx] = { ...item, selected: e.target.checked };
                          setKitDeliveryModal(prev => ({ ...prev, items: updated }));
                        }}
                      />
                      <span className="kit-delivery-item-name">{item.toolName}</span>
                    </label>
                    {item.nomina && <span className="kit-delivery-item-nomina">{item.nomina}</span>}
                    {item.isConsumable && (
                      <span className="kit-delivery-tag kit-delivery-tag-consumable">Consumible</span>
                    )}
                    {!item.available && (
                      <span className="kit-delivery-tag kit-delivery-tag-unavail">
                        {!item.tool ? 'No encontrada' : 'No disponible'}
                      </span>
                    )}
                  </div>
                  {item.isConsumable && item.available && (
                    <div className="kit-delivery-field">
                      <label className="kit-delivery-label">
                        Cantidad a entregar&nbsp;
                        <span className="kit-delivery-unit">({item.unit})</span>
                        <span className="kit-delivery-stock"> — Stock disponible: {item.stockAvailable} {item.unit}</span>
                      </label>
                      <input
                        type="number"
                        className="input-field kit-delivery-qty"
                        min="0.001"
                        max={item.stockAvailable}
                        step={item.unit === 'unidad' ? 1 : 0.001}
                        value={item.qty ?? 1}
                        onChange={e => {
                          const updated = [...kitDeliveryModal.items];
                          updated[idx] = { ...item, qty: e.target.value };
                          setKitDeliveryModal(prev => ({ ...prev, items: updated }));
                        }}
                      />
                    </div>
                  )}
                  <div className="kit-delivery-field">
                    <label className="kit-delivery-label">Novedad / Observación (opcional)</label>
                    <input
                      type="text"
                      className="input-field kit-delivery-novelty"
                      placeholder="Ej: presenta desgaste, falta pieza, sin novedad..."
                      value={item.novelty}
                      onChange={e => {
                        const updated = [...kitDeliveryModal.items];
                        updated[idx] = { ...item, novelty: e.target.value };
                        setKitDeliveryModal(prev => ({ ...prev, items: updated }));
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="kit-delivery-footer">
              <button className="btn btn-secondary" onClick={() => setKitDeliveryModal(null)}>
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                onClick={handleConfirmKitDelivery}
                disabled={kitDeliveryLoading || kitDeliveryModal.items.filter(i => i.selected).length === 0}
              >
                {kitDeliveryLoading
                  ? '⏳ Registrando...'
                  : kitDeliveryModal.items.filter(i => i.selected).length === kitDeliveryModal.items.length
                    ? '✅ Confirmar entrega del kit'
                    : `📦 Confirmar préstamo parcial (${kitDeliveryModal.items.filter(i => i.selected).length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DEVOLUCIÓN DE KIT */}
      {kitReturnModal && (
        <div className="modal-overlay" onClick={() => setKitReturnModal(null)}>
          <div className="modal kit-delivery-modal" onClick={e => e.stopPropagation()}>
            <div className="kit-delivery-header">
              <h2>🔄 Devolución del kit: <strong>{kitReturnModal.kit.name}</strong></h2>
              <button className="modal-close-btn" onClick={() => setKitReturnModal(null)}>✕</button>
            </div>
            <p className="kit-delivery-subtitle">
              Selecciona las herramientas que se están devolviendo y marca el estado de cada una.
            </p>

            {/* Scanner para marcar herramienta automáticamente */}
            <div className="kit-delivery-scan-row" style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <input
                type="text"
                className="qr-input"
                placeholder="Escanea QR de herramienta para marcarla…"
                value={kitReturnScanInput}
                autoFocus
                onChange={e => setKitReturnScanInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key !== 'Enter') return;
                  const val = kitReturnScanInput.trim();
                  if (!val) return;
                  const idx = kitReturnModal.items.findIndex(
                    i => i.toolId === val || i.toolName?.toLowerCase() === val.toLowerCase()
                  );
                  if (idx !== -1) {
                    const updated = [...kitReturnModal.items];
                    updated[idx] = { ...updated[idx], selected: true };
                    setKitReturnModal(prev => ({ ...prev, items: updated }));
                  }
                  setKitReturnScanInput('');
                }}
              />
            </div>

            {/* Botones seleccionar/limpiar */}
            <div className="kit-delivery-selection-bar">
              <span className="kit-delivery-selection-count">
                {(() => {
                  const sel = kitReturnModal.items.filter(i => i.selected).length;
                  const tot = kitReturnModal.items.length;
                  return sel === tot
                    ? `✅ Devolviendo todo (${tot})`
                    : `📦 Devolución parcial: ${sel} de ${tot}`;
                })()}
              </span>
              <div className="kit-delivery-selection-btns">
                <button type="button" className="btn btn-small btn-secondary"
                  onClick={() => setKitReturnModal(prev => ({ ...prev, items: prev.items.map(i => ({ ...i, selected: true })) }))}>
                  Seleccionar todo
                </button>
                <button type="button" className="btn btn-small btn-secondary"
                  onClick={() => setKitReturnModal(prev => ({ ...prev, items: prev.items.map(i => ({ ...i, selected: false })) }))}>
                  Limpiar selección
                </button>
              </div>
            </div>

            <div className="kit-delivery-items">
              {kitReturnModal.items.map((item, idx) => (
                <div key={item.loanId}
                  className={`kit-delivery-item${!item.selected ? ' kit-delivery-item-unselected' : ''}`}>
                  <div className="kit-delivery-item-header">
                    <label className="kit-delivery-checkbox-label">
                      <input
                        type="checkbox"
                        className="kit-delivery-checkbox"
                        checked={!!item.selected}
                        onChange={e => {
                          const updated = [...kitReturnModal.items];
                          updated[idx] = { ...item, selected: e.target.checked };
                          setKitReturnModal(prev => ({ ...prev, items: updated }));
                        }}
                      />
                      <span className="kit-delivery-item-name">{item.toolName}</span>
                    </label>
                  </div>
                  {item.selected && (
                    <div className="kit-delivery-field">
                      <label className="kit-delivery-label">Estado de devolución</label>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        {[['clean', '✅ Buena'], ['dirty', '🟡 No limpia'], ['damaged', '🔴 Dañada']].map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            className={`btn btn-small ${item.condition === val ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => {
                              const updated = [...kitReturnModal.items];
                              updated[idx] = { ...item, condition: val };
                              setKitReturnModal(prev => ({ ...prev, items: updated }));
                            }}
                          >{label}</button>
                        ))}
                      </div>
                      {item.condition === 'damaged' && (
                        <input
                          type="text"
                          className="input-field kit-delivery-novelty"
                          placeholder="Descripción del daño…"
                          value={item.notes}
                          onChange={e => {
                            const updated = [...kitReturnModal.items];
                            updated[idx] = { ...item, notes: e.target.value };
                            setKitReturnModal(prev => ({ ...prev, items: updated }));
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="kit-delivery-footer">
              <button className="btn btn-secondary" onClick={() => setKitReturnModal(null)}>
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                onClick={handleConfirmKitReturn}
                disabled={kitReturnLoading || kitReturnModal.items.filter(i => i.selected).length === 0 ||
                  kitReturnModal.items.some(i => i.selected && i.condition === 'damaged' && !i.notes?.trim())}
              >
                {kitReturnLoading ? '⏳ Procesando...' : `✅ Confirmar devolución (${kitReturnModal.items.filter(i => i.selected).length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESULTADO DE PRÉSTAMO DE KIT */}
      {kitLoanResult && (
        <div className={`kit-loan-result ${kitLoanResult.failed.length === 0 ? 'kit-result-ok' : 'kit-result-partial'}`}>
          <div className="kit-result-header">
            <span>🧰 Kit: <strong>{kitLoanResult.kitName}</strong></span>
            <button className="kit-result-close" onClick={() => setKitLoanResult(null)}>✕</button>
          </div>
          {kitLoanResult.ok.length > 0 && (
            <div className="kit-result-section">
              <span className="kit-result-label kit-result-ok-label">✓ Registrados ({kitLoanResult.ok.length})</span>
              <ul>{kitLoanResult.ok.map((i, idx) => <li key={idx}>{i.name}</li>)}</ul>
            </div>
          )}
          {kitLoanResult.failed.length > 0 && (
            <div className="kit-result-section">
              <span className="kit-result-label kit-result-fail-label">✗ No disponibles ({kitLoanResult.failed.length})</span>
              <ul>{kitLoanResult.failed.map((i, idx) => <li key={idx}>{i.name} — {i.reason}</li>)}</ul>
            </div>
          )}
        </div>
      )}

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
        <button
          className={`mode-button ${kioskMode ? 'active' : ''}`}
          onClick={() => setKioskMode((prev) => !prev)}
          type="button"
        >
          {kioskMode ? '🟢 Modo Kiosco' : '⚪ Modo Kiosco'}
        </button>
      </div>

      {kioskMode && (
        <div className="message-box success" style={{ marginBottom: '1rem' }}>
          Modo kiosco activo: escanea carnet y luego herramienta sin usar mouse. Enter confirma cada lectura.
        </div>
      )}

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
              ? (mode === 'return' ? '2️⃣ Escanea herramienta para devolverla' : '2️⃣ Escanea herramienta para agregar a la lista')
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
                  <li key={loan.id}>
                    {loan.toolName}
                    {(loan.isConsumable || toPositiveInt(loan.quantityRequested) > 1) && (
                      <span>{loan.quantityDeferredAtReturn
                        ? ` (consumo real en ${(loan.consumableUnit || 'unidad')} se captura al devolver)`
                        : ` (${formatQuantity(loan.remainingQuantity || loan.quantityRequested)} ${(loan.consumableUnit || 'unidad')} pendiente${toPositiveNumber(loan.remainingQuantity || loan.quantityRequested) === 1 ? '' : 's'})`}</span>
                    )}
                  </li>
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
                    <span>{loan.toolName}{loan.isConsumable ? (loan.quantityDeferredAtReturn ? ` (consumo al devolver en ${loan.consumableUnit || 'unidad'})` : ` (${formatQuantity(loan.quantityRequested || 1)} ${loan.consumableUnit || 'unidad'})`) : ''}</span>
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

              {(isConsumableTool(currentTool) || currentTool?.currentLoan?.isConsumable) ? (
                <div className="return-options">
                  <h3>Movimiento de consumible</h3>
                  {consumableMetrics?.deferredToReturn ? (
                    <>
                      <p>
                        Para este consumible líquido, la cantidad se registra hasta la devolución.
                      </p>
                      <p>
                        Stock actual: <strong>{formatQuantity(getConsumableStockAvailable(currentTool))} {consumableMetrics?.unit || 'unidad'}</strong>
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        Prestado: <strong>{formatQuantity(consumableMetrics?.requested || 0)} {consumableMetrics?.unit || 'unidad'}</strong> | Pendiente:{' '}
                        <strong>{formatQuantity(consumableMetrics?.pendingBefore || 0)} {consumableMetrics?.unit || 'unidad'}</strong>
                      </p>
                      <p>
                        Consumo aproximado (uso): <strong>{formatQuantity(consumableMetrics?.consumedApprox || 0)} {consumableMetrics?.unit || 'unidad'}</strong>
                      </p>
                    </>
                  )}
                  <p>
                    Stock estimado tras guardar: <strong>{formatQuantity(consumableMetrics?.estimatedStockAfter || 0)} {consumableMetrics?.unit || 'unidad'}</strong>
                    {consumableMetrics?.minAlert > 0 ? ` | Mínimo: ${formatQuantity(consumableMetrics?.minAlert)} ${consumableMetrics?.unit}` : ''}
                  </p>
                  {consumableMetrics?.reachedMin && (
                    <p>⚠️ Alerta: quedará en mínimo o por debajo. Hora de reponer/reemplazar.</p>
                  )}
                  {consumableMetrics?.deferredToReturn ? (
                    <div className="input-group">
                      <label className="input-label">Consumo real ({consumableMetrics?.unit || 'unidad'})</label>
                      <input
                        className="input-field"
                        type="number"
                        min="0"
                        step={getQtyStepByUnit(consumableMetrics?.unit || 'unidad')}
                        value={returnData.consumableUsedQty}
                        onChange={(e) =>
                          setReturnData((prev) => ({ ...prev, consumableUsedQty: normalizeQtyByUnit(e.target.value, consumableMetrics?.unit || 'unidad') }))
                        }
                      />
                    </div>
                  ) : (
                    <div className="consumable-counter-grid">
                      <div className="input-group">
                        <label className="input-label">Devueltas ({consumableMetrics?.unit || 'unidad'})</label>
                        <input
                          className="input-field"
                          type="number"
                          min="0"
                          step={getQtyStepByUnit(consumableMetrics?.unit || 'unidad')}
                          value={returnData.consumableReturnedQty}
                          onChange={(e) =>
                            setReturnData((prev) => ({ ...prev, consumableReturnedQty: normalizeQtyByUnit(e.target.value, consumableMetrics?.unit || 'unidad') }))
                          }
                        />
                      </div>
                      <div className="input-group">
                        <label className="input-label">Dañadas ({consumableMetrics?.unit || 'unidad'})</label>
                        <input
                          className="input-field"
                          type="number"
                          min="0"
                          step={getQtyStepByUnit(consumableMetrics?.unit || 'unidad')}
                          value={returnData.consumableDamagedQty}
                          onChange={(e) =>
                            setReturnData((prev) => ({ ...prev, consumableDamagedQty: normalizeQtyByUnit(e.target.value, consumableMetrics?.unit || 'unidad') }))
                          }
                        />
                      </div>
                      <div className="input-group">
                        <label className="input-label">Extraviadas ({consumableMetrics?.unit || 'unidad'})</label>
                        <input
                          className="input-field"
                          type="number"
                          min="0"
                          step={getQtyStepByUnit(consumableMetrics?.unit || 'unidad')}
                          value={returnData.consumableLostQty}
                          onChange={(e) =>
                            setReturnData((prev) => ({ ...prev, consumableLostQty: normalizeQtyByUnit(e.target.value, consumableMetrics?.unit || 'unidad') }))
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (

                <>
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
                </>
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
                disabled={
                  loading || (
                    !(isConsumableTool(currentTool) || currentTool?.currentLoan?.isConsumable) &&
                    (!returnData.condition || (returnData.condition === 'damaged' && !returnData.damageNotes.trim()))
                  )
                }
              >
                {loading ? 'Procesando...' : 'Confirmar Devolución'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CANTIDAD CONSUMIBLE */}
      {showConsumableLoanModal && pendingConsumableTool && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">Cantidad de consumible</div>
            <div className="modal-body">
              <p>
                <strong>{pendingConsumableTool.name}</strong>
              </p>
              <p>
                Disponible en inventario: <strong>{formatQuantity(getConsumableStockAvailable(pendingConsumableTool))} {getConsumableUnit(pendingConsumableTool)}</strong>
              </p>
              <div className="consumable-counter-inline">
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => {
                    const unit = getConsumableUnit(pendingConsumableTool);
                    const step = getQtyStepByUnit(unit);
                    setConsumableLoanQty((prev) => Math.max(step, normalizeQtyByUnit(prev, unit) - step));
                  }}
                >
                  -
                </button>
                <input
                  className="input-field consumable-counter-input"
                  type="number"
                  min={getQtyStepByUnit(getConsumableUnit(pendingConsumableTool))}
                  step={getQtyStepByUnit(getConsumableUnit(pendingConsumableTool))}
                  max={Math.max(getQtyStepByUnit(getConsumableUnit(pendingConsumableTool)), getConsumableStockAvailable(pendingConsumableTool))}
                  value={consumableLoanQty}
                  onChange={(e) => {
                    const unit = getConsumableUnit(pendingConsumableTool);
                    const step = getQtyStepByUnit(unit);
                    const available = getConsumableStockAvailable(pendingConsumableTool);
                    setConsumableLoanQty(Math.min(available, Math.max(step, normalizeQtyByUnit(e.target.value, unit))));
                  }}
                />
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => {
                    const unit = getConsumableUnit(pendingConsumableTool);
                    const step = getQtyStepByUnit(unit);
                    const available = getConsumableStockAvailable(pendingConsumableTool);
                    setConsumableLoanQty((prev) => Math.min(available, normalizeQtyByUnit(prev, unit) + step));
                  }}
                >
                  +
                </button>
              </div>
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setShowConsumableLoanModal(false);
                  setPendingConsumableTool(null);
                  setConsumableLoanQty(1);
                }}
              >
                Cancelar
              </button>
              <button
                className="btn btn-success"
                onClick={() => recordLoan(currentUser, pendingConsumableTool, consumableLoanQty)}
                disabled={
                  loading ||
                  toPositiveNumber(consumableLoanQty) <= 0 ||
                  toPositiveNumber(consumableLoanQty) > getConsumableStockAvailable(pendingConsumableTool)
                }
              >
                Agregar a la lista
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
