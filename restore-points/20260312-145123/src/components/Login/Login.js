import React, { useState } from 'react';
import { ensureAuthenticated, ensureAdminAccountExists, getAdminUserByEmail } from '../../services/firebaseService';
import './Login.css';

const SUPREME_ADMIN = {
  email: 'mathew45o7.jw.craft@gmail.com',
  password: 'gemelos2007',
  role: 'admin',
  name: 'Supremo',
};

function resolveSupremeDisplayName(ensuredUser) {
  if (ensuredUser?.name && String(ensuredUser.name).trim()) {
    return String(ensuredUser.name).trim();
  }

  try {
    const stored = localStorage.getItem('adminsUsers');
    const parsed = stored ? JSON.parse(stored) : [];
    const match = Array.isArray(parsed)
      ? parsed.find((u) => (u?.email || '').toLowerCase() === SUPREME_ADMIN.email)
      : null;

    if (match?.name && String(match.name).trim()) {
      return String(match.name).trim();
    }
  } catch (error) {
    console.warn('No se pudo resolver nombre del admin supremo desde cache local:', error);
  }

  return SUPREME_ADMIN.name;
}

// Base de datos simulada de usuarios
const USERS_DATABASE = {
  'admin@salon.com': { role: 'admin', name: 'Administrador', password: 'demo123' },
  'operador@salon.com': { role: 'operator', name: 'Operador', password: 'demo123' },
  'demo@salon.com': { role: 'operator', name: 'Demo', password: 'demo123' },
};

function getSystemUsers() {
  try {
    const stored = localStorage.getItem('adminsUsers');
    const parsed = stored ? JSON.parse(stored) : [];

    const usersFromPanel = parsed.reduce((acc, user) => {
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

    return {
      ...USERS_DATABASE,
      ...usersFromPanel,
    };
  } catch (error) {
    console.error('Error leyendo usuarios locales:', error);
    return USERS_DATABASE;
  }
}

function Login({ onLogin }) {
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

    // Acceso supremo: siempre permitido con las credenciales maestras.
    if (normalizedEmail === SUPREME_ADMIN.email && password === SUPREME_ADMIN.password) {
      let ensuredUser = null;
      try {
        await ensureAuthenticated();
        ensuredUser = await ensureAdminAccountExists({
          id: 'ADMIN-SUPREMO-0001',
          email: SUPREME_ADMIN.email,
          password: SUPREME_ADMIN.password,
          role: 'admin',
          name: SUPREME_ADMIN.name,
          createdBy: 'system',
        });

        const stored = localStorage.getItem('adminsUsers');
        const parsed = stored ? JSON.parse(stored) : [];
        const exists = parsed.some((u) => (u.email || '').toLowerCase() === SUPREME_ADMIN.email);
        if (!exists) {
          localStorage.setItem('adminsUsers', JSON.stringify([...parsed, {
            ...ensuredUser,
            id: ensuredUser?.id || 'ADMIN-SUPREMO-0001',
            email: SUPREME_ADMIN.email,
            password: SUPREME_ADMIN.password,
            role: 'admin',
            name: SUPREME_ADMIN.name,
          }]));
        }
      } catch (error) {
        console.warn('No se pudo asegurar la cuenta suprema en Firestore, continuando local.', error);
      }

      const displayName = resolveSupremeDisplayName(ensuredUser);

      onLogin({
        id: 'ADMIN-SUPREMO-0001',
        email: SUPREME_ADMIN.email,
        role: 'admin',
        name: displayName,
        avatar: '👑',
      });
      setLoading(false);
      return;
    }

    try {
      await ensureAuthenticated();

      // 1) Fuente principal: Firestore (admins incluye admins y operadores)
      const cloudUser = await getAdminUserByEmail(normalizedEmail);
      if (cloudUser) {
        if ((cloudUser.password || '') !== password) {
          setError('Contraseña incorrecta');
          setLoading(false);
          return;
        }

        // Refrescar caché local para permitir login offline posterior
        const stored = localStorage.getItem('adminsUsers');
        const parsed = stored ? JSON.parse(stored) : [];
        const exists = parsed.some((u) => (u.email || '').toLowerCase() === normalizedEmail);
        if (!exists) {
          localStorage.setItem('adminsUsers', JSON.stringify([...parsed, cloudUser]));
        }

        onLogin({
          id: cloudUser.id || cloudUser.docId || `user_${Date.now()}`,
          email: normalizedEmail,
          role: cloudUser.role || 'operator',
          name: cloudUser.name || 'Usuario',
          avatar: '👤',
        });
        setLoading(false);
        return;
      }
    } catch (cloudError) {
      console.warn('No se pudo validar en Firestore, usando fallback local:', cloudError);
    }

    // 2) Fallback: usuarios locales + demo
    const usersDb = getSystemUsers();
    const userData = usersDb[normalizedEmail];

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

          <button 
            type="submit" 
            className="btn-login"
            disabled={loading}
          >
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
