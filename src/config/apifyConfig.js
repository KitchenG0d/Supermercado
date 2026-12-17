// El token de Apify YA NO vive en la app (todo lo que empieza con EXPO_PUBLIC_ queda dentro del APK
// y cualquiera podría extraerlo). Las consultas a Unimarc y Líder pasan por el backend:
// ver backend/main.py y src/services/multiStoreService.js.
//
// Los IDs de los actores se configuran en el servidor (APIFY_*_ACTOR_ID).
export {};
