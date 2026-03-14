import React, { useState, useEffect, useContext } from 'react';
import { AppContext } from '../../renderer/App';
import { getAllLoans, getAllTools } from '../../services/firebaseService';
import { isLoanOverdue, LOAN_STATUS, TOOL_STATUS } from '../../utils/validators';
import './Dashboard.css';

function Dashboard() {
  const { notifications } = useContext(AppContext);
  const [stats, setStats] = useState({
    totalTools: 0,
    availableTools: 0,
    inUseTools: 0,
    damagedTools: 0,
    activeLoans: 0,
    overdueLoans: 0,
  });
  const [recentActivity, setRecentActivity] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      setLoading(true);

      // Cargar herramientas
      const tools = await getAllTools();
      const loans = await getAllLoans();

      // Calcular estadísticas
      const toolStats = {
        totalTools: tools.length,
        availableTools: tools.filter(t => t.status === TOOL_STATUS.AVAILABLE).length,
        inUseTools: tools.filter(t => t.status === TOOL_STATUS.IN_USE).length,
        damagedTools: tools.filter(t => t.status === TOOL_STATUS.DAMAGED).length,
      };

      const activeLoansList = loans.filter(l => l.status === LOAN_STATUS.ACTIVE);
      const overdueList = activeLoansList.filter(l => isLoanOverdue(l.createdAt.toDate ? l.createdAt.toDate() : l.createdAt));

      const loanStats = {
        activeLoans: activeLoansList.length,
        overdueLoans: overdueList.length,
      };

      setStats({ ...toolStats, ...loanStats });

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
    } catch (error) {
      console.error('Error cargando datos:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="dashboard-loading">Cargando...</div>;
  }

  return (
    <div className="dashboard">
      <h1 className="dashboard-title">Panel de Control</h1>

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
      </div>

      {/* MONITOR DE ALERTAS */}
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
    </div>
  );
}

export default Dashboard;
