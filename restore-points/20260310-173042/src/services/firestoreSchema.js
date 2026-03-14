/**
 * ESTRUCTURA DE FIRESTORE - EL CORAZÓN DEL SISTEMA
 * 
 * Todas las operaciones giran alrededor de los QR codes
 * Cada QR tiene un ID único e irrepetible que vincula TODO en el sistema
 */

// ═══════════════════════════════════════════════════════════════
// 1. COLECCIÓN: qrCodes (EL REGISTRO MAESTRO)
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo de un QR de Empleado:
 * 
 * {
 *   qrId: "QR-EMPLOYEE-1705779234-abc123def",  // ID único e irrepetible
 *   type: "employee",                           // employee | tool | admin
 *   referenceId: "EMP-0001",                    // ID del objeto
 *   status: "active",                           // active | inactive | revoked
 *   createdAt: Timestamp(2024-01-20),           // Cuándo se creó
 *   expiresAt: null,                            // Expiración opcional
 *   scanCount: 5,                               // Cuántas veces se escaneó
 *   lastScannedAt: Timestamp(2024-01-20),       // Último escaneo
 *   lastScannedBy: "John Doe",                  // Quién lo escaneó
 *   revokedAt: null,                            // Cuándo se revocó (si aplica)
 *   revokeReason: null,                         // Razón de revocación
 *   data: {                                     // Los datos codificados en el QR
 *     qrId: "QR-EMPLOYEE-1705779234-abc123def",
 *     type: "employee",
 *     referenceId: "EMP-0001",
 *     createdAt: "2024-01-20T10:30:00.000Z",
 *     nombre: "Juan García",
 *     nombreDepartamento: "Limpieza",
 *     email: "juan@salon.com",
 *     role: "operator"
 *   }
 * }
 */

// ═══════════════════════════════════════════════════════════════
// 2. COLECCIÓN: empleados
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo:
 * 
 * {
 *   id: "EMP-0001",
 *   nombre: "Juan García",
 *   email: "juan@salon.com",
 *   telefono: "+34 612 34 56 78",
 *   departamento: "LIM",           // Abreviatura
 *   nombreDepartamento: "Limpieza",
 *   rol: "operator",
 *   activo: true,
 *   fechaIngreso: Timestamp(2024-01-01),
 *   duracionContrato: 12,           // meses
 *   fotoPerfil: "https://storage.firebase.com/...",
 *   reputacion: 4.5,               // 1-5 estrellas
 *   ultimaActividad: Timestamp(2024-01-20),
 *   qrId: "QR-EMPLOYEE-1705779234-abc123def",  // ⭐️ REFERENCIA AL QR MAESTRO
 *   createdAt: Timestamp(2024-01-01),
 *   updatedAt: Timestamp(2024-01-20)
 * }
 */

// ═══════════════════════════════════════════════════════════════
// 3. COLECCIÓN: herramientas
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo:
 * 
 * {
 *   id: "TOOL-0001",
 *   nombre: "Cortadora Industrial",
 *   categoria: "Maquinaria",
 *   numeroSerie: "SN-2024-001",
 *   estado: "disponible",           // disponible | prestado | mantenimiento | dañada
 *   descripcion: "Cortadora profesional para telas",
 *   fotografia: "https://storage.firebase.com/...",
 *   qrId: "QR-TOOL-1705779234-xyz789",     // ⭐️ REFERENCIA AL QR MAESTRO
 *   ultimoMantenimiento: Timestamp(2024-01-20),
 *   createdAt: Timestamp(2024-01-01),
 *   updatedAt: Timestamp(2024-01-20)
 * }
 */

// ═══════════════════════════════════════════════════════════════
// 4. COLECCIÓN: admins
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo:
 * 
 * {
 *   id: "ADMIN-0001",
 *   nombre: "María Sánchez",
 *   email: "maria@salon.com",
 *   rol: "admin",                   // admin | super_admin
 *   activo: true,
 *   qrId: "QR-ADMIN-1705779234-admin1",    // ⭐️ REFERENCIA AL QR MAESTRO
 *   permisos: [
 *     "delete_tools",
 *     "manage_users",
 *     "view_analytics",
 *     "manage_admins"
 *   ],
 *   createdAt: Timestamp(2024-01-01),
 *   ultimoAcceso: Timestamp(2024-01-20)
 * }
 */

// ═══════════════════════════════════════════════════════════════
// 5. COLECCIÓN: prestamos
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo:
 * 
 * {
 *   id: "LOAN-20240120-001",
 *   herramientaId: "TOOL-0001",
 *   herramientaNombre: "Cortadora Industrial",
 *   empleadoId: "EMP-0001",
 *   empleadoNombre: "Juan García",
 *   estado: "activo",               // activo | completado | cancelado
 *   fechaInicio: Timestamp(2024-01-20),
 *   fechaExpectedDevolucion: Timestamp(2024-01-25),
 *   fechaDevolucion: null,
 *   notasEntrega: "En perfecto estado",
 *   notasDevolucion: null,
 *   estadoDevolucion: null,         // perfecto | pequeño-daño | gran-daño
 *   qrAdminAutorizador: "QR-ADMIN-...",  // QR del admin que autorizó
 *   createdAt: Timestamp(2024-01-20),
 *   updatedAt: Timestamp(2024-01-20)
 * }
 */

// ═══════════════════════════════════════════════════════════════
// 6. COLECCIÓN: qrScanLogs (AUDITORÍA)
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo:
 * 
 * {
 *   qrId: "QR-EMPLOYEE-1705779234-abc123def",
 *   type: "employee",
 *   referenceId: "EMP-0001",
 *   scannedBy: "John Doe",
 *   timestamp: Timestamp(2024-01-20),
 *   razon: "Escaneo en empresa",      // loan | return | authentication | inventory
 *   ipAddress: "192.168.1.100"
 * }
 * 
 * NOTA: Con esta colección puedes ver TODA la auditoría de dónde, cuándo y quién
 *       escaneó cada QR. Esto es crítico para la trazabilidad.
 */

// ═══════════════════════════════════════════════════════════════
// 7. COLECCIÓN: actionLogs (REGISTRO DE ACCIONES AUTORIZADAS)
// ═══════════════════════════════════════════════════════════════

/**
 * Documento ejemplo:
 * 
 * {
 *   actionId: "ACTION-20240120-001",
 *   accion: "delete_tool",          // delete_tool | create_admin | revoke_qr
 *   detalles: {
 *     herramientaId: "TOOL-0001",
 *     herramientaNombre: "Cortadora Industrial"
 *   },
 *   adminQRId: "QR-ADMIN-1705779234-admin1",  // QR que autorizó
 *   adminNombre: "María Sánchez",
 *   resultado: "exitoso",           // exitoso | fallido
 *   timestamp: Timestamp(2024-01-20)
 * }
 */

// ═══════════════════════════════════════════════════════════════
// DEFINICIÓN DE ÍNDICES Y SEGURIDAD
// ═══════════════════════════════════════════════════════════════

/**
 * ÍNDICES COMPOSITE A CREAR EN FIREBASE CONSOLE:
 * 
 * 1. qrCodes: status + createdAt (para obtener QR activos recientes)
 * 2. qrCodes: type + status (para filtrar por tipo)
 * 3. empleados: departamento + activo
 * 4. empleados: createdAt DESC (para ordenar nuevos empleados)
 * 5. herramientas: estado (para buscar disponibles)
 * 6. prestamos: estado + empleadoId
 * 7. qrScanLogs: qrId + timestamp DESC (auditoría)
 */

/**
 * REGLAS DE SEGURIDAD FIREBASE:
 * 
 * match /qrCodes/{document=**} {
 *   allow read: if request.auth != null;
 *   allow create: if request.auth != null;
 *   allow update: if request.auth != null && request.auth.token.role == 'admin';
 *   allow delete: if request.auth != null && request.auth.token.role == 'admin';
 * }
 * 
 * match /empleados/{document=**} {
 *   allow read: if request.auth != null;
 *   allow create: if request.auth != null && request.auth.token.role == 'admin';
 *   allow update: if request.auth != null && request.auth.token.role == 'admin';
 *   allow delete: if request.auth != null && request.auth.token.role == 'admin';
 * }
 * 
 * match /herramientas/{document=**} {
 *   allow read: if request.auth != null;
 *   allow create: if request.auth != null && request.auth.token.role == 'admin';
 *   allow update: if request.auth != null;
 *   allow delete: if request.auth != null && request.auth.token.role == 'admin';
 * }
 */

export const FIRESTORE_SCHEMA = {
  collections: [
    'qrCodes',      // EL REGISTRO MAESTRO - TODO QR
    'empleados',    // Personal
    'herramientas', // Inventario
    'admins',       // Administradores
    'prestamos',    // Tracking de prestamos
    'qrScanLogs',   // Auditoría de escaneos
    'actionLogs'    // Log de acciones críticas
  ],
  
  // QR Types
  QR_TYPES: {
    EMPLOYEE: 'employee',
    TOOL: 'tool',
    ADMIN: 'admin'
  },

  // QR Status
  QR_STATUS: {
    ACTIVE: 'active',
    INACTIVE: 'inactive',
    REVOKED: 'revoked'
  },

  // Tool Status
  TOOL_STATUS: {
    AVAILABLE: 'disponible',
    BORROWED: 'prestado',
    MAINTENANCE: 'mantenimiento',
    DAMAGED: 'dañada',
    RETIRED: 'retirada'
  },

  // Loan Status
  LOAN_STATUS: {
    ACTIVE: 'activo',
    COMPLETED: 'completado',
    CANCELLED: 'cancelado',
    OVERDUE: 'atrasado'
  },

  // Return Condition
  RETURN_CONDITION: {
    PERFECT: 'perfecto',
    MINOR_DAMAGE: 'pequeño-daño',
    MAJOR_DAMAGE: 'gran-daño'
  }
};

export default FIRESTORE_SCHEMA;
