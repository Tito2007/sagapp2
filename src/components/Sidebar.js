import React from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import './Sidebar.css';

function Sidebar({ activeTab, setActiveTab, isOpen, toggleSidebar, onLogout }) {
  const { darkMode, toggleTheme } = useTheme();
  const { currentUser } = useAuth();

  const navItems = [
    { id: 'dashboard', label: 'Panel de Control', icon: '📊' },
    { id: 'notifications', label: 'Notificaciones', icon: '🔔' },
    { id: 'loans', label: 'Préstamos y Devoluciones', icon: '📦' },
    { id: 'inventory', label: 'Inventario', icon: '🔧' },
    { id: 'personnel', label: 'Personal', icon: '👥' },
    { id: 'pendientes', label: 'Pendientes', icon: '⏳' },
  ];

  const allNavItems = currentUser?.role === 'admin'
    ? [...navItems, { id: 'admin', label: 'Administración', icon: '🔐' }]
    : navItems;

  return (
    <aside className={`sidebar ${isOpen ? 'open' : 'closed'}`}>
      <div className="sidebar-header">
        <div className="sidebar-logo">
          <img
            src={`${process.env.PUBLIC_URL || ''}/logo-salon.png`}
            alt="Logo Salon de Asambleas"
            className="sidebar-logo-image"
          />
          <span className="sidebar-brand">SIGE</span>
        </div>
        <div className="sidebar-header-actions">
          <button
            type="button"
            className="toggle-btn"
            onClick={toggleSidebar}
            title={isOpen ? 'Contraer menú' : 'Expandir menú'}
          >
            {isOpen ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M9 18l6-6-6-6" />
              </svg>
            )}
          </button>
        </div>
      </div>

      <nav className="sidebar-nav">
        <div className="nav-section">
          <span className="nav-section-label">Menú principal</span>
          {allNavItems.map(item => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
              title={item.label}
            >
              <span className="nav-icon">{item.icon}</span>
              {isOpen && <span className="nav-label">{item.label}</span>}
            </button>
          ))}
        </div>
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className="theme-toggle-btn"
          onClick={toggleTheme}
          title={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
        >
          <span className="theme-toggle-icon">{darkMode ? '☀️' : '🌙'}</span>
          {isOpen && <span className="theme-toggle-label">{darkMode ? 'Modo claro' : 'Modo oscuro'}</span>}
        </button>
        <div className="user-info">
          <div className="user-avatar">
            <span>{currentUser?.name?.charAt(0)?.toUpperCase() || 'U'}</span>
          </div>
          {isOpen && (
            <div className="user-details">
              <div className="user-name">{currentUser?.name || 'Usuario'}</div>
              <div className="user-role">
                {currentUser?.role === 'admin' ? 'Administrador' : 'Operador'}
              </div>
            </div>
          )}
        </div>
        {isOpen && (
          <button type="button" className="btn-logout" onClick={onLogout} title="Cerrar sesión">
            <span className="btn-logout-icon">→</span>
            Cerrar sesión
          </button>
        )}
      </div>
    </aside>
  );
}

export default Sidebar;
