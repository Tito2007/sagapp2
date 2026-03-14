# SIGE - Sistema Integral de Gestión de Equipos

[![Electron](https://img.shields.io/badge/Electron-27.0-blue)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-18.2-61dafb)](https://react.dev/)
[![Firebase](https://img.shields.io/badge/Firebase-Firestore-orange)](https://firebase.google.com/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-3.3-38b2ac)](https://tailwindcss.com/)

Plataforma de escritorio profesional para la gestión integral de equipos y herramientas mediante códigos QR. **Diseño minimalista, seguro y automatizado.**

## 🎯 Características Principales

### 🔐 Sistema de Identidad basado en QR
- **QR de Usuario (Carnet)**: Define permisos (Operador/Admin)
- **QR de Herramienta**: ID único y permanente
- **QR de Autorización**: Firma digital de acciones críticas

### 📊 Panel de Control
- Indicadores en tiempo real (Herramientas, Préstamos, Atrasadas)
- Monitor de alertas y actividad reciente
- Estadísticas de uso y cumplimiento

### 📦 Préstamos y Devoluciones (Motor Principal)
- **Modo Salida**: Escaneo carnet + herramienta + validación
- **Modo Devolución**: Auditoría de custodia con trazabilidad completa
- **Pop-up Obligatorio**: Estado de limpieza y registro de daños
- **Bloqueo Automático**: Equipos dañados se marcan automáticamente

### 🏗️ Inventario y Gestión
- Catálogo con filtros por estado (Disponible, En Uso, Dañada)
- Módulo de alta con generación automática de QR
- Impresión térmica directa
- Registro de reparaciones

### 👥 Personal y Roles
- Directorio con historial de "Buen Usuario"
- Gestión de permisos administrativos
- Control de acceso por carnet

### 🤖 Automatización (Cloud Functions)
- Notificación de 24h para préstamos vencidos
- Bloqueo automático por mora (>48h)
- Registros de auditoría completos
- Sincronización en tiempo real

## 🚀 Requisitos Técnicos

### Software
- **Node.js**: v16 o superior
- **npm**: v7 o superior
- **Git**: optimo

### Hardware (para el salon)
- **PC de escritorio**: Windows/Mac/Linux
- **Lector QR USB**: Tipo "Plug & Play" (lee como entrada de teclado)
- **Impresora térmica**: USB o red (opcional para generador automático)

## 📋 Instalación

### 1. Clonar el repositorio
```bash
git clone <repository-url>
cd sige-sistema-gestion-equipos
```

### 2. Instalar dependencias
```bash
npm install
```

### 3. Configurar variables de entorno
Copia `.env.example` a `.env.local` y completa con tus credenciales de Firebase:

```bash
cp .env.example .env.local
```

Edita `.env.local`:
```env
REACT_APP_FIREBASE_API_KEY=tu_api_key
REACT_APP_FIREBASE_PROJECT_ID=tu_project_id
# ... resto de credenciales
```

### 4. Obtener credenciales de Firebase
1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/)
2. Configura Firestore como tu base de datos
3. Copia las credenciales de configuración web

### 5. Habilitar métodos de autenticación (evita error 400)
En [Firebase Console](https://console.firebase.google.com/) → tu proyecto → **Authentication** → **Sign-in method**:

1. **Anónimo**: Actívalo. La app lo usa para acceso básico a Firestore.
2. **Correo electrónico/contraseña**: Actívalo. Necesario para crear usuarios desde el Panel de Administración.

Si no los activas, verás `400 (Bad Request)` en la consola. La app seguirá funcionando, pero sin sesión de Firebase Auth.

## 🎮 Desarrollo

### Iniciar en modo desarrollo
```bash
npm run dev
```

Esto abre 2 procesos:
- **Webhook de Mensajería**: http://localhost:8787
- **React Dev Server**: http://localhost:3000
- **Electron App**: Ventana de escritorio

### Construir la aplicación
```bash
npm run build
```

Genera archivos optimizados en `build/`

### Crear instalador (Windows)
```bash
npm run build-win
```

### Crear instalador (Mac)
```bash
npm run build-mac
```

## 📁 Estructura del Proyecto

```
sige/
├── public/                    # Archivos estáticos
│   └── index.html            # HTML principal
├── src/
│   ├── main/                 # Proceso principal de Electron
│   │   ├── main.js           # Punto de entrada
│   │   └── preload.js        # API de seguridad
│   ├── renderer/             # Aplicación React
│   │   ├── App.js            # Componente raíz
│   │   ├── index.js          # Bootstrap
│   │   └── styles.css        # Estilos globales
│   ├── components/           # Componentes React
│   │   ├── Sidebar.js        # Navegación
│   │   ├── Dashboard/        # Panel de control
│   │   ├── LoansManagement/  # Préstamos/Devoluciones
│   │   ├── Inventory/        # Gestión de equipos
│   │   └── Personnel/        # Directorio
│   ├── services/             # Servicios (Firebase, API)
│   │   └── firebaseService.js
│   └── utils/                # Utilidades
│       ├── qrGenerator.js    # Generador de QR
│       ├── qrScanner.js      # Lector de QR
│       └── validators.js     # Validadores
├── .github/
│   └── copilot-instructions.md
├── package.json              # Dependencias y scripts
├── tailwind.config.js        # Configuración Tailwind
├── postcss.config.js         # Configuración PostCSS
└── .env.example              # Variables de entorno
```

## 📊 Flujo de Usuario

### 👤 Préstamo (Operador)
```
1. Escanea tu carnet → Sistema valida permisos
2. Escanea herramienta → Sistema valida disponibilidad
3. ✅ Herramienta registrada como "En Uso"
4. Notificación: Herramienta [X] salió a las [HH:MM]
```

### 📥 Devolución (Auditoría)
```
1. Escanea herramienta → Sistema muestra quién la tenía
2. Si es diferente: "¿Custodia compartida?" → Escanea quién devuelve
3. Pop-up: ¿Está limpia? → Sí/No
4. Si NO: Campo de descripción del daño
5. ✅ Herramienta devuelta (o marcada como dañada)
```

### ⚙️ Alta de Herramienta (Admin)
```
1. Clic en "Nueva Herramienta"
2. Completa: Nombre, Serie, Categoría, Descripción
3. Sistema genera QR automático
4. Imprime etiqueta en impresora térmica
5. ✅ Herramienta lista para usar
```

## 🔐 Seguridad

- ✅ Validación de QR en cliente Y servidor
- ✅ Acciones críticas requieren autorización de Admin
- ✅ Registro de auditoría para cada acción
- ✅ Sin almacenamiento de datos sensibles en localStorage
- ✅ Contexto aislado de Electron (preload.js)

## 🛠️ Tecnologías

| Capa | Tecnología | Versión |
|------|-----------|---------|
| UI | React | 18.2 |
| Estilos | Tailwind CSS | 3.3 |
| Desktop | Electron | 27.0 |
| Base de datos | Firebase Firestore | 10.7 |
| QR | qrcode.js | 1.5 |
| Servidor | Node.js | 16+ |

## 📝 Variables de Entorno

```env
# Firebase
REACT_APP_FIREBASE_API_KEY=...
REACT_APP_FIREBASE_AUTH_DOMAIN=...
REACT_APP_FIREBASE_PROJECT_ID=...
REACT_APP_FIREBASE_STORAGE_BUCKET=...
REACT_APP_FIREBASE_MESSAGING_SENDER_ID=...
REACT_APP_FIREBASE_APP_ID=...

# Aplicación
REACT_APP_ENV=development
REACT_APP_API_URL=http://localhost:3000

# Mensajería (Frontend -> Webhook)
REACT_APP_MESSAGING_WEBHOOK_URL=http://localhost:8787/api/messages/send

# Webhook local
MESSAGING_WEBHOOK_PORT=8787

# Twilio (solo servidor local de mensajería)
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=tu_auth_token
TWILIO_FROM_NUMBER=+1xxxxxxxxxx
```

## 📲 Mensajería Automática (Bienvenida y Recordatorios)

- Al registrar un **empleado**, **operador** o **admin**, se envía mensaje de bienvenida al celular.
- Solo los **empleados** reciben recordatorio automático si tienen una herramienta activa por más de **8 horas**.
- El recordatorio se ejecuta cada 5 minutos mientras hay sesión iniciada.
- Para evitar duplicados, cada préstamo guarda `reminder8hSentAt` después del primer envío.
- **Plantilla recordatorio_sag** (`TWILIO_WHATSAPP_REMINDER_CONTENT_SID`): se usa para recordatorios automáticos (>8h) y para el botón "Notificar" en herramientas atrasadas. Variables: `{{1}}` nombre empleado, `{{2}}` herramienta, `{{3}}` horas en uso.
- **Plantilla aprobacion_admin_sag** (`TWILIO_WHATSAPP_APPROVAL_CONTENT_SID`): quick reply con botones "Si" y "No". Se envía a admins cuando un operador solicita permiso (ej. eliminar herramienta). Variables: `{{1}}` acción, `{{2}}` quien solicita. El admin responde con el botón y la acción se ejecuta o no.

### Webhook entrante de WhatsApp (crítico para aprobaciones)

Para que el clic en "Sí"/"No" del admin funcione, Twilio debe enviar la respuesta a tu servidor:

1. En **Twilio Console** → **Messaging** → **Try it out** → **Send a WhatsApp message** (o la configuración de tu número WhatsApp)
2. Configura **"When a message comes in"** = `https://webhook.sag.quest/webhooks/twilio/whatsapp-inbound`
3. Método: **POST**
4. Guarda los cambios

Si usas túnel cloudflared, asegúrate de que el servidor local (`npm run messaging-webhook`) esté corriendo en el puerto que el túnel reenvía (ej. 8787).

**Resolución de problemas – "Le doy click a Sí y no pasa nada":**

1. **Conectividad:** Abre `https://webhook.sag.quest/webhooks/twilio/whatsapp-inbound` en el navegador. Debe mostrar "WhatsApp webhook OK". Si no, el tunnel o el servidor no están bien configurados.
2. **Logs del servidor:** Al hacer clic en Sí, en la terminal del servidor deberían aparecer líneas `[whatsapp-inbound] From=... Body=...`. Si no aparecen, Twilio no está enviando al webhook (revisa la URL en Twilio).
3. **Coincidencia de teléfono:** Si ves "No se encontro solicitud pendiente", el teléfono del admin en Firebase puede no coincidir con el que usa WhatsApp. Revisa que el admin tenga el número en formato internacional (ej. +593991234567) en la colección `admins`.
4. **Puerto ocupado:** Si `npm run dev` falla con EADDRINUSE, ejecuta `npm run free-port` y luego `npm run dev` de nuevo.

### Probar webhook local

```bash
npm run messaging-webhook
```

**Si el puerto 8787 está ocupado** (Error: EADDRINUSE), libera el puerto y reinicia:
```bash
npm run free-port
npm run dev
```

**Probar que el webhook es accesible desde internet** (con tunnel y servidor corriendo):
- Abre en el navegador: `https://webhook.sag.quest/webhooks/twilio/whatsapp-inbound`
- Debe mostrar: "WhatsApp webhook OK - El tunnel y el servidor funcionan."
- Si no carga: verifica que `cloudflared tunnel run sige-webhook` y `npm run dev` estén activos.

Health check:

```bash
curl http://localhost:8787/health
```

## 🎨 Diseño

- **Minimalista y Profesional**: Interfaz limpia enfocada en la usabilidad
- **Responsivo**: Adaptable a distintos tamaños de pantalla
- **Accesible**: Contraste adecuado, fuentes claras, navegación intuitiva
- **Tema Oscuro Compatible**: Paleta de colores primario/secundario/acento

### Colores
- **Primario**: #0f172a (Dark Slate)
- **Secundario**: #1e293b (Slate)
- **Acento**: #3b82f6 (Blue)
- **Éxito**: #10b981 (Green)
- **Alerta**: #f59e0b (Amber)
- **Peligro**: #ef4444 (Red)

## 📱 Resolución Recomendada

- **Mínimo**: 1024x600
- **Óptimo**: 1400x900
- **Máximo**: Responsive a cualquier tamaño

## 🤝 Contribución

Las contribuciones son bienvenidas. Para cambios importantes:

1. Fork el repositorio
2. Crea una rama para tu feature (`git checkout -b feature/AmazingFeature`)
3. Commit tus cambios (`git commit -m 'Add AmazingFeature'`)
4. Push a la rama (`git push origin feature/AmazingFeature`)
5. Abre un Pull Request

## 📄 Licencia

Este proyecto está bajo la licencia MIT. Ver archivo `LICENSE` para más detalles.

## 👥 Autores

- **SIGE Development Team**

## 📞 Soporte

Para soporte, reporta issues en el repositorio o contacta al equipo de desarrollo.

---

**SIGE** - Sistema Integral de Gestión de Equipos `v1.0.0`
Manteniendo la custodia de herramientas de forma simple y segura. 🛡️
