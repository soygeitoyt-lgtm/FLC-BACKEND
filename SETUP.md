# 🚀 Setup FLC Backend + Neon + Render

## Paso 1: Crear BD en Neon

1. Ve a https://neon.tech
2. Crea una cuenta (puedes usar GitHub)
3. Crea un nuevo proyecto
4. En la página del proyecto, copia la **Connection String** que se ve así:
   ```
   postgresql://neondb_owner:xxxxx@ep-xxxxx.neon.tech/neondb?sslmode=require
   ```

## Paso 2: Configurar Backend Localmente

1. En la carpeta `/FLC/`, crea archivo `.env`:
   ```
   DATABASE_URL=postgresql://neondb_owner:xxxxx@ep-xxxxx.neon.tech/neondb?sslmode=require
   ADMIN_PASSWORD=miPasswordAdmin
   PORT=5000
   ```

2. Instala dependencias:
   ```bash
   npm install
   ```

3. Prueba el backend localmente:
   ```bash
   npm run dev
   ```
   
   Deberías ver:
   ```
   ✅ Tablas inicializadas en PostgreSQL
   🚀 FLC Backend corriendo en puerto 5000
   ```

## Paso 3: Subir a GitHub

1. Inicializa git:
   ```bash
   git init
   git add .
   git commit -m "FLC Backend - PostgreSQL + Neon"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/flc-backend.git
   git push -u origin main
   ```

2. **NO incluyas `.env`** (ya está en `.gitignore`)

## Paso 4: Deploy en Render

1. Ve a https://render.com y crea cuenta (puedes usar GitHub)
2. Click en **"New +"** → **"Web Service"**
3. Conecta tu repositorio de GitHub
4. Configura:
   - **Name**: `flc-backend`
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Region**: Elige el más cercano
   
5. Click en **"Advanced"** y agrega variables de entorno:
   - `DATABASE_URL`: Pega la de Neon
   - `ADMIN_PASSWORD`: Tu contraseña admin

6. Click en **"Deploy"** y espera

7. Cuando esté listo, Render te dará una URL como:
   ```
   https://flc-backend-xyz.onrender.com
   ```

## Paso 5: Actualizar Frontend

En [app.js](app.js#L1), cambia:

```javascript
const API = "https://flc-backend-xyz.onrender.com";
```

## ✅ Listo!

Tu FLC Wallet ahora tiene:
- ✅ Base de datos en **Neon (PostgreSQL)**
- ✅ Backend en **Render**
- ✅ Frontend en el mismo dominio o donde lo publiques

## 🔧 Comandos útiles

```bash
# Test local
npm run dev

# Push a GitHub
git add . && git commit -m "cambios" && git push

# Ver logs en Render
# Ir a Dashboard → Service → Logs

# Reiniciar servidor en Render
# Click en botón "Restart"
```

## 🆘 Troubleshooting

**Error: "DATABASE_URL not found"**
- Asegúrate de haber agregado la variable en Render Environment

**Error: "Connection refused"**
- Verifica que Neon esté activo y la Connection String sea correcta

**Las wallets no se guardan**
- Probablemente la BD no se inicializó → Reinicia el servidor en Render

**Cambiar contraseña admin**
- En Render Dashboard → Environment → `ADMIN_PASSWORD` → Redeploy
