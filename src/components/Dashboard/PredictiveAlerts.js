import React, { useState } from 'react';
import { computePredictiveAlerts } from '../../utils/predictiveMaintenance';
import './PredictiveAlerts.css';

const SEVERITY_CONFIG = {
  critical: {
    label: 'CRÍTICO',
    icon: '🔴',
    headerIcon: '⛔',
    color: '#dc2626',
    bg: '#fef2f2',
    border: '#fca5a5',
    barColor: '#dc2626',
  },
  warning: {
    label: 'PREVENCIÓN',
    icon: '🟠',
    headerIcon: '⚠️',
    color: '#c2410c',
    bg: '#fff7ed',
    border: '#fdba74',
    barColor: '#f97316',
  },
  info: {
    label: 'ATENCIÓN',
    icon: '🟡',
    headerIcon: '💡',
    color: '#854d0e',
    bg: '#fefce8',
    border: '#fde047',
    barColor: '#eab308',
  },
};

function AlertCard({ alert }) {
  const cfg = SEVERITY_CONFIG[alert.severity];

  return (
    <div
      className={`pa-card pa-card--${alert.severity}`}
      style={{ background: cfg.bg, borderColor: cfg.border }}
    >
      <div className="pa-card-header">
        <span className="pa-card-icon">{cfg.headerIcon}</span>
        <div className="pa-card-title-block">
          <span className="pa-card-tool-name">{alert.tool.name || 'Herramienta'}</span>
          {alert.tool.brand && (
            <span className="pa-card-brand">{alert.tool.brand}</span>
          )}
          {alert.tool.model && (
            <span className="pa-card-model">{alert.tool.model}</span>
          )}
        </div>
        <span className="pa-card-badge" style={{ background: cfg.color }}>
          {cfg.icon} {cfg.label}
        </span>
      </div>

      <p className="pa-card-message" style={{ color: cfg.color }}>
        {alert.message}
      </p>

      <div className="pa-progress-block">
        <div className="pa-progress-labels">
          <span className="pa-progress-label-left">Último mantenimiento: hace {alert.daysSinceLast} día{alert.daysSinceLast !== 1 ? 's' : ''}</span>
          <span className="pa-progress-label-right" style={{ color: cfg.color }}>
            {alert.pct}% del ciclo
          </span>
        </div>
        <div className="pa-progress-track">
          <div
            className="pa-progress-fill"
            style={{
              width: `${Math.min(alert.pct, 100)}%`,
              background: cfg.barColor,
            }}
          />
          {/* Marca de 85% (umbral warning) */}
          <div className="pa-progress-marker pa-progress-marker--85" title="Umbral de prevención (85%)" />
        </div>
        <div className="pa-progress-sublabels">
          <span>0 días</span>
          <span>Ciclo promedio: ~{alert.avgIntervalDays} días</span>
        </div>
      </div>

      <div className="pa-card-footer">
        <span className="pa-card-meta">
          Basado en {alert.maintenanceCount} mantenimiento{alert.maintenanceCount !== 1 ? 's' : ''} histórico{alert.maintenanceCount !== 1 ? 's' : ''}
        </span>
        {alert.lastMaintenance && (
          <span className="pa-card-meta">
            Último: {alert.lastMaintenance.toLocaleDateString()}
          </span>
        )}
      </div>
    </div>
  );
}

export default function PredictiveAlerts({ tools }) {
  const [collapsed, setCollapsed] = useState(false);

  const alerts = computePredictiveAlerts(tools || []);

  const criticalCount = alerts.filter(a => a.severity === 'critical').length;
  const warningCount = alerts.filter(a => a.severity === 'warning').length;
  const infoCount = alerts.filter(a => a.severity === 'info').length;

  return (
    <section className="pa-section">
      <button
        className="pa-section-header"
        onClick={() => setCollapsed(c => !c)}
        type="button"
      >
        <div className="pa-section-title-row">
          <span className="pa-shield-icon">🛡️</span>
          <h2 className="pa-section-title">Escudo de Prevención — Alertas Predictivas</h2>
          {alerts.length > 0 && (
            <div className="pa-summary-badges">
              {criticalCount > 0 && (
                <span className="pa-summary-badge pa-summary-badge--critical">
                  ⛔ {criticalCount} crítica{criticalCount !== 1 ? 's' : ''}
                </span>
              )}
              {warningCount > 0 && (
                <span className="pa-summary-badge pa-summary-badge--warning">
                  ⚠️ {warningCount} prevención
                </span>
              )}
              {infoCount > 0 && (
                <span className="pa-summary-badge pa-summary-badge--info">
                  💡 {infoCount} atención
                </span>
              )}
            </div>
          )}
        </div>
        <span className="pa-collapse-icon">{collapsed ? '▼' : '▲'}</span>
      </button>

      {!collapsed && (
        <div className="pa-body">
          {alerts.length === 0 ? (
            <div className="pa-empty">
              <span className="pa-empty-icon">✅</span>
              <p className="pa-empty-text">
                Todas las herramientas están dentro de su ciclo de mantenimiento.
              </p>
              <p className="pa-empty-sub">
                El sistema analiza el historial de mantenimiento para predecir cuándo
                necesitará revisión cada herramienta.
              </p>
            </div>
          ) : (
            <>
              <p className="pa-intro">
                El sistema analizó el historial de mantenimiento de tus herramientas
                y detectó {alerts.length} alerta{alerts.length !== 1 ? 's' : ''} predictiva{alerts.length !== 1 ? 's' : ''}.
              </p>
              <div className="pa-alerts-grid">
                {alerts.map(alert => (
                  <AlertCard key={alert.tool.id} alert={alert} />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
