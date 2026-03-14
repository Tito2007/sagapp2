import React, { useState, useEffect, useContext } from 'react';
import { AppContext } from '../../renderer/App';
import { getAllLoans, getAllTools, getAllLogs, getAllEmployees } from '../../services/firebaseService';
import { isLoanOverdue, LOAN_STATUS, TOOL_STATUS } from '../../utils/validators';
import PredictiveAlerts from './PredictiveAlerts';
import './Dashboard.css';

function Dashboard({ syncStatus }) {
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
  const [toolLookupQuery, setToolLookupQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [esp32State, setEsp32State] = useState({ connected: false, path: null, baudRate: 115200, lastMessageAt: null, lastError: null });
  const [esp32Ports, setEsp32Ports] = useState([]);
  const [selectedEsp32Port, setSelectedEsp32Port] = useState('');
  const [esp32Messages, setEsp32Messages] = useState([]);
  const [esp32Busy, setEsp32Busy] = useState(false);

  const hasEsp32Api = Boolean(window?.electron?.esp32);

  useEffect(() => {
    loadDashboardData();
  }, []);

  useEffect(() => {
    if (!hasEsp32Api) {
      return undefined;
    }

    let unsubscribeState = null;
    let unsubscribeData = null;
    let unsubscribeError = null;

    const initializeEsp32 = async () => {
      try {
        const [ports, state] = await Promise.all([
          window.electron.esp32.listPorts(),
          window.electron.esp32.getState(),
        ]);

        setEsp32Ports(ports);
        setEsp32State(state);

        if (state?.path) {
          setSelectedEsp32Port(state.path);
        } else if (ports?.length) {
          setSelectedEsp32Port(ports[0].path);
        }
      } catch (error) {
        console.error('Error inicializando ESP32:', error);
      }

      unsubscribeState = window.electron.esp32.onState((state) => {
        setEsp32State(state);
      });

      unsubscribeData = window.electron.esp32.onData((event) => {
        setEsp32Messages((prev) => [event, ...prev].slice(0, 12));
      });

      unsubscribeError = window.electron.esp32.onError((event) => {
        console.error('ESP32 error:', event?.message || event);
      });
    };

    initializeEsp32();

    return () => {
      if (unsubscribeState) unsubscribeState();
      if (unsubscribeData) unsubscribeData();
      if (unsubscribeError) unsubscribeError();
    };
  }, [hasEsp32Api]);

  const refreshEsp32Ports = async () => {
    if (!hasEsp32Api) {
      return;
    }

    try {
      const ports = await window.electron.esp32.listPorts();
      setEsp32Ports(ports);
      if (!selectedEsp32Port && ports.length > 0) {
        setSelectedEsp32Port(ports[0].path);
      }
    } catch (error) {
      console.error('Error listando puertos ESP32:', error);
    }
  };

  const connectEsp32 = async () => {
    if (!hasEsp32Api || !selectedEsp32Port) {
      return;
    }

    setEsp32Busy(true);
    try {
      const state = await window.electron.esp32.connect({
        path: selectedEsp32Port,
        baudRate: 115200,
      });
      setEsp32State(state);
      await window.electron.esp32.sendLine('{"cmd":"ping"}');
    } catch (error) {
      console.error('Error conectando ESP32:', error);
    } finally {
      setEsp32Busy(false);
    }
  };

  const disconnectEsp32 = async () => {
    if (!hasEsp32Api) {
      return;
    }

    setEsp32Busy(true);
    try {
      const state = await window.electron.esp32.disconnect();
      setEsp32State(state);
    } catch (error) {
      console.error('Error desconectando ESP32:', error);
    } finally {
      setEsp32Busy(false);
    }
  };

  const pingEsp32 = async () => {
    if (!hasEsp32Api || !esp32State.connected) {
      return;
    }

    try {
      await window.electron.esp32.sendLine('{"cmd":"ping"}');
    } catch (error) {
      console.error('Error enviando ping a ESP32:', error);
    }
  };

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

      const holders = activeLoansList
        .map((loan) => ({
          loanId: loan.id,
          toolId: loan.toolId || 'N/A',
          toolNomina: loan.toolNomina || 'N/A',
          toolName: loan.toolName || 'Sin nombre',
          userNomina: loan.userNomina || 'N/A',
          userName: loan.userName || loan.userId || 'Sin nombre',
          createdAt: loan.createdAt?.toDate ? loan.createdAt.toDate() : new Date(loan.createdAt),
        }))
        .sort((a, b) => String(a.toolName).localeCompare(String(b.toolName)));

      setActiveToolHolders(holders);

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
        <div className="indicator-card indicator-total">
          <div className="indicator-icon">📦</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.totalTools}</div>
            <div className="indicator-label">Total Herramientas</div>
          </div>
        </div>

        <div className="indicator-card indicator-available">
          <div className="indicator-icon">✅</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.availableTools}</div>
            <div className="indicator-label">Disponibles</div>
          </div>
        </div>

        <div className="indicator-card indicator-inuse">
          <div className="indicator-icon">⚙️</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.inUseTools}</div>
            <div className="indicator-label">En Uso</div>
          </div>
        </div>

        <div className="indicator-card indicator-damaged">
          <div className="indicator-icon">⚠️</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.damagedTools}</div>
            <div className="indicator-label">Dañadas</div>
          </div>
        </div>

        <div className="indicator-card indicator-overdue">
          <div className="indicator-icon">⏰</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.overdueLoans}</div>
            <div className="indicator-label">Atrasadas (&gt;24h)</div>
          </div>
        </div>

        <div className="indicator-card indicator-active">
          <div className="indicator-icon">📋</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.activeLoans}</div>
            <div className="indicator-label">Préstamos Activos</div>
          </div>
        </div>

        <div className="indicator-card indicator-active">
          <div className="indicator-icon">📉</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.lateReturnRate}%</div>
            <div className="indicator-label">Tasa devolucion tardia</div>
          </div>
        </div>

        <div className="indicator-card indicator-damaged">
          <div className="indicator-icon">🧯</div>
          <div className="indicator-content">
            <div className="indicator-value">{stats.damageLossRate}%</div>
            <div className="indicator-label">Tasa dano/perdida</div>
          </div>
        </div>
      </div>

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
                return (
                  <tr key={log.id}>
                    <td>{log.action}</td>
                    <td>{log.user || 'N/A'}</td>
                    <td>{log.details?.tool || log.details?.user || JSON.stringify(log.details || {})}</td>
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

      <section className="alerts-section">
        <h2 className="section-title">Integracion ESP32</h2>
        {!hasEsp32Api ? (
          <p className="empty-text">La API de Electron para ESP32 no esta disponible en este entorno.</p>
        ) : (
          <div className="esp32-panel">
            <div className="esp32-controls">
              <select
                value={selectedEsp32Port}
                onChange={(event) => setSelectedEsp32Port(event.target.value)}
                className="esp32-select"
                disabled={esp32Busy}
              >
                <option value="">Selecciona un puerto</option>
                {esp32Ports.map((port) => (
                  <option key={port.path} value={port.path}>
                    {port.friendlyName || port.path}
                  </option>
                ))}
              </select>
              <button className="btn-esp32" onClick={refreshEsp32Ports} disabled={esp32Busy}>Actualizar puertos</button>
              {!esp32State.connected ? (
                <button className="btn-esp32 btn-esp32-connect" onClick={connectEsp32} disabled={esp32Busy || !selectedEsp32Port}>
                  Conectar
                </button>
              ) : (
                <button className="btn-esp32 btn-esp32-disconnect" onClick={disconnectEsp32} disabled={esp32Busy}>
                  Desconectar
                </button>
              )}
              <button className="btn-esp32" onClick={pingEsp32} disabled={!esp32State.connected || esp32Busy}>Ping</button>
            </div>
            <p className="esp32-state-line">
              Estado: {esp32State.connected ? '🟢 Conectado' : '🔴 Desconectado'}
              {esp32State.path ? ` | Puerto: ${esp32State.path}` : ''}
              {esp32State.lastMessageAt ? ` | Ultimo dato: ${new Date(esp32State.lastMessageAt).toLocaleTimeString()}` : ''}
            </p>
            {esp32State.lastError ? <p className="esp32-error">Error: {esp32State.lastError}</p> : null}

            <div className="esp32-feed">
              {esp32Messages.length === 0 ? (
                <p className="empty-text">Sin telemetria aun. Conecta el ESP32 y presiona Ping.</p>
              ) : (
                esp32Messages.map((event, index) => (
                  <div key={`${event.timestamp}-${index}`} className="esp32-feed-item">
                    <strong>{new Date(event.timestamp).toLocaleTimeString()}</strong>
                    <span>{event.parsed ? JSON.stringify(event.parsed) : event.raw}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default Dashboard;
