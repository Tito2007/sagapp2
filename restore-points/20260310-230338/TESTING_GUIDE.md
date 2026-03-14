# 🧪 GUÍA DE TESTING - SIGE v1.0.0

## 🚀 Cómo Iniciar la Aplicación

### **Opción 1: Correr TODO (React + Electron Desktop)**
```bash
export PATH="/tmp/node-v20.11.0-darwin-arm64/bin:$PATH"
cd "/Users/magdiel/Desktop/Proyecto salon"
npm run dev
```

**Qué pasa:**
- Se abre React Dev Server en http://localhost:3000
- Se abre automáticamente ventana Electron de escritorio
- Cambios de código se reflejan en tiempo real (Hot Reload)
- Ideal para: Testing completo de desktop + UI

⏱️ Tiempo: 1-2 minutos (primera vez), 30-60 segundos (subsecuentes)

### **Opción 2: Solo React en Navegador (MÁS RÁPIDO)**
```bash
export PATH="/tmp/node-v20.11.0-darwin-arm64/bin:$PATH"
cd "/Users/magdiel/Desktop/Proyecto salon"
npm run react-start
```

**Qué pasa:**
- Se abre React Dev Server en http://localhost:3000
- Accedes desde Chrome/Safari
- Todos los cambios se reflejan al guardar (Hot Reload)
- Ideal para: Desarrollo rápido, debugging, cambios UI

⏱️ Tiempo: 30-60 segundos

---

## ✅ Testing Paso a Paso

### **1️⃣ Navega por la Interfaz**

1. Abre la app (opción que prefieras arriba)
2. Verás 4 botones en la sidebar:
   - 📊 **Panel de Control** → Indicadores en tiempo real
   - 📦 **Préstamos y Devoluciones** → Scanner QR
   - 🔧 **Inventario** → Gestión de herramientas
   - 👥 **Personal** → Directorio de usuarios

### **2️⃣ Dashboard (Indicadores)**

Prueba:
- [ ] Panel muestra "0" en todos los indicadores (normal, no hay datos)
- [ ] Las tarjetas tienen colores: verde (disponible), ámbar (en uso), rojo (dañada)
- [ ] Sección "Monitor de Alertas" dice "No hay alertas"
- [ ] Tabla "Actividad Reciente" está vacía

### **3️⃣ Préstamos y Devoluciones**

Prueba **Modo SALIDA**:
1. Haz clic en botón "📤 Salida de Herramienta"
2. Intenta escribir en el campo QR
3. Verás: "1️⃣ Escanea tu Carnet" (campo enfocado)
4. Escribe cualquier cosa (ej: "USER-001") y presiona Enter
5. El campo se debería limpiar y mostrar "Usuario: USER-001"
6. Ahora ves: "2️⃣ Escanea la Herramienta"
7. Escribe "HERR-001" y presiona Enter
8. Verás error porque la herramienta no existe en DB (es normal sin Firebase)
9. Haz click en "🔄 Reiniciar" para limpiar

Prueba **Modo DEVOLUCIÓN**:
1. Haz clic en "📥 Devolución de Herramienta"
2. El flujo es igual, pero al final se abre un pop-up
3. Pop-up pregunta "¿Está limpia la herramienta?"
4. Prueba seleccionar Sí/No
5. Si seleccionas No → Aparece campo de texto para descripción de daño
6. Prueba describir algo
7. Botón "Confirmar Devolución" se habilita

### **4️⃣ Inventario**

Prueba sin Firebase (datos facticios):
1. Verás botón "➕ Nueva Herramienta"
2. Haz clic para abrir formulario
3. Completa con datos:
   - **Nombre**: "Taladro"
   - **Categoría**: "Herramientas Eléctricas"
   - **Serie**: "SN-12345"
4. Clic en "✅ Registrar y Generar QR"
5. Sin Firebase conectado, probablemente falle (es esperado)
6. Los filtros (🟢 Disponibles, 🟡 En Uso, etc.) están funcionales
7. La UI muestra tarjetas de herramientas (vacío sin datos)

### **5️⃣ Personal**

Prueba:
1. Verás botón "➕ Nuevo Usuario"
2. Abre formulario con campos:
   - Nombre Completo
   - Nómina
   - Email
   - Teléfono
   - Rol (Operador/Admin)
3. Completa y haz clic "✅ Registrar Usuario"
4. La tabla mostrará datos (sin Firebase, solo en UI)
5. Todos los campos funcionan normalmente

---

## 🎨 Verificaciones de Diseño

- [ ] **Sidebar**: Colores degradados (primario oscuro)
- [ ] **Componentes**: Bordes suaves, sombras sutiles
- [ ] **Botones**: Cambio de color al pasar mouse
- [ ] **Inputs**: Enfoque azul, placeholders claros
- [ ] **Responsividad**: Reduce ventana, elementos se adaptan
- [ ] **Colores**:
  - Verde: Disponible ✅
  - Ámbar: En Uso ⚠️
  - Rojo: Dañado ❌
  - Azul: Acción primaria

---

## 🔧 Testing de Funcionalidad

### Sin Firebase (Modo Local)
✅ La UI funciona completamente
✅ Validación de inputs funciona
✅ Navegación entre tabs funciona
✅ Modal de devolución funciona
✅ Formularios validan campos

❌ Los datos no se guardan (sin Firebase)
❌ Los indicadores mostrarán ceros
❌ No hay sincronización

### Con Firebase (Cuando configures)
✅ Los datos se guardan en Firestore
✅ Los indicadores mostrarán valores reales
✅ Las Cloud Functions se ejecutarán
✅ Sincronización en tiempo real

---

## 🐛 Debugging

### Si algo falla:

**React en navegador:**
- Abre DevTools: F12 o Cmd+Option+I
- Mira la consola (pestaña Console)
- Errores aparecerán en rojo

**Electron App:**
- Abre DevTools: Cmd+Option+I (misma ventana)
- Mira Network tab para requests fallidos
- Mira Application para localStorage

**Limpia y reinicia:**
```bash
cd "/Users/magdiel/Desktop/Proyecto salon"
rm -rf node_modules package-lock.json
npm install
npm run dev  # o npm run react-start
```

---

##📊 Checklist de Testing Completo

### Interfaz
- [ ] Todos los 4 tabs se cargan
- [ ] Sidebar funciona (click en items)
- [ ] Colores se ven bien
- [ ] Fonts son legibles
- [ ] Botones responden al click

### Dashboard
- [ ] Tarjetas muestran indicadores
- [ ] Tabla actividad está presente
- [ ] Alertas section existe

### Préstamos
- [ ] Scanner input está enfocado
- [ ] Modo Salida funktional
- [ ] Modo Devolución funktional
- [ ] Pop-up de devolución aparece
- [ ] Botón Reiniciar limpia

### Inventario
- [ ] Botón Nueva Herramienta abre formulario
- [ ] Formulario valida campos
- [ ] Filtros existen (verde/ámbar/rojo)
- [ ] Tarjetas de herramientas se muestran

### Personal
- [ ] Botón Nuevo Usuario abre formulario
- [ ] Tabla de usuarios se muestra
- [ ] Roles (Operador/Admin) funciona
- [ ] Estados visuales funcionan

---

## 🚀 Próximo: Conectar Firebase

Una vez que todo funcione en UI, sigue estos pasos:

1. **Crear proyecto Firebase**
   ```
   https://console.firebase.google.com/
   ```

2. **Obtener credenciales**
   - Configuración → Cuentas de servicio
   - Copia JSON con credenciales

3. **Actualizar .env.local**
   ```bash
   REACT_APP_FIREBASE_API_KEY=tu_key_real
   REACT_APP_FIREBASE_PROJECT_ID=tu_project_id
   # ... resto de credenciales
   ```

4. **Crear colecciones en Firestore**
   - usuarios
   - herramientas
   - prestamos
   - logs

5. **Reinicia la app**
   ```bash
   npm run dev  # si usas Electron
   # o
   npm run react-start  # si usas navegador
   ```

Ahora los datos se guardarán en Firebase ✅

---

**¡Felicidades! Ya puedes probar SIGE** 🎉
