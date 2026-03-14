# 🔑 QR REGISTRY - El Corazón de SIGE

## Concepto Principal

**Cada QR tiene un ID único e irrepetible que se guarda en la nube como fuente de verdad.**

Todo en el sistema gira alrededor de estos QR codes:
- ✅ Empleados → QR Permanente
- ✅ Herramientas → QR Permanente  
- ✅ Admins → QR Permanente
- ✅ Cada escaneo se registra
- ✅ Cada acción se audita

---

## 1. Estructura del QR Code

Cada QR contiene:

```json
{
  "qrId": "QR-EMPLOYEE-1705779234-abc123def",  // ID ÚNICO E IRREPETIBLE
  "type": "employee",                          // employee | tool | admin
  "referenceId": "EMP-0001",                   // ID del objeto
  "createdAt": "2024-01-20T10:30:00.000Z",
  "nombre": "Juan García",
  "email": "juan@salon.com",
  "rol": "operator"
}
```

### 🔑 Lo Más Importante: `qrId`

```
QR-EMPLOYEE-1705779234-abc123def
│    │          │         │
│    │          │         └─ Random hash (único por segundo)
│    │          └──────────── Timestamp (momento de creación)
│    └──────────────────────── Tipo de QR
└────────────────────────────── Prefijo fijo
```

**Este ID es permanente, nunca cambia, nunca se repite.**

---

## 2. Firestore Collections

### 📦 `qrCodes` - El Registro Maestro

```
qrCodes/
├── DocumentID (auto)
│   ├── qrId: "QR-EMPLOYEE-..." (ÚNICO)
│   ├── type: "employee"
│   ├── referenceId: "EMP-0001"
│   ├── status: "active" | "inactive" | "revoked"
│   ├── scanCount: 5
│   ├── lastScannedAt: Timestamp
│   ├── lastScannedBy: "John Doe"
│   └── data: { ...QR datos codificados... }
```

**Tabla de verdad:** Todos los QR activos en el sistema

### 📝 `empleados`

```
empleados/
├── EMP-0001
│   ├── id: "EMP-0001"
│   ├── name: "Juan García"
│   ├── qrId: "QR-EMPLOYEE-1705779234-abc123def"  ← REFERENCIA AL QR
│   ├── department: "limpieza"
│   ├── reputation: 4.5
│   └── ...más campos...
```

### 🔧 `herramientas`

```
herramientas/
├── TOOL-0001
│   ├── id: "TOOL-0001"
│   ├── nombre: "Cortadora Industrial"
│   ├── qrId: "QR-TOOL-1705779345-xyz789"  ← REFERENCIA AL QR
│   ├── estado: "disponible"
│   └── ...más campos...
```

### 🔐 `admins`

```
admins/
├── ADMIN-0001
│   ├── id: "ADMIN-0001"
│   ├── name: "María Sánchez"
│   ├── qrId: "QR-ADMIN-1705779234-admin1"  ← REFERENCIA AL QR (PERMANENTE)
│   ├── role: "admin"
│   └── ...más campos...
```

### 🔍 `qrScanLogs` - Auditoría Completa

```
qrScanLogs/
├── Documento...
│   ├── qrId: "QR-EMPLOYEE-..."
│   ├── type: "employee"
│   ├── scannedBy: "John Doe"
│   ├── timestamp: Timestamp
│   └── razon: "loan" | "return" | "authentication"
```

**Requisito crítico:** TODA lectura de QR se registra aquí

### 📋 `actionLogs` - Acciones Autorizadas

```
actionLogs/
├── Documento...
│   ├── actionId: "ACTION-20240120-001"
│   ├── accion: "delete_tool"
│   ├── adminQRId: "QR-ADMIN-..."  ← QR PERMANENTE del admin
│   ├── adminNombre: "María Sánchez"
│   ├── resultado: "exitoso"
│   └── timestamp: Timestamp
```

---

## 3. Flujo de Uso

### Crear Empleado

```javascript
// 1. Usuario completa formulario
const newEmployee = {
  id: "EMP-0001",
  name: "Juan García",
  department: "limpieza"
};

// 2. Generar QR AUTOMÁTICO en Firestore
const qrResult = await generateAndRegisterQR('employee', 'EMP-0001', {
  nombre: "Juan García",
  email: "juan@salon.com"
});

// qrResult.qrId = "QR-EMPLOYEE-1705779234-abc123def" ← PERMANENTE

// 3. Guardar empleado con referencia al QR
await addDoc(collection(db, 'empleados'), {
  ...newEmployee,
  qrId: qrResult.qrId  // ← VINCULADO AL QR PERMANENTE
});
```

### Escanear QR

```javascript
// Usuario escanea un QR
const scannedData = "{...JSON del QR...}";

// Validar contra Firestore
const result = await validateAndLogQRScan(scannedData, 'operator');

// Resultado:
// ✅ QR encontrado, activo, registrado en qrScanLogs
// ❌ QR revocado, inexistente, etc.
```

### Autenticación de Admin

```javascript
// 1. Operador intenta acción peligrosa (ej: eliminar herramienta)
// 2. Se le pide que escanee QR de admin

// 3. Admin escanea su QR PERMANENTE
const adminQR = "QR-ADMIN-1705779234-admin1";

// 4. Validar QR contra Firestore
const adminData = await validateAdminQR(scannedData);

// 5. Si válido, ejecutar acción y registrar en actionLogs
if (adminData.verified) {
  await deleteTool(toolId);
  await logAdminAuthorizedAction(
    adminQR,
    'John Doe', 
    'delete_tool',
    { toolId: 'TOOL-0001' }
  );
}
```

---

## 4. Seguridad y Auditoría

### Trazabilidad Completa

```
ADMIN QR PERMANENTE
        ↓
   Escanea herramienta
        ↓
Se registra en qrScanLogs
        ↓
Ocurre acción (ej: eliminar)
        ↓
Se registra en actionLogs
        ↓
AUDITORÍA COMPLETA DEL ADMIN
```

**Nunca se pierde quién hizo qué.**

### Revocación de QR

Si un admin debe ser desactivado:

```javascript
await revokeQR('QR-ADMIN-1705779234-admin1', 'Fired');
// Status: "revoked"
// El QR ya NO puede usarse
// Todos los intentos de uso quedan registrados como rechazo
```

---

## 5. Funciones Disponibles

### `qrCodeService.js`

```javascript
// Generar nuevo QR (automático al crear anything)
generateAndRegisterQR(type, referenceId, data)

// Buscar QR por ID
findQRById(qrId)

// Validar escaneo (automático registría en qrScanLogs)
validateAndLogQRScan(scannedData, scannedBy)

// Encontrar todos los QR de un objeto
findQRsByReference(referenceId, type)

// Revocar QR (desactivación permanente)
revokeQR(qrId, reason)

// Obtener estadísticas (cuántas veces se escaneó, cuándo, quién)
getQRStatistics(qrId)

// Admin: Ver todos los QR codes
getAllQRCodes(type)
```

### `adminAuth.js`

```javascript
// Validar si QR es de admin válido
validateAdminQR(scannedData)  // Async

// Obtener lista de admins
getRegisteredAdmins()  // Async

// Registrar acciónatendida por admin
logAdminAuthorizedAction(adminQRId, operatorName, action, details)  // Async

// Ver historial de acciones de un admin
getAdminActionHistory(adminQRId, limit)  // Async
```

---

## 6. Checklist de Configuración

### 1️⃣ Firestore Collections

Crear en Firebase Console:
- [ ] `qrCodes` - Índice: `status` + `type`
- [ ] `empleados` - Índice: `department`
- [ ] `herramientas` - Índice: `estado`
- [ ] `admins`
- [ ] `prestamos` - Índice: `estado` + `empleadoId`
- [ ] `qrScanLogs` - Índice: `qrId` + `timestamp`
- [ ] `actionLogs` - Índice: `adminQRId` + `timestamp`

### 2️⃣ Security Rules

```
match /qrCodes/{document=**} {
  allow read: if request.auth != null;
  allow create: if request.auth != null;
  allow update: if request.auth != null;
  allow delete: if request.auth != null && request.auth.token.role == 'admin';
}

match /actionLogs/{document=**} {
  allow read: if request.auth != null && 
             (request.auth.token.role == 'admin' || 
              request.auth.uid == request.resource.data.performedBy);
  allow create: if request.auth != null;
}
```

### 3️⃣ .env Credentials

```
REACT_APP_FIREBASE_API_KEY=...
REACT_APP_FIREBASE_PROJECT_ID=...
REACT_APP_FIREBASE_STORAGE_BUCKET=...
```

---

## 7. Ventajas del QR Registry

✅ **Único y permanente** - Cada QR es irrepetible  
✅ **Auditable** - Todo queda registrado en Firestore  
✅ **Revocable** - Puedes desactivar sin perder historial  
✅ **Escalable** - Puede manejar millones de escaneos  
✅ **Seguro** - Basado en timestamps + hashes aleatorios  
✅ **Centralizado** - Una única fuente de verdad  
✅ **Rastreable** - Saber quién, cuándo, dónde escaneó  

---

## 8. Ejemplos de Auditoría

### "¿Quién eliminó la herramienta X?"

```javascript
// Buscar en actionLogs
const deleteLogs = await getDocs(query(
  collection(db, 'actionLogs'),
  where('accion', '==', 'delete_tool'),
  where('detalles.toolId', '==', 'TOOL-0001')
));

// Resultado: María Sánchez (ADMIN-0001) la eliminó el 20/01/2024
```

### "¿Cuáles son todos los escaneos del admin X?"

```javascript
// Buscar en qrScanLogs
const scanLogs = await getDocs(query(
  collection(db, 'qrScanLogs'),
  where('qrId', '==', 'QR-ADMIN-1705779234-admin1')
));

// Resultado: 47 escaneos, última vez el 20/01/2024 a las 15:30
```

### "¿Qué acciones autorizó el admin X?"

```javascript
// Usar función helper
const actions = await getAdminActionHistory('QR-ADMIN-...');

// Resultado: 12 acciones autorizadas (3 eliminaciones, 9 altas)
```

---

**El QR es el corazón. Todo fluye desde ahí.** 💚

