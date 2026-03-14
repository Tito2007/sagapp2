import React, { useContext, useEffect, useMemo, useState } from 'react';
import { getAllLogs, getOfflineSyncStatus } from '../../services/firebaseService';
import { getMessageDeliveryEvents } from '../../services/messagingService';
import { listAdminApprovals, decideAdminApproval } from '../../services/adminApprovalService';
import { AppContext } from '../../renderer/App';
import './NotificationsCenter.css';

const toDateSafe = (value) => {
  if (!value) return null;
  if (value?.toDate && typeof value.toDate === 'function') return value.toDate();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const actionLabel = (action) => {
  const labels = {
    LOAN_CREATED: 'Prestamo creado',
    LOAN_RETURNED: 'Devolucion registrada',
    LOST_TOOL_RETURNED: 'Devolucion por extravio',
    LOAN_CANCELLED: 'Prestamo cancelado',
    TOOL_UPDATED: 'Herramienta actualizada',
    TOOL_CREATED: 'Herramienta creada',
    TOOL_DELETED: 'Herramienta eliminada',
  };
  return labels[action] || action || 'Accion';
};

const boolToYesNo = (value) => (value ? 'Si' : 'No');

const buildAuditLines = (log) => {
  const details = log?.details || {};
  const action = String(log?.action || '');

  if (action === 'LOAN_CREATED') {
    return [
      `Usuario: ${details.user || log.user || 'N/A'}`,
      `Herramienta: ${details.tool || 'N/A'}`,
      `Nomina herramienta: ${details.toolNomina || 'N/A'}`,
      `Prestamo ID: ${details.loanId || 'N/A'}`,
    ];
  }

  if (action === 'LOAN_RETURNED') {
    return [
      `Usuario: ${details.user || log.user || 'N/A'}`,
      `Herramienta: ${details.tool || 'N/A'}`,
      `Limpia: ${boolToYesNo(Boolean(details.isClean))}`,
      `Notas: ${details.notes || 'Sin notas'}`,
      `Novedades: ${details.usageIncidentNotes || 'Sin novedades'}`,
    ];
  }

  if (action === 'LOST_TOOL_RETURNED') {
    return [
      `Herramienta: ${details.tool || 'N/A'}`,
      `Usuario original: ${details.borrower || 'N/A'}`,
      `Entrego: ${details.user || log.user || 'N/A'}`,
      `Autorizado por: ${details.authorizedBy || 'N/A'}`,
      `Prestamo ID: ${details.loanId || 'N/A'}`,
    ];
  }

  const entries = Object.entries(details || {});
  if (!entries.length) {
    return ['Sin detalle'];
  }

  return entries.map(([key, value]) => `${key}: ${String(value)}`);
};

function NotificationsCenter() {
  const { currentUser } = useContext(AppContext);
  const isAdmin = currentUser?.role === 'admin';
  const [logs, setLogs] = useState([]);
  const [deliveryEvents, setDeliveryEvents] = useState([]);
  const [adminApprovals, setAdminApprovals] = useState([]);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [approvingId, setApprovingId] = useState('');
  const [syncStatus, setSyncStatus] = useState(getOfflineSyncStatus());
  const [loading, setLoading] = useState(true);
  const [viewFilter, setViewFilter] = useState('all');
  const [timeFilter, setTimeFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        const [logRows] = await Promise.all([getAllLogs()]);
        setLogs(logRows || []);
        setDeliveryEvents(getMessageDeliveryEvents());
        setSyncStatus(getOfflineSyncStatus());

        if (isAdmin) {
          setApprovalsLoading(true);
          const pendingApprovals = await listAdminApprovals({ status: 'pending', limit: 30 });
          setAdminApprovals(Array.isArray(pendingApprovals?.items) ? pendingApprovals.items : []);
        }
      } catch (error) {
        console.error('Error cargando centro de notificaciones:', error);
      } finally {
        setApprovalsLoading(false);
        setLoading(false);
      }
    };

    loadData();
    const timer = setInterval(loadData, 15000);
    return () => clearInterval(timer);
  }, [isAdmin]);

  const handleDecision = async (approval, decision) => {
    if (!approval?.id || !isAdmin) {
      return;
    }

    setApprovingId(approval.id);
    try {
      await decideAdminApproval({
        requestId: approval.id,
        decision,
        adminId: currentUser?.id || currentUser?.nomina || currentUser?.email || 'admin-ui',
        adminName: currentUser?.name || 'Administrador',
        phone: currentUser?.phone || null,
      });

      const pendingApprovals = await listAdminApprovals({ status: 'pending', limit: 30 });
      setAdminApprovals(Array.isArray(pendingApprovals?.items) ? pendingApprovals.items : []);
    } catch (error) {
      console.error('No se pudo registrar la decision de aprobacion:', error);
    } finally {
      setApprovingId('');
    }
  };

  const latestLogs = useMemo(
    () => {
      const TWENTY_FOUR_H = 24 * 60 * 60 * 1000;
      const cutoff = Date.now() - TWENTY_FOUR_H;

      // IDs de préstamos ya cerrados (devueltos / cancelados / extraviados)
      const closedLoanIds = new Set(
        logs
          .filter(l =>
            l.action === 'LOAN_RETURNED' ||
            l.action === 'LOST_TOOL_RETURNED' ||
            l.action === 'LOAN_CANCELLED'
          )
          .map(l => l.details?.loanId)
          .filter(Boolean)
      );

      return [...logs]
        .sort((a, b) => {
          const bTime = toDateSafe(b.timestamp)?.getTime() || 0;
          const aTime = toDateSafe(a.timestamp)?.getTime() || 0;
          return bTime - aTime;
        })
        .filter(log => {
          const ts = toDateSafe(log.timestamp)?.getTime() || 0;
          // Siempre mostrar los recientes (< 24h)
          if (ts >= cutoff) return true;
          // Si es un préstamo que todavía no se devolvió, conservarlo aunque sea viejo
          if (log.action === 'LOAN_CREATED') {
            const loanId = log.details?.loanId;
            return loanId && !closedLoanIds.has(loanId);
          }
          // El resto (más de 24h) se oculta
          return false;
        })
        .slice(0, 100);
    },
    [logs]
  );

  const latestDeliveries = useMemo(
    () =>
      [...deliveryEvents]
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 40),
    [deliveryEvents]
  );

  const isToday = (date) => {
    if (!date) return false;
    const now = new Date();
    return (
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()
    );
  };

  const getAuditKind = (action) => {
    if (action === 'LOAN_CREATED') return 'loan';
    if (action === 'LOAN_RETURNED') return 'return';
    if (action === 'LOST_TOOL_RETURNED') return 'lost';
    if (action === 'LOAN_CANCELLED') return 'cancel';
    if (String(action || '').includes('TOOL')) return 'tool';
    return 'other';
  };

  const filteredDeliveries = useMemo(() => {
    return latestDeliveries.filter((item) => {
      const createdAt = toDateSafe(item.createdAt);
      if (timeFilter === 'today' && !isToday(createdAt)) return false;
      if (timeFilter === 'failures' && item.sent) return false;

      if (!searchTerm.trim()) return true;
      const haystack = [item.to, item.subject, item.providerMessageSid, item.reason, item.detail]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(searchTerm.trim().toLowerCase());
    });
  }, [latestDeliveries, timeFilter, searchTerm]);

  const filteredLogs = useMemo(() => {
    return latestLogs.filter((log) => {
      const ts = toDateSafe(log.timestamp);
      if (timeFilter === 'today' && !isToday(ts)) return false;
      if (timeFilter === 'failures') {
        const isFailureAction = ['LOST_TOOL_RETURNED', 'LOAN_CANCELLED', 'TOOL_DAMAGED'].includes(log.action);
        if (!isFailureAction) return false;
      }

      if (!searchTerm.trim()) return true;
      const detailsText = buildAuditLines(log).join(' ').toLowerCase();
      return detailsText.includes(searchTerm.trim().toLowerCase());
    });
  }, [latestLogs, timeFilter, searchTerm]);

  if (loading) {
    return <div className="notifications-loading">Cargando notificaciones...</div>;
  }

  return (
    <div className="notifications-center">
      <h1 className="page-title">Centro de Notificaciones</h1>

      <div className="sync-status-card">
        <strong>Sincronizacion offline:</strong>{' '}
        {syncStatus.online ? '🟢 En linea' : '🟠 Sin conexion'}
        {' | '}
        Pendientes: {syncStatus.pendingCount}
      </div>



      <div className="filters-toolbar">
        <div className="filters-row">
          <button className={`filter-chip ${viewFilter === 'all' ? 'active' : ''}`} onClick={() => setViewFilter('all')}>
            Todo
          </button>
          <button className={`filter-chip ${viewFilter === 'messaging' ? 'active' : ''}`} onClick={() => setViewFilter('messaging')}>
            Solo mensajeria
          </button>
          <button className={`filter-chip ${viewFilter === 'audit' ? 'active' : ''}`} onClick={() => setViewFilter('audit')}>
            Solo auditoria
          </button>
          <button className={`filter-chip ${timeFilter === 'today' ? 'active' : ''}`} onClick={() => setTimeFilter(timeFilter === 'today' ? 'all' : 'today')}>
            Hoy
          </button>
          <button className={`filter-chip ${timeFilter === 'failures' ? 'active' : ''}`} onClick={() => setTimeFilter(timeFilter === 'failures' ? 'all' : 'failures')}>
            Fallidos
          </button>
        </div>
        <input
          className="notifications-search"
          type="text"
          placeholder="Buscar por usuario, herramienta, SID o loanId..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      <div className="notifications-grid">
        {viewFilter !== 'audit' && (
        <section className="notifications-panel">
          <h2>Mensajeria (envio/estado)</h2>
          {filteredDeliveries.length === 0 ? (
            <p className="empty-text">Sin eventos de mensajeria.</p>
          ) : (
            <div className="notification-list">
              {filteredDeliveries.map((item) => (
                <div key={item.id} className={`notification-item ${item.sent ? 'ok' : 'error'}`}>
                  <div className="notification-title">
                    {item.sent ? '✅ Enviado' : '❌ Fallido'} - {item.subject || 'Mensaje'}
                  </div>
                  <div className="notification-meta">
                    Para: {item.to || 'N/A'} | Canal: {item.channel || 'N/A'} | SID: {item.providerMessageSid || 'N/A'}
                  </div>
                  <div className="notification-meta">
                    Reintentos: {item.retryCount || 0}
                    {item.providerErrorCode ? ` | Codigo: ${item.providerErrorCode}` : ''}
                    {item.reason ? ` | Motivo: ${item.reason}` : ''}
                  </div>
                  <small>{new Date(item.createdAt).toLocaleString()}</small>
                </div>
              ))}
            </div>
          )}
        </section>
        )}

        {viewFilter !== 'messaging' && (
        <section className="notifications-panel">
          <h2>Auditoria de Acciones</h2>
          {filteredLogs.length === 0 ? (
            <p className="empty-text">Sin logs registrados.</p>
          ) : (
            <div className="notification-list">
              {filteredLogs.map((log) => (
                <div key={log.id} className="notification-item info">
                  <div className="notification-title">
                    <span className={`action-chip chip-${getAuditKind(log.action)}`}>{actionLabel(log.action)}</span>
                  </div>
                  <div className="notification-details">
                    {buildAuditLines(log).map((line, idx) => (
                      <div key={`${log.id}-line-${idx}`} className="notification-meta">
                        {line}
                      </div>
                    ))}
                  </div>
                  <small>{toDateSafe(log.timestamp)?.toLocaleString() || 'Fecha no disponible'}</small>
                </div>
              ))}
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}

export default NotificationsCenter;
