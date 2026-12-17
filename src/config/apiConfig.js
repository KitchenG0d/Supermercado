// URL del backend (proxy seguro de Apify). Se lee desde .env:
//   - En Render:   EXPO_PUBLIC_BACKEND_URL=https://supermerca2-backend.onrender.com
//   - En tu PC:    EXPO_PUBLIC_BACKEND_URL=http://<IP-de-tu-PC>:8000
export const BACKEND_URL = (process.env.EXPO_PUBLIC_BACKEND_URL || '').replace(/\/+$/, '');
