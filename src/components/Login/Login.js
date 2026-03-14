import React, { useState } from 'react';
import {
  ensureAuthenticated,
  ensureAdminAccountExists,
  getAdminUserByEmail,
  signInWithAuth,
  migrateUserToAuth,
} from '../../services/firebaseService';
import { useTheme } from '../../contexts/ThemeContext';
import './Login.css';

const SUPREME_EMAIL = (process.env.REACT_APP_SUPREME_ADMIN_EMAIL || '').trim().toLowerCase();

const DEMO_ACCOUNTS = {
  'admin@salon.com': { role: 'admin', name: 'Administrador', password: 'demo123' },
  'operador@salon.com': { role: 'operator', name: 'Operador', password: 'demo123' },
  'demo@salon.com': { role: 'operator', name: 'Demo', password: 'demo123' },
};

function getLocalUsers() {
  try {
    const stored = localStorage.getItem('adminsUsers');
    const parsed = stored ? JSON.parse(stored) : [];
    return parsed.reduce((acc, user) => {
      if (user?.email) {
        acc[user.email.toLowerCase()] = {
          id: user.id,
          role: user.role || 'operator',
          name: user.name || 'Usuario',
          password: user.password || '',
        };
      }
      return acc;
    }, {});
  } catch {
    return {};
  }
}

function resolveDisplayName(email, ensuredUser) {
  if (ensuredUser?.name && String(ensuredUser.name).trim()) {
    return String(ensuredUser.name).trim();
  }
  try {
    const stored = localStorage.getItem('adminsUsers');
    const parsed = stored ? JSON.parse(stored) : [];
    const match = parsed.find((u) => (u?.email || '').toLowerCase() === email);
    if (match?.name) return match.name;
  } catch {}
  return 'Administrador';
}

function Login({ onLogin }) {
  const { darkMode, toggleTheme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!email || !password) {
      setError('Por favor completa todos los campos');
      return;
    }

    setLoading(true);
    setError('');
    const normalizedEmail = email.trim().toLowerCase();

    // 1) Firebase Auth (método principal)
    const authResult = await signInWithAuth(normalizedEmail, password);

    if (authResult.user) {
      await ensureAuthenticated();
      const cloudUser = await getAdminUserByEmail(normalizedEmail);

      const isSupreme = SUPREME_EMAIL && normalizedEmail === SUPREME_EMAIL;
      if (isSupreme && !cloudUser) {
        const ensured = await ensureAdminAccountExists({
          id: 'ADMIN-SUPREMO-0001',
          email: normalizedEmail,
          role: 'admin',
          name: 'Supremo',
          createdBy: 'system',
        });
        onLogin({
          id: 'ADMIN-SUPREMO-0001',
          email: normalizedEmail,
          role: 'admin',
          name: resolveDisplayName(normalizedEmail, ensured),
          avatar: '👑',
        });
        setLoading(false);
        return;
      }

      onLogin({
        id: cloudUser?.id || cloudUser?.docId || `user_${Date.now()}`,
        email: normalizedEmail,
        role: cloudUser?.role || 'operator',
        name: cloudUser?.name || 'Usuario',
        avatar: isSupreme ? '👑' : '👤',
      });
      setLoading(false);
      return;
    }

    if (authResult.error === 'too-many-requests') {
      setError('Demasiados intentos. Espera unos minutos.');
      setLoading(false);
      return;
    }

    // 2) Fallback: Firestore (contraseña en documento)
    try {
      await ensureAuthenticated();
      const cloudUser = await getAdminUserByEmail(normalizedEmail);

      if (cloudUser) {
        if ((cloudUser.password || '') !== password) {
          setError('Contraseña incorrecta');
          setLoading(false);
          return;
        }

        migrateUserToAuth(normalizedEmail, password).catch(() => {});

        const stored = localStorage.getItem('adminsUsers');
        const parsed = stored ? JSON.parse(stored) : [];
        if (!parsed.some((u) => (u.email || '').toLowerCase() === normalizedEmail)) {
          localStorage.setItem('adminsUsers', JSON.stringify([...parsed, cloudUser]));
        }

        const isSupreme = SUPREME_EMAIL && normalizedEmail === SUPREME_EMAIL;
        onLogin({
          id: cloudUser.id || cloudUser.docId || `user_${Date.now()}`,
          email: normalizedEmail,
          role: cloudUser.role || 'operator',
          name: cloudUser.name || 'Usuario',
          avatar: isSupreme ? '👑' : '👤',
        });
        setLoading(false);
        return;
      }
    } catch (cloudError) {
      console.warn('Firestore no disponible, usando fallback local:', cloudError);
    }

    // 3) Fallback: cuentas locales + demo
    const allLocal = { ...DEMO_ACCOUNTS, ...getLocalUsers() };
    const userData = allLocal[normalizedEmail];

    if (!userData) {
      setError('Usuario no encontrado en el sistema');
      setLoading(false);
      return;
    }

    if ((userData.password || '') !== password) {
      setError('Contraseña incorrecta');
      setLoading(false);
      return;
    }

    onLogin({
      id: userData.id || `user_${Date.now()}`,
      email: normalizedEmail,
      role: userData.role,
      name: userData.name,
      avatar: '👤',
    });
    setLoading(false);
  };

  return (
    <div className="login-container">
      <button className="login-theme-toggle" onClick={toggleTheme} type="button">
        {darkMode ? '☀️ Claro' : '🌙 Oscuro'}
      </button>
      <div className="login-card">
        <div className="login-header">
          <div className="login-logo">🛡️</div>
          <h1>SIGE</h1>
          <p>Sistema Integral de Gestión de Equipos</p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group">
            <label htmlFor="email">Correo Electrónico</label>
            <input
              id="email"
              type="email"
              placeholder="usuario@salon.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Contraseña</label>
            <input
              id="password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
            />
          </div>

          {error && <div className="error-message">{error}</div>}

          <button type="submit" className="btn-login" disabled={loading}>
            {loading ? 'Iniciando sesión...' : 'Iniciar Sesión'}
          </button>
        </form>

        <div className="login-demo">
          <p className="demo-title">🧪 Cuentas de demostración disponibles:</p>
          <div className="demo-box">
            <p><strong>👤 Operador:</strong> operador@salon.com</p>
            <p><strong>🔐 Admin:</strong> admin@salon.com</p>
            <p><strong>📝 Demo:</strong> demo@salon.com</p>
            <p><small>Contraseña demo: demo123</small></p>
            <p><small>También puedes usar usuarios creados en Panel de Administración</small></p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Login;
