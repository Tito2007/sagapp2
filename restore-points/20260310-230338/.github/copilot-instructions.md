# SIGE - Sistema Integral de Gestión de Equipos

## Instrucciones Personalizadas

### Arquitectura del Proyecto

- **Framework**: Electron.js + React
- **Base de datos**: Firebase Firestore
- **Diseño**: Tailwind CSS (minimalista y profesional)
- **QR Scanner**: USB Plug & Play (lectura como teclado)
- **Generación QR**: Librería `qrcode` de NPM

### Estructura del Código

```
src/
├── main/                     # Proceso principal de Electron
│   ├── main.js              # Punto de entrada del app
│   └── preload.js           # API de seguridad IPC
├── renderer/                # Componentes React
│   ├── App.js               # Componente raíz
│   └── index.js             # Bootstrap React
├── components/              # Componentes reutilizables
│   ├── Dashboard/
│   ├── LoansManagement/
│   ├── Inventory/
│   ├── Personnel/
│   └── Shared/
├── services/                # Servicios (Firebase, API)
│   └── firebaseService.js
├── utils/                   # Utilidades
│   ├── qrGenerator.js
│   ├── qrScanner.js
│   └── validators.js
└── styles/                  # CSS global
    └── tailwind.css
```

### Guías de Desarrollo

1. **Componentes**: Usar React funcionales con hooks
2. **Estado**: Context API para estado global (usuario actual, herramientas, etc.)
3. **QR Scanner**: Integrar lector USB como entrada de teclado
4. **Seguridad**: Las acciones críticas requieren QR de Admin
5. **Responsive**: Diseño para escritorio (1400x900 mínimo)

### Flujos Principales

- **Préstamo**: Carnet → Herramienta → Validación → Registro
- **Devolución**: Herramienta → Usuario (validación) → Pop-up de estado → Registro
- **Alta de Herramienta**: Formulario → Generar QR → Imprimir
- **Acciones Admin**: Requieren segundo escaneo (QR Admin)

### Reglas de Código

- Mantener componentes pequeños y enfocados
- Usar constantes para códigos de estado de herramientas
- Registrar todas las acciones en Firebase Logs
- Validar datos en cliente Y servidor (Firestore)
- No guardar datos sensibles en localStorage

---

Verificado: ✓
