# Sistema de Autenticación con QR para Administradores

## Descripción General

Este sistema permite que los administradores se identifiquen mediante un código QR único y permanente. Este código es requerido para operaciones críticas que solo pueden realizar los administradores.

## Características

✅ **Creación de Usuarios**: Crear operadores o administradores  
✅ **QR Único por Admin**: Cada administrador recibe un QR permanente e irrepetible  
✅ **Autenticación por QR**: Verificación mediante escaneo de QR  
✅ **Registro de Acciones**: Log de todas las operaciones autorizadas  
✅ **Control de Acceso**: Solo admins pueden realizar ciertas acciones  

## Operaciones que Requieren Autenticación de Admin

- ❌ Eliminar herramientas del inventario
- ❌ Perdonar retrasos en devoluciones
- ❌ Editar historial de daños
- ❌ Dar de alta nuevos usuarios
- ❌ Eliminar registros críticos

## Cómo Usar el Sistema

### 1. Crear un Administrador

1. Ir a la pestaña **🔐 Administración** (solo visible para admins)
2. Click en **➕ Crear Usuario**
3. Llenar formulario con datos del nuevo usuario
4. Seleccionar rol como **Administrador**
5. Click en **✅ Crear Usuario**
6. Se generará automáticamente un QR único
7. Guardar las credenciales en un lugar seguro

### 2. Usar TablaQR en Componentes

Para implementar autenticación de admin en cualquier componente:

```javascript
import { useAdminAuth } from '../hooks/useAdminAuth';
import AdminAuthModal from '../components/AdminPanel/AdminAuthModal';

function MiComponente() {
  const { 
    showAuthModal, 
    requestAdminAuth, 
    verifyAdminQR, 
    closeAuthModal 
  } = useAdminAuth();

  // Cuando quieras una operación crítica:
  const handleDeleteItem = () => {
    requestAdminAuth(
      (adminData) => {
        // Este código se ejecuta si el QR es válido
        console.log('Admin autorizado:', adminData.adminName);
        // ... realizar la acción deletItem()
      },
      'Eliminar herramienta del inventario',
      'Nombre del Operador'
    );
  };

  return (
    <>
      <button onClick={handleDeleteItem}>Eliminar</button>
      
      <AdminAuthModal
        isOpen={showAuthModal}
        onClose={closeAuthModal}
        onSuccess={verifyAdminQR}
        actionDescription="Eliminar herramienta del inventario"
      />
    </>
  );
}
```

### 3. Validar QR Manualmente

```javascript
import { validateAdminQR } from '../utils/adminAuth';

const qrData = validateAdminQR(scannedQRContent);
if (qrData && qrData.verified) {
  console.log('Admin:', qrData.adminName);
  // Proceder con la acción
} else {
  console.log('QR inválido');
}
```

### 4. Obtener Logs de Acciones

```javascript
import { getAdminActionLogs } from '../utils/adminAuth';

const logs = getAdminActionLogs(50); // Últimos 50 registros
console.log(logs);
```

## Estructura de un QR de Admin

```json
{
  "id": "user_12345678",
  "name": "Juan Pérez",
  "email": "juan@salon.com",
  "role": "admin",
  "timestamp": "2026-03-09T10:30:00.000Z"
}
```

## Seguridad

⚠️ **Importante:**
- Los QR son únicos e irrepetibles
- Se guardan permanentemente en localStorage
- No se pueden regenerar (se debe crear un nuevo admin)
- Recomendado: Imprimir y guardar en lugar seguro
- Cambiar contraseña regularmente

## Flujo de Autenticación

```
┌─────────────────────────────────────────────────┐
│ 1. Operador solicita acción crítica              │
└────────────┬──────────────────────────────────────┘
             │
             ▼
┌─────────────────────────────────────────────────┐
│ 2. Sistema abre modal de autenticación           │
└────────────┬──────────────────────────────────────┘
             │
             ▼
┌─────────────────────────────────────────────────┐
│ 3. Admin escanea su QR con lector USB            │
└────────────┬──────────────────────────────────────┘
             │
             ▼
┌─────────────────────────────────────────────────┐
│ 4. Sistema valida el QR                         │
└────────────┬──────────────────────────────────────┘
             │
        ┌────┴────┐
        │          │
        ▼          ▼
    VÁLIDO    INVÁLIDO
        ▼          ▼
    ✅ OK    ❌ ERROR
```

## Localización de Datos

Todos los datos se almacenan en localStorage:

```javascript
localStorage.getItem('adminsUsers')        // Lista de admins
localStorage.getItem('adminActionLogs')    // Historial de acciones
```

## Template para Integración

Ver `AdminPanel.js` como referencia completa de implementación.

---

**Versión**: 1.0  
**Último actualizado**: Marzo 2026
