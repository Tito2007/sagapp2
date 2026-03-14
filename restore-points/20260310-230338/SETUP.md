# Guía de Instalación y Configuración de SIGE

## 🚀 Instalación Rápida en Mac

### Paso 1: Clonar el proyecto
```bash
cd Desktop
git clone <respositorio-url> "Proyecto salon"
cd "Proyecto salon"
```

### Paso 2: Instalar dependencias
```bash
npm install
```

Esto instalará:
- **Electron** (versión 27) para la aplicación de escritorio
- **React** para la interfaz
- **Firebase** para la base de datos
- **Tailwind CSS** para los estilos
- **qrcode** para la generación de QR

### Paso 3: Configurar Firebase

1. **Crear proyecto en Firebase Console**
   - Ve a https://console.firebase.google.com/
   - Clic en "Crear proyecto"
   - Nombre: "SIGE" (o el que prefieras)
   - Acepta los términos

2. **Obtener credenciales**
   - En la consola, ve a: **Configuración del Proyecto** → **Cuentas de servicio**
   - Tab: **SDK de Admin**
   - Copia el JSON con las credenciales

3. **Crear archivo `.env.local`**
   ```bash
   cp .env.example .env.local
   ```

4. **Completar `.env.local`**
   ```env
   REACT_APP_FIREBASE_API_KEY=tu_api_key
   REACT_APP_FIREBASE_AUTH_DOMAIN=tu_auth_domain
   REACT_APP_FIREBASE_PROJECT_ID=tu_project_id
   REACT_APP_FIREBASE_STORAGE_BUCKET=tu_storage_bucket
   REACT_APP_FIREBASE_MESSAGING_SENDER_ID=tu_sender_id
   REACT_APP_FIREBASE_APP_ID=tu_app_id
   ```

### Paso 4: Crear colecciones en Firestore

Ve a **Firebase Console** → **Firestore Database** y crea estas colecciones:

#### 1. Colección: `usuarios`
```json
{
  "id": "doc-id",
  "qrCode": "CARNET-001",
  "name": "Juan Pérez",
  "nomina": "EMP-001",
  "email": "juan@empresa.com",
  "phone": "+573001234567",
  "role": "operator",
  "isActive": true,
  "goodUser": true,
  "blockedUntil": null,
  "createdAt": "2024-01-15T10:00:00Z"
}
```

#### 2. Colección: `herramientas`
```json
{
  "id": "doc-id",
  "qrCode": "HERR-2024-001",
  "name": "Taladro Inalámbrico",
  "serialNumber": "SN-12345",
  "category": "power-tools",
  "description": "Taladro DeWalt 20V",
  "status": "available",
  "currentUser": null,
  "lastUser": null,
  "createdAt": "2024-01-10T10:00:00Z"
}
```

#### 3. Colección: `prestamos`
```json
{
  "id": "doc-id",
  "userId": "CARNET-001",
  "userName": "Juan Pérez",
  "toolId": "HERR-2024-001",
  "toolName": "Taladro Inalámbrico",
  "status": "active",
  "isClean": null,
  "notes": "",
  "createdAt": "2024-01-20T14:30:00Z",
  "returnedAt": null,
  "returnedBy": null
}
```

#### 4. Colección: `logs`
```json
{
  "id": "doc-id",
  "action": "LOAN_CREATED",
  "details": {
    "user": "Juan Pérez",
    "tool": "Taladro",
    "loanId": "..."
  },
  "timestamp": "2024-01-20T14:30:00Z"
}
```

### Paso 5: Desployar Cloud Functions

1. **Instalar Firebase CLI**
   ```bash
   npm install -g firebase-tools
   ```

2. **Autenticarse con Firebase**
   ```bash
   firebase login
   ```

3. **Inicializar Functions en el proyecto**
   ```bash
   firebase init functions
   ```

4. **Copiar funciones del archivo CLOUD_FUNCTIONS.js**
   - Copia el contenido de `CLOUD_FUNCTIONS.js`
   - Pégalo en `functions/index.js`

5. **Desplegar**
   ```bash
   firebase deploy --only functions
   ```

## 💻 Desarrollo Local

### Iniciar en modo desarrollo
```bash
npm run dev
```

Esto abre:
- **React Dev Server**: http://localhost:3000
- **Electron App**: Ventana de escritorio

### Desarrollo solo React (sin Electron)
```bash
npm run react-start
```

## 🔨 Compilar para Producción

### Windows
```bash
npm run build-win
```
Genera: `dist/SIGE - Sistema de Gestión de Equipos Setup 1.0.0.exe`

### Mac
```bash
npm run build-mac
```
Genera: `dist/SIGE - Sistema de Gestión de Equipos-1.0.0.dmg`

### Linux
```bash
npm run build-linux
```

## ⚙️ Configuración de Hardware

### Lector QR USB

1. **Comprar**: Lector USB "Plug & Play" (marca recomendada: CyberPower, Datalogic)
2. **Conectar**: Enchufar en puerto USB de la PC
3. **Configurar**: El sistema detectará automáticamente
4. **Prueba**: Click en campo de entrada QR y escanea un código

**Nota**: El lector NO necesita drivers. Envía datos como si fuera un teclado.

### Impresora Térmica (Opcional)

Para impresión automática de etiquetas QR:

1. **Marcas recomendadas**: Zebra, Epson, Honeywell
2. **Conexión**: USB o red
3. **Drivers**: Descargar desde sitio del fabricante
4. **Configurar en Windows**: Configuración → Dispositivos → Impresoras
5. **Prueba**: Click en "🖨️ Imprimir QR" en Inventario

## 📱 Interfaz QR Scanner

El sistema está diseñado para funcionar con:

- **Lector USB plano** (para códigos de barras 1D)
- **Lector QR USB** (para códigos 2D)
- **Teclado manual** (escribir QR manualmente)

### Códigos QR Recomendados

| Tipo | Formato | Ejemplo |
|------|---------|---------|
| Usuario | Nómina | `EMP-00123` |
| Herramienta | Serial | `HERR-2024-001` |
| Acceso Admin | Carnet Admin | `ADMIN-0001` |

**Generador QR**: https://www.qr-code-generator.com/

## 🐛 Solucionar Problemas

### React Dev Server no abre
```bash
# Intenta en puerto diferente
PORT=3001 npm run react-start
```

### Electron no encuentra React
```bash
# Mata los procesos anteriores
killall node
npm run dev
```

### Firebase conecta pero no lee datos
```bash
# Verifica credenciales en .env.local
# Verifica que Firestore esté habilitado en Firebase Console
```

### Lector QR no funciona
```
1. Verifica que esté conectado: Configuración → Dispositivos → USB
2. Prueba manualmente escribiendo en campo QR: se acepta texto normal
3. Algunos lectores necesitan: pulsar botón en la app antes de escanear
```

## 📊 Estructura de Base de Datos Recomendada

### Índices Firestore (mejora rendimiento)

Ve a **Firestore Console** → **Índices Compuestos** y crea:

1. **prestamos**: `status` (Ascending) + `createdAt` (Descending)
2. **logs**: `timestamp` (Descending)
3. **herramientas**: `status` (Ascending)
4. **usuarios**: `role` (Ascending)

## 📞 Soporte

- **Documentación**: `README.md`
- **Código**: `/src/`
- **Testing**: Pruebas manuales recomendadas

¡Sistema listo para usar! 🛡️
