import React from 'react';
import './Sidebar.css';

function Sidebar({ activeTab, setActiveTab, isOpen, toggleSidebar, currentUser, onLogout }) {
  const navItems = [
    { id: 'dashboard', label: 'Panel de Control', icon: '📊' },
    { id: 'notifications', label: 'Notificaciones', icon: '🔔' },
    { id: 'loans', label: 'Préstamos y Devoluciones', icon: '📦' },
    { id: 'inventory', label: 'Inventario', icon: '🔧' },
    { id: 'personnel', label: 'Personal', icon: '👥' },
    { id: 'pendientes', label: 'Pendientes', icon: '⏳' },
  ];

  // Agregar opción de administración solo si es admin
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
        </div>
        <button
          className="toggle-btn"
          onClick={toggleSidebar}
          title={isOpen ? 'Cerrar menú' : 'Abrir menú'}
        >
          {isOpen ? '◀' : '▶'}
        </button>
      </div>

      <nav className="sidebar-nav">
        {allNavItems.map(item => (
          <button
            key={item.id}
            className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
            title={item.label}
          >
            <span className="nav-icon">{item.icon}</span>
            {isOpen && <span className="nav-label">{item.label}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="user-info">
          <div className="user-avatar">👤</div>
          {isOpen && (
            <div className="user-details">
              <div className="user-name">{currentUser?.name || 'Usuario'}</div>
              <div className="user-role">
                {currentUser?.role === 'admin' ? '🔐 Administrador' : '👤 Operador'}
              </div>
            </div>
          )}
        </div>
        {isOpen && (
          <button className="btn-logout" onClick={onLogout} title="Cerrar sesión">
            🚪 Salir
          </button>
        )}
      </div>
    </aside>
  );
}

export default Sidebar;
