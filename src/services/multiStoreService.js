import {
  APIFY_TOKEN,
  APIFY_UNIMARC_ACTOR_ID,
  APIFY_LIDER_ACTOR_ID,
  APIFY_TOTTUS_ACTOR_ID
} from '../config/apifyConfig';

/**
 * Limpia un término de búsqueda para mejorar el matching en Líder y Tottus
 */
export function cleanSearchTerm(name, brand) {
  if (!name) return brand || '';
  
  let term = name
    .replace(/[([][^)]*[)\]]/g, ' ') // Elimina texto entre paréntesis o corchetes
    .replace(/\b(de|con|sin|para|el|la|los|las|un|una)\b/gi, ' ')
    .replace(/[^\w\sáéíóúÁÉÍÓÚñÑüÜ]/gi, ' ') // Quita caracteres raros
    .replace(/\s+/g, ' ')
    .trim();

  // Si la marca no está en el término y es corta, agregarla al final
  if (brand && brand.length > 2 && !term.toLowerCase().includes(brand.toLowerCase())) {
    term = `${brand} ${term}`;
  }

  // Limitar a las primeras 4-5 palabras clave más relevantes
  const words = term.split(' ').filter(w => w.length > 1).slice(0, 4);
  return words.join(' ');
}

/**
 * Ejecuta una petición directa y síncrona a un actor de Apify
 */
async function runApifyActor(actorId, payload) {
  const token = (APIFY_TOKEN || '').trim();
  if (!token) {
    return { success: false, error: 'Token de Apify no configurado' };
  }

  // Optimizaciones de costos en Apify:
  // 1. memory=256 asigna el mínimo de RAM (256MB), reduciendo el costo de Compute Units en un 75% frente a 1024MB.
  // 2. timeout=15 previene ejecuciones colgadas que consuman segundos extra de factura.
  const endpoint = `https://api.apify.com/v2/acts/${actorId}/run-sync-get-dataset-items?token=${token}&memory=256&timeout=15`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 16000); // 16 seg timeout local

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return { success: false, error: `Error ${response.status} en Apify` };
    }

    const data = await response.json();
    let item = null;

    if (Array.isArray(data) && data.length > 0) {
      item = data[0];
    } else if (data && Array.isArray(data.items) && data.items.length > 0) {
      item = data.items[0];
    } else if (data && data.data && data.data.defaultDatasetId) {
      try {
        const dsUrl = `https://api.apify.com/v2/datasets/${data.data.defaultDatasetId}/items?token=${token}&clean=true`;
        const dsRes = await fetch(dsUrl);
        if (dsRes.ok) {
          const dsItems = await dsRes.json();
          if (Array.isArray(dsItems) && dsItems.length > 0) {
            item = dsItems[0];
          }
        }
      } catch (e) {
        console.log('Error obteniendo items de dataset Apify:', e);
      }
    }

    if (!item) {
      return { success: false, error: 'No se encontraron resultados' };
    }

    return { success: true, item };
  } catch (err) {
    return { success: false, error: err.message || 'Error de conexión' };
  }
}

/**
 * Parsea un precio numérico o string con formato chileno ($1.290, $1290, etc.)
 */
function parsePrice(val) {
  if (typeof val === 'number') return Math.round(val);
  if (typeof val === 'string') {
    const digits = val.replace(/[^0-9]/g, '');
    const n = parseInt(digits, 10);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

/**
 * 1. Consulta el precio real en Unimarc
 */
export async function fetchRealUnimarc(barcode, fallbackTerm = '') {
  // Primero buscar por código de barras
  let res = await runApifyActor(APIFY_UNIMARC_ACTOR_ID, {
    term: barcode,
    search: barcode,
    maxItems: 1,
    maxPages: 1
  });

  // Si no encontró por código y tenemos término de respaldo, probar por nombre
  if (!res.success && fallbackTerm) {
    res = await runApifyActor(APIFY_UNIMARC_ACTOR_ID, {
      term: fallbackTerm,
      search: fallbackTerm,
      maxItems: 1,
      maxPages: 1
    });
  }

  if (!res.success || !res.item) {
    return null;
  }

  const it = res.item;
  const price = parsePrice(it.price ?? it.currentPrice ?? it.precio ?? 0);
  if (price <= 0) return null;

  return {
    id: 'unimarc',
    name: 'Unimarc',
    color: '#e11d48',
    logoLetter: 'u',
    price: price,
    productTitle: it.name || it.title || it.nombre || '',
    brand: it.brand || it.marca || '',
    url: it.url || 'https://www.unimarc.cl',
    photoUrl: it.imageUrl || it.image || it.img || '',
    isReal: true
  };
}

/**
 * 2. Consulta el precio real en Líder
 */
export async function fetchRealLider(searchTerm, barcode) {
  const query = (searchTerm || barcode || '').trim();
  // Evitar gastar saldo en búsquedas vacías o demasiado genéricas
  if (!query || query.length < 3) return null;

  const res = await runApifyActor(APIFY_LIDER_ACTOR_ID, {
    term: query,
    maxPages: 1,
    maxItems: 1
  });

  if (!res.success || !res.item) {
    return null;
  }

  const it = res.item;
  const price = parsePrice(it.price ?? it.priceInfo?.currentPrice?.price ?? 0);
  if (price <= 0) return null;

  return {
    id: 'lider',
    name: 'Líder',
    color: '#0284c7',
    logoLetter: '★',
    price: price,
    productTitle: it.name || '',
    brand: it.brand || '',
    url: it.url || (it.canonical_url ? `https://www.lider.cl${it.canonical_url}` : 'https://www.lider.cl'),
    photoUrl: it.thumbnail || it.images || '',
    isReal: true
  };
}

/**
 * 3. Consulta el precio real en Tottus
 */
export async function fetchRealTottus(searchTerm, barcode) {
  const query = (searchTerm || barcode || '').trim();
  if (!query || query.length < 3) return null;

  const res = await runApifyActor(APIFY_TOTTUS_ACTOR_ID, {
    term: query,
    maxPages: 1,
    maxItems: 1
  });

  if (!res.success || !res.item) {
    return null;
  }

  const it = res.item;
  const price = parsePrice(it.price ?? it.prices?.[0]?.price?.[0] ?? 0);
  if (price <= 0) return null;

  return {
    id: 'tottus',
    name: 'Tottus',
    color: '#16a34a',
    logoLetter: 'T',
    price: price,
    productTitle: it.name || it.displayName || '',
    brand: it.brand || '',
    url: it.url || 'https://www.tottus.cl',
    photoUrl: it.image || it.mediaUrls?.[0] || '',
    isReal: true
  };
}

/**
 * Consulta en paralelo los 3 supermercados: Unimarc, Líder y Tottus
 * Devuelve SOLO precios reales y verificados.
 */
export async function compareRealSupermarkets(barcode, knownName = '', knownBrand = '') {
  // Limpiar término para Líder y Tottus
  const term = cleanSearchTerm(knownName, knownBrand);

  // Ejecutar las tres consultas en paralelo
  const [unimarcRes, liderRes, tottusRes] = await Promise.allSettled([
    fetchRealUnimarc(barcode, term),
    fetchRealLider(term, barcode),
    fetchRealTottus(term, barcode)
  ]);

  const stores = [];

  if (unimarcRes.status === 'fulfilled' && unimarcRes.value) {
    stores.push(unimarcRes.value);
  }
  if (liderRes.status === 'fulfilled' && liderRes.value) {
    stores.push(liderRes.value);
  }
  if (tottusRes.status === 'fulfilled' && tottusRes.value) {
    stores.push(tottusRes.value);
  }

  // Ordenar de menor a mayor precio (el más barato primero)
  stores.sort((a, b) => a.price - b.price);

  return stores;
}
