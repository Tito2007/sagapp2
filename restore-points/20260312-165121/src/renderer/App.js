import React, { useState, useEffect, createContext } from 'react';
import '../renderer/styles.css';
import Login from '../components/Login/Login';
import Sidebar from '../components/Sidebar';
import Dashboard from '../components/Dashboard/Dashboard';
import NotificationsCenter from '../components/NotificationsCenter/NotificationsCenter';
import LoansManagement from '../components/LoansManagement/LoansManagement';
import Inventory from '../components/Inventory/Inventory';
import Personnel from '../components/Personnel/Personnel';
import AdminPanel from '../components/AdminPanel/AdminPanel';
import { ensureAuthenticated } from '../services/firebaseService';
import { syncPendingOfflineMutations, getOfflineSyncStatus } from '../services/firebaseService';
import { processOverdueEmployeeLoanReminders } from '../services/loanReminderService';

// Contexto global
export const AppContext = createContext();

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [notifications, setNotifications] = useState([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState(getOfflineSyncStatus());

  useEffect(() => {
    const initializeAuth = async () => {
      try {
        await ensureAuthenticated();
      } catch (e) {
        console.error('Error initializing Firebase auth:', e);
      } finally {
        setFirebaseReady(true);
      }
    };

    initializeAuth();

    // Aquí se cargaría el usuario desde localStorage o Firebase
    const savedUser = localStorage.getItem('currentUser');
    if (savedUser) {
      try {
        setCurrentUser(JSON.parse(savedUser));
      } catch (e) {
        console.error('Error loading user:', e);
      }
    }
  }, []);

  useEffect(() => {
    const runSync = async () => {
      const status = await syncPendingOfflineMutations();
      setSyncStatus(status);

      if (status?.syncedCount > 0) {
        setNotifications((prev) => [
          {
            type: 'success',
            title: 'Sincronizacion completada',
            description: `Se sincronizaron ${status.syncedCount} cambio(s) pendientes.`,
            timestamp: new Date().toISOString(),
          },
          ...prev.slice(0, 49),
        ]);
      }
    };

    runSync();
    const timer = setInterval(runSync, 20000);
    const onlineListener = () => runSync();
    window.addEventListener('online', onlineListener);

    return () => {
      clearInterval(timer);
      window.removeEventListener('online', onlineListener);
    };
  }, []);

  useEffect(() => {
    if (!currentUser) {
      return undefined;
    }

    let running = false;

    const runReminderCheck = async () => {
      if (running) {
        return;
      }

      running = true;
      try {
        await processOverdueEmployeeLoanReminders();
      } catch (error) {
        console.error('Error en recordatorios automáticos >8h:', error);
      } finally {
        running = false;
      }
    };

    // Ejecutar al iniciar sesión y luego cada 5 minutos.
    runReminderCheck();
    const timer = setInterval(runReminderCheck, 5 * 60 * 1000);

    return () => clearInterval(timer);
  }, [currentUser]);

  // Atajos de teclado globales
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!currentUser) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key === 'b') {
        e.preventDefault();
        setActiveTab('loans');
        setTimeout(() => window.dispatchEvent(new Event('focusLoanScanner')), 100);
      }
      if (ctrl && e.key === 'p') {
        e.preventDefault();
        setActiveTab('loans');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentUser]);

  if (!firebaseReady) {
    return <div className="dashboard-loading">Inicializando Firebase...</div>;
  }

  const handleLogin = (user) => {
    setCurrentUser(user);
    localStorage.setItem('currentUser', JSON.stringify(user));
    console.log('Usuario autenticado:', user.name, `(${user.role})`);
  };

  const handleLogout = () => {
    setCurrentUser(null);
    localStorage.removeItem('currentUser');
    setActiveTab('dashboard');
    console.log('Sesión cerrada');
  };

  // Si no hay usuario, mostrar login
  if (!currentUser) {
    return <Login onLogin={handleLogin} />;
  }

  const renderTab = () => {
    const tabs = {
      dashboard: <Dashboard syncStatus={syncStatus} />,
      notifications: <NotificationsCenter />,
      loans: <LoansManagement />, 
      inventory: <Inventory />, 
      personnel: <Personnel currentUser={currentUser} />, 
      pendientes: React.createElement(require('../components/Personnel/PendingToolsPanel').default),
    };

    // Solo mostrar AdminPanel si el usuario es administrador
    if (currentUser?.role === 'admin') {
      tabs.admin = <AdminPanel currentUser={currentUser} />;
    }

    return tabs[activeTab] || tabs.dashboard;
  };

  return (
    <AppContext.Provider value={{ currentUser, setCurrentUser, notifications, setNotifications, syncStatus }}>
      <div className="app-container">
        <Sidebar 
          activeTab={activeTab} 
          setActiveTab={setActiveTab}
          isOpen={sidebarOpen}
          toggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          currentUser={currentUser}
          onLogout={handleLogout}
        />
        <main className={`main-content ${sidebarOpen ? 'sidebar-open' : 'sidebar-closed'}`}>
          {renderTab()}
        </main>
      </div>
    </AppContext.Provider>
  );
}

export default App;
