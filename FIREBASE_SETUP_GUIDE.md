# 🔥 GUÍA RÁPIDA: CONECTAR FIREBASE EN 5 MINUTOS

## PASO 1️⃣: OBTENER TUS CREDENCIALES DE FIREBASE

**Abre en navegador:** https://console.firebase.google.com/

1. Selecciona tu proyecto Firebase (o crea uno nuevo)
2. En la esquina inferior izquierda, click en ⚙️ **"Configuración del Proyecto"**
3. Se abre un panel con tus datos
4. Desplázate hasta que veas: **"Tu aplicación web"**
5. Te mostrará esto:

```javascript
const firebaseConfig = {
  apiKey: "AIzaSyDxxx...",
  authDomain: "miproyecto.firebaseapp.com",
  projectId: "miproyecto-123456",
  storageBucket: "miproyecto.appspot.com",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef1234567890"
};
```

**Copia estos 6 valores** ⬆️

---

## PASO 2️⃣: ACTUALIZAR `.env.local`

Abre el archivo `.env.local` en tu proyecto y reemplaza:

```plaintext
REACT_APP_FIREBASE_API_KEY=AIzaSyDxxx...              ← Tu apiKey
REACT_APP_FIREBASE_AUTH_DOMAIN=miproyecto.firebaseapp.com
REACT_APP_FIREBASE_PROJECT_ID=miproyecto-123456
REACT_APP_FIREBASE_STORAGE_BUCKET=miproyecto.appspot.com
REACT_APP_FIREBASE_MESSAGING_SENDER_ID=123456789012
REACT_APP_FIREBASE_APP_ID=1:123456789012:web:abcdef1234567890
REACT_APP_FIREBASE_DATABASE_URL=https://miproyecto-123456.firebaseio.com
```

**Guarda el archivo** (Cmd+S)

---

## PASO 3️⃣: ACTUALIZAR `.firebaserc`

Abre `.firebaserc` y cambia `tu-proyecto-id` por tu **projectId**:

```json
{
  "projects": {
    "default": "miproyecto-123456"
  },
  "targets": {},
  "codebase": "default"
}
```

**Guarda el archivo**

---

## PASO 4️⃣: TERMINAL - CREAR COLECCIONES

En tu terminal, copia y pega esto (reemplaza la ruta si es diferente):

```bash
cd "/Users/magdiel/Desktop/Proyecto salon"

firebase init firestore --project=tu-proyecto-id
```

Cuando pregunte:
- **¿Usar proyecto existente?** → Selecciona tu proyecto
- **¿Archivo de reglas?** → Presiona Enter (usa `firestore.rules`)
- **¿Archivo de índices?** → Presiona Enter (usa `firestore.indexes.json`)

---

## PASO 5️⃣: CREAR COLECCIONES

Ejecuta en terminal:

```bash
firebase firestore:indexes:create

firebase firestore:rules:publish firestore.rules
```

---

## PASO 6️⃣: VERIFICA EN FIREBASE CONSOLE

Ve a https://console.firebase.google.com/ → Tu proyecto → **Firestore Database**

Deberías ver estas colecciones creadas:
- ✅ `qrCodes`
- ✅ `empleados`
- ✅ `herramientas`
- ✅ `admins`
- ✅ `prestamos`
- ✅ `qrScanLogs`
- ✅ `actionLogs`

Si no las ves, ejecuta en terminal:

```bash
firebase firestore:indexes:list
```

---

## PASO 7️⃣: REINICIA TU APP

```bash
npm start
```

Cuando levante en `localhost:3000`, intenta:

1. **Crear un empleado** → Debería guardar en Firestore
2. Verifica en **Firebase Console → Firestore → collection `empleados`**
3. Deberías ver el documento con todos los datos

---

## ✅ LISTO!

Tu app está conectada a Firebase. Ahora:
- ✅ Los QR se crean automáticamente
- ✅ Se guardan en Firestore
- ✅ Se registran todos los escaneos
- ✅ Se auditan todas las acciones

---

## 🆘 SI ALGO FALLA:

**¿Error "Project not found"?**
```bash
firebase init firestore --project=miproyecto-123456
```

**¿Error en npm start?**
```bash
npm install
npm start
```

**¿Credenciales incorrectas?**
- Verifica .env.local y .firebaserc
- Copia exactamente los valores de Firebase Console
- Reinicia el servidor (Ctrl+C, npm start)

---

## 📝 ARCHIVOS CREADOS:

```
Proyecto salon/
├── .env                    ← Variables globales
├── .env.local              ← Variables de desarrollo (¡ACTUALIZAR!)
├── .firebaserc             ← Configuración Firebase CLI 
├── firestore.rules         ← Reglas de seguridad
├── firestore.indexes.json  ← Índices de Firestore
└── src/
    └── config/
        └── firebaseConfig.js  ← Configuración importada por firebaseService.js
```

---

**Una vez hecho esto, tu sistema QR Registry estará 100% funcional en la nube. 🚀**
