import { BACKEND_URL } from '../config/apiConfig';
import { auth } from '../config/firebaseConfig';

// Supermercados soportados por el backend
export const STORES = [
  { id: 'unimarc', name: 'Unimarc', color: '#e11d48', logoLetter: 'U', home: 'https://www.unimarc.cl' },
  { id: 'lider', name: 'Líder', color: '#0284c7', logoLetter: '★', home: 'https://www.lider.cl' },
];

/**
 * Limpia un término de búsqueda para mejorar el matching en los buscadores de las tiendas
 */
export function cleanSearchTerm(name, brand) {
  if (!name) return brand || '';

  let term = name
    .replace(/['’`´]/g, '') // "Lay's" -> "Lays"
    .replace(/[([][^)]*[)\]]/g, ' ') // Elimina texto entre paréntesis o corchetes
    // Sin tamaño: los buscadores de las tiendas son casi literales y "36 g" los confunde.
    // El tamaño se usa igual en el backend (reference) para elegir el envase correcto.
    .replace(/\b\d+\s*(?:x|un\.?\s*x)\s*\d+(?:[.,]\d+)?\s*(?:ml|cc|lts?|litros?|l|kgs?|kilos?|grs?|gramos?|g)\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:ml|cc|lts?|litros?|l|kgs?|kilos?|grs?|gramos?|g)\b/gi, ' ')
    .replace(/\b(de|con|sin|para|el|la|los|las|un|una)\b/gi, ' ')
    .replace(/[^\w\sáéíóúÁÉÍÓÚñÑüÜ.,]/gi, ' ') // Quita caracteres raros (conserva 1,5 L)
    .replace(/\s+/g, ' ')
    .trim();

  // Si la marca no está en el término, agregarla al inicio
  const cleanBrand = (brand || '').replace(/['’`´]/g, '');
  const squash = (t) => t.toLowerCase().replace(/[^a-z0-9áéíóúñü]/g, ''); // "Coca-Cola" == "Coca Cola"
  if (cleanBrand.length > 2 && !squash(term).includes(squash(cleanBrand))) {
    term = `${cleanBrand} ${term}`;
  }

  // Limitar a las primeras palabras clave
  const words = term.split(' ').filter((w) => w.length > 0).slice(0, 5);
  return words.join(' ');
}

/**
 * Revisa (rápido) que el servidor de precios esté encendido y con Apify configurado.
 * Se guarda el resultado unos segundos para no repetir la consulta por cada tienda.
 */
let healthCache = { at: 0, promise: null };
export function checkBackend() {
  const now = Date.now();
  if (healthCache.promise && now - healthCache.at < 15000) return healthCache.promise;

  healthCache.at = now;
  healthCache.promise = (async () => {
    if (!BACKEND_URL) return { ok: false, error: 'Falta EXPO_PUBLIC_BACKEND_URL en .env' };
    const controller = new AbortController();
    // Render gratis puede tardar en despertar; en la red local responde al instante.
    const isLocal = /\/\/(192\.168|10\.|172\.|localhost|127\.)/.test(BACKEND_URL);
    const timeoutId = setTimeout(() => controller.abort(), isLocal ? 5000 : 45000);
    try {
      const res = await fetch(`${BACKEND_URL}/`, { signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      if (data && data.apify === false) {
        return { ok: false, error: 'Falta el token de Apify en el servidor (backend/.env)' };
      }
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: 'El servidor de precios está apagado o no se alcanza' };
    } finally {
      clearTimeout(timeoutId);
    }
  })();
  return healthCache.promise;
}

/**
 * Busca un producto en una tienda a través del backend (proxy seguro de Apify).
 * Devuelve { item, candidates, error } donde item es la mejor coincidencia
 * y candidates todas las opciones encontradas (para que el usuario corrija).
 */
export async function searchStore(storeId, { query, fallback = '', reference = '', brand = '', preferUrl = '', preferTitle = '' }) {
  if (!BACKEND_URL) {
    return { item: null, candidates: [], error: 'Falta EXPO_PUBLIC_BACKEND_URL en .env' };
  }
  const user = auth.currentUser;
  if (!user) return { item: null, candidates: [], error: 'Sesión no iniciada' };

  const health = await checkBackend();
  if (!health.ok) return { item: null, candidates: [], error: health.error };

  // Render (plan gratis) puede tardar ~30-50 s en "despertar" la primera vez
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 100000);

  try {
    const idToken = await user.getIdToken();
    const response = await fetch(`${BACKEND_URL}/api/prices/${storeId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        query,
        fallback: fallback || null,
        reference: reference || null,
        brand: brand || null,
        preferUrl: preferUrl || null,
        preferTitle: preferTitle || null,
        limit: 5,
      }),
      signal: controller.signal,
    });

    if (response.status === 429) return { item: null, candidates: [], error: 'Demasiadas consultas, espera un minuto' };
    if (response.status === 401) return { item: null, candidates: [], error: 'Sesión inválida, vuelve a iniciar sesión' };
    if (response.status === 403) return { item: null, candidates: [], error: 'Tu correo no está en ALLOWED_EMAILS del servidor' };
    if (response.status === 503) {
      const body = await response.json().catch(() => ({}));
      return { item: null, candidates: [], error: body?.detail || 'Servidor sin configurar' };
    }
    if (!response.ok) return { item: null, candidates: [], error: `Error del servidor (${response.status})` };

    const data = await response.json();
    return {
      item: data?.item || null,
      candidates: Array.isArray(data?.candidates) ? data.candidates : [],
      error: null,
    };
  } catch (err) {
    const aborted = err?.name === 'AbortError';
    if (!aborted) healthCache = { at: 0, promise: null }; // reintentar la revisión la próxima vez
    return { item: null, candidates: [], error: aborted ? 'La tienda tardó demasiado' : 'Sin conexión con el servidor' };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Arma la consulta adecuada para cada tienda:
 * - Unimarc permite buscar por código de barras (y si falla, por nombre).
 * - Líder se busca por nombre + marca (+ tamaño).
 */
export function buildStoreQuery(storeId, { barcode, name, brand }, link = null) {
  const term = cleanSearchTerm(name, brand);
  const reference = [name, brand].filter(Boolean).join(' ');

  // El usuario ya eligió cuál es este producto en esta tienda: se busca por ese
  // nombre exacto y el backend lo marca como "confirmado" si aparece.
  if (link?.title) {
    const exact = cleanSearchTerm(link.title, '');
    return {
      query: exact || term,
      fallback: exact && exact !== term ? term : '',
      reference: link.title,
      brand,
      preferUrl: link.url || '',
      preferTitle: link.title,
    };
  }

  if (storeId === 'unimarc' && barcode) {
    return { query: barcode, fallback: term, reference, brand };
  }
  return { query: term || barcode || '', fallback: '', reference, brand };
}
