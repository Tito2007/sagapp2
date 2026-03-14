import React, { useState, useEffect, useContext } from 'react';
import { AppContext } from '../../renderer/App';
import { getAllLoans, getAllTools, getAllLogs, getAllEmployees } from '../../services/firebaseService';
import { isLoanOverdue, LOAN_STATUS, TOOL_STATUS } from '../../utils/validators';
import { sendOverdue24hReminder } from '../../services/messagingService';
import PredictiveAlerts from './PredictiveAlerts';
import './Dashboard.css';

// Mapa de códigos de auditoría a texto legible en español
const AUDIT_ACTION_LABELS = {
  LOAN_CREATED: 'Préstamo registrado',
  LOAN_RETURNED: 'Herramienta devuelta',
  LOST_TOOL_RETURNED: 'Devolución por extravío',
  LOAN_CANCELLED: 'Préstamo cancelado',
  TOOL_UPDATED: 'Herramienta actualizada',
  TOOL_CREATED: 'Herramienta creada',
  TOOL_DELETED: 'Herramienta eliminada',
  LOAN_OVER_8H_REMINDER: 'Recordatorio de préstamo (>8h)',
  CONSUMABLE_USAGE_RECORDED: 'Uso de consumible registrado',
  CONSUMABLE_RETURN_UPDATED: 'Devolución de consumible actualizada',
};

function Dashboard({ syncStatus, setActiveTab }) {
  const { notifications } = useContext(AppContext);
  const [stats, setStats] = useState({
    totalTools: 0,
    availableTools: 0,
    inUseTools: 0,
    damagedTools: 0,
    activeLoans: 0,
    overdueLoans: 0,
    lateReturnRate: 0,
    damageLossRate: 0,
  });
  const [allTools, setAllTools] = useState([]);
  const [recentActivity, setRecentActivity] = useState([]);
  const [topBorrowedTools, setTopBorrowedTools] = useState([]);
  const [topDepartments, setTopDepartments] = useState([]);
  const [recentAudit, setRecentAudit] = useState([]);
  const [activeToolHolders, setActiveToolHolders] = useState([]);
  const [overdueHolders, setOverdueHolders] = useState([]);
  const [toolLookupQuery, setToolLookupQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [toolsModal, setToolsModal] = useState(null);
  const [notifyingOverdue, setNotifyingOverdue] = useState(null);
  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      setLoading(true);

      // Cargar herramientas
      const [tools, loans, logs, employees] = await Promise.all([
        getAllTools(),
        getAllLoans(),
        getAllLogs(),
        getAllEmployees(),
      ]);

      setAllTools(tools);

      // Calcular estadísticas
      const toolStats = {
        totalTools: tools.length,
        availableTools: tools.filter(t => t.status === TOOL_STATUS.AVAILABLE).length,
        inUseTools: tools.filter(t => t.status === TOOL_STATUS.IN_USE).length,
        damagedTools: tools.filter(t => t.status === TOOL_STATUS.DAMAGED).length,
      };

      const activeLoansList = loans.filter(l => l.status === LOAN_STATUS.ACTIVE);
      const overdueList = activeLoansList.filter(l => isLoanOverdue(l.createdAt.toDate ? l.createdAt.toDate() : l.createdAt));
      const returnedLoans = loans.filter((l) => l.status === LOAN_STATUS.RETURNED || l.status === 'returned');
      const lateReturns = returnedLoans.filter((l) => {
        const start = l.createdAt?.toDate ? l.createdAt.toDate() : new Date(l.createdAt);
        const end = l.returnedAt?.toDate ? l.returnedAt.toDate() : new Date(l.returnedAt);
        if (Number.isNaN(start?.getTime?.()) || Number.isNaN(end?.getTime?.())) return false;
        return end.getTime() - start.getTime() > 24 * 60 * 60 * 1000;
      }).length;

      const damagedOrLost = logs.filter((log) => ['LOST_TOOL_RETURNED', 'TOOL_DAMAGED', 'LOAN_RETURNED'].includes(log.action)).filter((log) => {
        if (log.action !== 'LOAN_RETURNED') return true;
        return String(log?.details?.condition || '').toLowerCase() === 'damaged';
      }).length;

      const loanStats = {
        activeLoans: activeLoansList.length,
        overdueLoans: overdueList.length,
        lateReturnRate: returnedLoans.length ? Math.round((lateReturns / returnedLoans.length) * 100) : 0,
        damageLossRate: loans.length ? Math.round((damagedOrLost / loans.length) * 100) : 0,
      };

      setStats({ ...toolStats, ...loanStats });

      const empByNomina = employees.reduce((acc, e) => {
        if (e.nomina) acc[e.nomina] = e;
        if (e.id) acc[e.id] = e;
        if (e.firestoreDocId) acc[e.firestoreDocId] = e;
        return acc;
      }, {});
      const holders = activeLoansList
        .map((loan) => ({
          loanId: loan.id,
          toolId: loan.toolId || 'N/A',
          toolNomina: loan.toolNomina || 'N/A',
          toolName: loan.toolName || 'Sin nombre',
          userNomina: loan.userNomina || 'N/A',
          userId: loan.userId,
          userName: loan.userName || loan.userId || 'Sin nombre',
          createdAt: loan.createdAt?.toDate ? loan.createdAt.toDate() : new Date(loan.createdAt),
        }))
        .sort((a, b) => String(a.toolName).localeCompare(String(b.toolName)));

      setActiveToolHolders(holders);

      const overdue = overdueList
        .map((loan) => {
          const createdAt = loan.createdAt?.toDate ? loan.createdAt.toDate() : new Date(loan.createdAt);
          const emp = empByNomina[loan.userNomina] || empByNomina[loan.userId] || employees.find(e => e.nomina === loan.userNomina || e.firestoreDocId === loan.userId);
          const elapsedHours = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60);
          return {
            loanId: loan.id,
            toolId: loan.toolId || 'N/A',
            toolNomina: loan.toolNomina || 'N/A',
            toolName: loan.toolName || 'Sin nombre',
            userNomina: loan.userNomina || 'N/A',
            userName: loan.userName || emp?.name || loan.userId || 'Sin nombre',
            phone: emp?.phone || null,
            createdAt,
            elapsedHours,
          };
        })
        .sort((a, b) => String(a.toolName).localeCompare(String(b.toolName)));
      setOverdueHolders(overdue);

      // Actividad reciente de las últimas 24 horas (máximo 10)
      const now = new Date();
      const twentyFourHoursAgo = new Date(now.getTime() - (24 * 60 * 60 * 1000));

      const recentActivities = loans
        .map((loan) => {
          const loanDate = loan.createdAt?.toDate ? loan.createdAt.toDate() : new Date(loan.createdAt);
          return { ...loan, __loanDate: loanDate };
        })
        .filter((loan) => loan.__loanDate >= twentyFourHoursAgo)
        .sort((a, b) => b.__loanDate - a.__loanDate)
        .slice(0, 10)
        .map(loan => ({
          id: loan.id,
          type: loan.status === 'active' ? 'Salida' : 'Devolución',
          user: loan.userId,
          tool: loan.toolName,
          time: loan.__loanDate,
          status: loan.status,
        }));

      setRecentActivity(recentActivities);

      const loanCountByTool = loans.reduce((acc, loan) => {
        const key = loan.toolName || 'Sin nombre';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});

      setTopBorrowedTools(
        Object.entries(loanCountByTool)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
      );

      const departmentByNomina = employees.reduce((acc, employee) => {
        acc[employee.nomina] = employee.departmentName || employee.department || 'Sin departamento';
        return acc;
      }, {});

      const loanCountByDepartment = loans.reduce((acc, loan) => {
        const department = departmentByNomina[loan.userNomina] || 'Sin departamento';
        acc[department] = (acc[department] || 0) + 1;
        return acc;
      }, {});

      setTopDepartments(
        Object.entries(loanCountByDepartment)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
      );

      setRecentAudit(
        [...logs]
          .sort((a, b) => new Date(b.timestamp?.seconds ? b.timestamp.seconds * 1000 : b.timestamp || 0) - new Date(a.timestamp?.seconds ? a.timestamp.seconds * 1000 : a.timestamp || 0))
          .slice(0, 10)
      );
    } catch (error) {
      console.error('Error cargando datos:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="dashboard-loading">Cargando...</div>;
  }

  const normalizedQuery = toolLookupQuery.trim().toLowerCase();
  const filteredToolHolders = !normalizedQuery
    ? activeToolHolders
    : activeToolHolders.filter((item) => {
        const haystack = [item.toolName, item.toolNomina, item.toolId, item.userName, item.userNomina]
          .join(' ')
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      });

  return (
    <div className="dashboard">
      <h1 className="dashboard-title">Panel de Control</h1>

      {/* ESCUDO DE PREVENCIÓN */}
      <PredictiveAlerts tools={allTools} />

      {/* INDICADORES RÁPIDOS */}
      <div className="indicators-grid">
        <div
          className="indicator-card indicator-total indicator-clickable"
          onClick={() => setActiveTab && setActiveTab('inventory')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && setActiveTab && setActiveTab('inventory')}
          aria-label="Ir a Inventario"
        >
          <div className="indicator-icon">📦</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.totalTools}</div>
            <div className="indicator-label">Total Herramientas</div>
          </div>
        </div>

        <div
          className="indicator-card indicator-available indicator-clickable"
          onClick={() => setToolsModal('disponibles')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && setToolsModal('disponibles')}
          aria-label="Ver herramientas disponibles"
        >
          <div className="indicator-icon">✅</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.availableTools}</div>
            <div className="indicator-label">Disponibles</div>
          </div>
        </div>

        <div
          className="indicator-card indicator-inuse indicator-clickable"
          onClick={() => setToolsModal('enUso')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && setToolsModal('enUso')}
          aria-label="Ver herramientas en uso"
        >
          <div className="indicator-icon">⚙️</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.inUseTools}</div>
            <div className="indicator-label">En Uso</div>
          </div>
        </div>

        <div
          className="indicator-card indicator-damaged indicator-clickable"
          onClick={() => setToolsModal('danadas')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && setToolsModal('danadas')}
          aria-label="Ver herramientas dañadas"
        >
          <div className="indicator-icon">⚠️</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.damagedTools}</div>
            <div className="indicator-label">Dañadas</div>
          </div>
        </div>

        <div
          className="indicator-card indicator-overdue indicator-clickable"
          onClick={() => setToolsModal('atrasadas')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && setToolsModal('atrasadas')}
          aria-label="Ver herramientas atrasadas"
        >
          <div className="indicator-icon">⏰</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.overdueLoans}</div>
            <div className="indicator-label">Atrasadas (&gt;24h)</div>
          </div>
        </div>
      </div>

      {/* MODAL LISTA DE HERRAMIENTAS */}
      {toolsModal && (
        <div className="tools-modal-overlay" onClick={() => setToolsModal(null)}>
          <div className="tools-modal" onClick={(e) => e.stopPropagation()}>
            <div className="tools-modal-header">
              <h2>
                {toolsModal === 'disponibles' && 'Herramientas disponibles'}
                {toolsModal === 'enUso' && 'Herramientas en uso'}
                {toolsModal === 'danadas' && 'Herramientas dañadas'}
                {toolsModal === 'atrasadas' && 'Herramientas atrasadas (>24h)'}
              </h2>
              <button type="button" className="tools-modal-close" onClick={() => setToolsModal(null)} aria-label="Cerrar">
                ×
              </button>
            </div>
            <div className="tools-modal-body">
              {toolsModal === 'disponibles' && (
                (() => {
                  const list = allTools.filter(t => t.status === TOOL_STATUS.AVAILABLE);
                  return list.length === 0 ? (
                    <p className="tools-modal-empty">No hay herramientas disponibles</p>
                  ) : (
                    <ul className="tools-modal-list">
                      {list.map(t => (
                        <li key={t.id}>{t.name || t.id} — {t.nomina || t.code || '—'}</li>
                      ))}
                    </ul>
                  );
                })()
              )}
              {toolsModal === 'enUso' && (
                (() => {
                  const display = activeToolHolders;
                  return display.length === 0 ? (
                    <p className="tools-modal-empty">No hay herramientas en uso</p>
                  ) : (
                    <table className="tools-modal-table">
                      <thead>
                        <tr><th>Herramienta</th><th>Código</th><th>Usuario</th><th>Nómina</th></tr>
                      </thead>
                      <tbody>
                        {display.map((item, i) => (
                          <tr key={item.loanId || i}>
                            <td>{item.toolName}</td>
                            <td>{item.toolNomina !== 'N/A' ? item.toolNomina : item.toolId}</td>
                            <td>{item.userName}</td>
                            <td>{item.userNomina}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })()
              )}
              {toolsModal === 'danadas' && (
                (() => {
                  const list = allTools.filter(t => t.status === TOOL_STATUS.DAMAGED);
                  return list.length === 0 ? (
                    <p className="tools-modal-empty">No hay herramientas dañadas</p>
                  ) : (
                    <ul className="tools-modal-list">
                      {list.map(t => (
                        <li key={t.id}>{t.name || t.id} — {t.nomina || t.code || '—'}</li>
                      ))}
                    </ul>
                  );
                })()
              )}
              {toolsModal === 'atrasadas' && (
                (() => {
                  if (overdueHolders.length === 0) {
                    return <p className="tools-modal-empty">No hay herramientas atrasadas</p>;
                  }
                  const handleNotifyOne = async (holder) => {
                    if (!holder.phone) {
                      alert(`${holder.userName} no tiene teléfono registrado.`);
                      return;
                    }
                    setNotifyingOverdue(holder.loanId);
                    try {
                      const r = await sendOverdue24hReminder({
                        employeeName: holder.userName,
                        phone: holder.phone,
                        toolName: holder.toolName,
                        elapsedHours: holder.elapsedHours,
                      });
                      alert(r.sent ? 'Mensaje enviado.' : r.reason || 'No se pudo enviar.');
                    } catch (e) {
                      alert('Error al enviar: ' + (e?.message || e));
                    } finally {
                      setNotifyingOverdue(null);
                    }
                  };
                  const handleNotifyAll = async () => {
                    const withPhone = overdueHolders.filter(h => h.phone);
                    if (withPhone.length === 0) {
                      alert('Ningún empleado tiene teléfono registrado.');
                      return;
                    }
                    setNotifyingOverdue('all');
                    let sent = 0;
                    for (const h of withPhone) {
                      try {
                        const r = await sendOverdue24hReminder({
                          employeeName: h.userName,
                          phone: h.phone,
                          toolName: h.toolName,
                          elapsedHours: h.elapsedHours,
                        });
                        if (r.sent) sent++;
                      } catch (e) {
                        console.error('Error enviando a', h.userName, e);
                      }
                    }
                    setNotifyingOverdue(null);
                    alert(`Se enviaron ${sent} de ${withPhone.length} mensajes.`);
                  };
                  return (
                    <>
                      <div className="tools-modal-actions">
                        <button type="button" className="btn btn-primary" onClick={handleNotifyAll} disabled={notifyingOverdue === 'all'}>
                          {notifyingOverdue === 'all' ? 'Enviando...' : 'Notificar a todos'}
                        </button>
                      </div>
                      <table className="tools-modal-table">
                        <thead>
                          <tr><th>Herramienta</th><th>Usuario</th><th>Nómina</th><th>Acción</th></tr>
                        </thead>
                        <tbody>
                          {overdueHolders.map((holder) => (
                            <tr key={holder.loanId}>
                              <td>{holder.toolName}</td>
                              <td>{holder.userName}</td>
                              <td>{holder.userNomina}</td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-small btn-primary"
                                  onClick={() => handleNotifyOne(holder)}
                                  disabled={!holder.phone || notifyingOverdue === holder.loanId}
                                >
                                  {notifyingOverdue === holder.loanId ? 'Enviando...' : 'Notificar'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      )}

      <section className="alerts-section">
        <h2 className="section-title">KPIs Operativos</h2>
        <div className="kpi-columns">
          <div>
            <h3>Herramientas mas prestadas</h3>
            {topBorrowedTools.length === 0 ? (
              <p className="empty-text">Sin datos</p>
            ) : (
              <ul className="kpi-list">
                {topBorrowedTools.map(([name, count]) => (
                  <li key={name}>{name} <strong>({count})</strong></li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3>Top departamentos</h3>
            {topDepartments.length === 0 ? (
              <p className="empty-text">Sin datos</p>
            ) : (
              <ul className="kpi-list">
                {topDepartments.map(([name, count]) => (
                  <li key={name}>{name} <strong>({count})</strong></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* MONITOR DE ALERTAS */}
      <section className="alerts-section">
        <h2 className="section-title">Buscar Quien Tiene Una Herramienta</h2>
        <div className="lookup-controls">
          <input
            type="text"
            className="lookup-input"
            placeholder="Escribe nombre, codigo o nomina de herramienta..."
            value={toolLookupQuery}
            onChange={(event) => setToolLookupQuery(event.target.value)}
          />
          <span className="lookup-count">{filteredToolHolders.length} coincidencia(s)</span>
        </div>

        {filteredToolHolders.length === 0 ? (
          <p className="empty-text">No hay herramientas activas para esa busqueda.</p>
        ) : (
          <table className="activity-table">
            <thead>
              <tr>
                <th>Herramienta</th>
                <th>Codigo</th>
                <th>Usuario</th>
                <th>Nomina</th>
                <th>Desde</th>
              </tr>
            </thead>
            <tbody>
              {filteredToolHolders.map((item) => (
                <tr key={item.loanId}>
                  <td>{item.toolName}</td>
                  <td>{item.toolNomina !== 'N/A' ? item.toolNomina : item.toolId}</td>
                  <td>{item.userName}</td>
                  <td>{item.userNomina}</td>
                  <td>{Number.isNaN(item.createdAt?.getTime?.()) ? 'N/A' : item.createdAt.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="alerts-section">
        <h2 className="section-title">Monitor de Alertas en Tiempo Real</h2>
        <div className="alerts-container">
          {notifications.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">🔔</div>
              <p>No hay alertas en este momento</p>
            </div>
          ) : (
            <div className="alerts-list">
              {notifications.map((alert, idx) => (
                <div key={idx} className={`alert alert-${alert.type}`}>
                  <strong>{alert.title}</strong>
                  <p>{alert.description}</p>
                  <small>{new Date(alert.timestamp).toLocaleTimeString()}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ACTIVIDAD RECIENTE */}
      <section className="recent-activity-section">
        <h2 className="section-title">Actividad Reciente</h2>
        {recentActivity.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">📚</div>
            <p>Sin actividad registrada</p>
          </div>
        ) : (
          <table className="activity-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Usuario</th>
                <th>Herramienta</th>
                <th>Hora</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {recentActivity.map(activity => (
                <tr key={activity.id}>
                  <td><strong>{activity.type}</strong></td>
                  <td>{activity.user}</td>
                  <td>{activity.tool}</td>
                  <td>{activity.time.toLocaleTimeString()}</td>
                  <td>
                    <span className={`badge badge-${activity.status === 'active' ? 'warning' : 'success'}`}>
                      {activity.status === 'active' ? 'Activo' : 'Devuelto'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="recent-activity-section">
        <h2 className="section-title">Auditoria Reciente</h2>
        {!recentAudit.length ? (
          <div className="empty-state">
            <div className="empty-icon">🧾</div>
            <p>Sin eventos de auditoria</p>
          </div>
        ) : (
          <table className="activity-table">
            <thead>
              <tr>
                <th>Accion</th>
                <th>Usuario</th>
                <th>Detalle</th>
                <th>Fecha</th>
              </tr>
            </thead>
            <tbody>
              {recentAudit.map((log) => {
                const date = log.timestamp?.seconds
                  ? new Date(log.timestamp.seconds * 1000)
                  : new Date(log.timestamp);
                const actionLabel = AUDIT_ACTION_LABELS[log.action] || log.action;
                const detail = log.details?.tool || log.details?.user || (log.details ? JSON.stringify(log.details) : '');
                return (
                  <tr key={log.id}>
                    <td>{actionLabel}</td>
                    <td>{log.user || 'N/A'}</td>
                    <td>{detail || '—'}</td>
                    <td>{Number.isNaN(date.getTime()) ? 'N/A' : date.toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="alerts-section">
        <h2 className="section-title">Estado de Sincronizacion</h2>
        <p>
          Conexion: {syncStatus?.online ? '🟢 En linea' : '🟠 Offline'} | Pendientes: {syncStatus?.pendingCount ?? 0}
        </p>
      </section>
    </div>
  );
}

export default Dashboard;
