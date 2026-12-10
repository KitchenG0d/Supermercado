import { APIFY_TOKEN, APIFY_ACTOR_ID } from '../config/apifyConfig';

/**
 * Consulta el scraper de Unimarc en Apify (scraperschile/unimarc)
 * Soporta tanto 'term' como 'search' en el payload y maneja la respuesta síncrona de dataset.
 */
export const fetchUnimarcProduct = async (codigo) => {
  const token = APIFY_TOKEN ? APIFY_TOKEN.trim() : '';

  if (!token) {
    console.warn('APIFY_TOKEN no está configurado en src/config/apifyConfig.js');
    return { 
      success: false, 
      error: 'Token de Apify no configurado en src/config/apifyConfig.js' 
    };
  }

  // Usamos el endpoint oficial síncrono que corre el actor y devuelve los items directamente
  const endpoint = `https://api.apify.com/v2/acts/${APIFY_ACTOR_ID}/run-sync-get-dataset-items?token=${token}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        term: codigo,       // Formato oficial scraperschile/unimarc
        search: codigo,     // Fallback compatible
        maxItems: 1,
        maxPages: 1
      }),
    });

    if (!response.ok) {
      // Si el endpoint síncrono no estuviera habilitado o da timeout, intentamos con /runs?waitForFinish=60
      console.log('Respuesta run-sync:', response.status, '- Intentando fallback /runs...');
      return await fetchViaRunsFallback(codigo, token);
    }

    const data = await response.json();
    let item = null;

    if (Array.isArray(data) && data.length > 0) {
      item = data[0];
    } else if (data && Array.isArray(data.items) && data.items.length > 0) {
      item = data.items[0];
    } else if (data && data.data && data.data.defaultDatasetId) {
      // Si devolvió el objeto del run en lugar de items, buscamos su dataset
      return await fetchDatasetItems(data.data.defaultDatasetId, token, codigo);
    }

    if (!item) {
      return { 
        success: false, 
        error: 'No se encontraron productos en Unimarc para este código' 
      };
    }

    return parseApifyItem(item, codigo);

  } catch (error) {
    console.error('Error al consultar Apify directamente:', error);
    return { 
      success: false, 
      error: error.message || 'Error de conexión con Apify' 
    };
  }
};

/**
 * Fallback usando el endpoint estándar de runs (?waitForFinish=60)
 */
async function fetchViaRunsFallback(codigo, token) {
  try {
    const runUrl = `https://api.apify.com/v2/acts/${APIFY_ACTOR_ID}/runs?waitForFinish=60&token=${token}`;
    const runRes = await fetch(runUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        term: codigo,
        search: codigo,
        maxPages: 1,
        maxItems: 1
      })
    });

    if (!runRes.ok) {
      return { success: false, error: `Error en Apify run (${runRes.status})` };
    }

    const runData = await runRes.json();
    const datasetId = runData?.data?.defaultDatasetId;

    if (!datasetId) {
      return { success: false, error: 'No se generó dataset en Apify' };
    }

    return await fetchDatasetItems(datasetId, token, codigo);
  } catch (e) {
    return { success: false, error: e.message };
  }
}

/**
 * Obtiene los items de un dataset de Apify
 */
async function fetchDatasetItems(datasetId, token, codigo) {
  try {
    const datasetUrl = `https://api.apify.com/v2/datasets/${datasetId}/items?token=${token}&clean=true`;
    const res = await fetch(datasetUrl);
    const items = await res.json();

    if (Array.isArray(items) && items.length > 0) {
      return parseApifyItem(items[0], codigo);
    }
    return { success: false, error: 'Dataset vacío' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

/**
 * Normaliza y limpia los campos name, price, brand, url e imageUrl
 */
function parseApifyItem(item, codigo) {
  const nombre = item.name || item.title || item.productName || item.nombre || 'Producto sin nombre';
  const marca = item.brand || item.brandName || item.marca || '';

  // Parseo limpio de precio (soporta números directos o strings con signos '$' o puntos)
  let precio = 0;
  const rawPrice = item.price ?? item.currentPrice ?? item.finalPrice ?? item.precio ?? 0;
  if (typeof rawPrice === 'number') {
    precio = rawPrice;
  } else if (typeof rawPrice === 'string') {
    const cleanDigits = rawPrice.replace(/[^0-9]/g, '');
    precio = cleanDigits ? parseFloat(cleanDigits) : 0;
  }

  let photoUrl = item.imageUrl || item.image || item.img || '';
  if (Array.isArray(photoUrl) && photoUrl.length > 0) {
    photoUrl = photoUrl[0];
  }

  return {
    success: true,
    producto: {
      id: codigo,
      nombre: String(nombre).trim(),
      marca: String(marca).trim(),
      precio: precio,
      url: item.url || '',
      photoUrl: String(photoUrl).trim(),
    },
  };
}
