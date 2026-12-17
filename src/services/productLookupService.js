import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { nameWithSize, formatSize } from '../utils/priceUtils';

// '1L' era el valor por defecto antiguo de "quantity": no sirve como tamaño real
const realQuantity = (q) => (q && String(q).trim() !== '1L' ? q : '');

/**
 * Consulta en paralelo múltiples tiendas, catálogos y bases de datos públicas
 * para obtener el nombre y la marca de cualquier producto mediante su código de barras.
 */
export async function lookupProductBarcode(barcode) {
  if (!barcode) return { name: '', brand: '', isSaved: false };
  const cleanCode = String(barcode).trim();

  // 1. Revisar si ya está guardado en nuestro catálogo de Firestore
  try {
    const productRef = doc(db, 'products', cleanCode);
    const productSnap = await getDoc(productRef);
    if (productSnap.exists()) {
      const data = productSnap.data();
      return {
        name: nameWithSize(data.name || data.nombre || '', realQuantity(data.quantity || data.cantidad)),
        brand: (data.brand || data.marca || '').trim(),
        isSaved: true
      };
    }

    const altRef = doc(db, 'productos', cleanCode);
    const altSnap = await getDoc(altRef);
    if (altSnap.exists()) {
      const altData = altSnap.data();
      return {
        name: nameWithSize(altData.name || altData.nombre || '', realQuantity(altData.quantity || altData.cantidad)),
        brand: (altData.brand || altData.marca || '').trim(),
        isSaved: true
      };
    }
  } catch (err) {
    console.log('[lookup] Error en Firestore local:', err);
  }

  // 2. Si no está guardado, consultar en paralelo múltiples tiendas y bases de datos globales
  // Usamos Promise.allSettled con AbortController para que responda en menos de 2.5 segundos
  const fetchWithTimeout = async (url, options = {}, timeoutMs = 2500) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timeoutId);
      return res;
    } catch (e) {
      clearTimeout(timeoutId);
      return null;
    }
  };

  // Fuentes de consulta concurrentes
  const promises = [
    // Fuente A: Open Food Facts Chile y Mundo
    (async () => {
      const res = await fetchWithTimeout(`https://world.openfoodfacts.org/api/v0/product/${cleanCode}.json`, {
        headers: { 'User-Agent': 'supermerca2 - Chile - Mobile/1.0' }
      });
      if (res && res.ok) {
        const json = await res.json();
        if (json.status === 1 && json.product) {
          const name = json.product.product_name_es || json.product.product_name || '';
          const brand = json.product.brands || '';
          const size = json.product.quantity
            || (json.product.product_quantity ? `${json.product.product_quantity} ${json.product.product_quantity_unit || 'g'}` : '');
          if (name) return { name, brand, size, source: 'openfoodfacts' };
        }
      }
      return null;
    })(),

    // Fuente B: Go-UPC (Excelente cobertura de marcas y supermercados chilenos)
    (async () => {
      const res = await fetchWithTimeout(`https://go-upc.com/search?q=${cleanCode}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });
      if (res && res.ok) {
        const html = await res.text();
        const nameMatch = html.match(/<h1[^>]*class="product-name"[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const brandMatch = html.match(/<td[^>]*>Brand<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
        
        let name = nameMatch ? nameMatch[1].replace(/<[^>]+>/g, '').trim() : '';
        let brand = brandMatch ? brandMatch[1].replace(/<[^>]+>/g, '').trim() : '';

        // Si el nombre contiene la marca pero brand vino vacío
        if (name && !brand) {
          const words = name.split(' ');
          if (words.length > 1) {
            brand = words[0]; // Extraer primera palabra como marca tentativa
          }
        }

        if (name) return { name, brand, source: 'goupc' };
      }
      return null;
    })(),

    // Fuente C: Open Products Facts (Aseo, hogar y no alimentos)
    (async () => {
      const res = await fetchWithTimeout(`https://world.openproductsfacts.org/api/v0/product/${cleanCode}.json`, {
        headers: { 'User-Agent': 'supermerca2 - Chile - Mobile/1.0' }
      });
      if (res && res.ok) {
        const json = await res.json();
        if (json.status === 1 && json.product) {
          const name = json.product.product_name_es || json.product.product_name || '';
          const brand = json.product.brands || '';
          const size = json.product.quantity
            || (json.product.product_quantity ? `${json.product.product_quantity} ${json.product.product_quantity_unit || 'g'}` : '');
          if (name) return { name, brand, size, source: 'openproductsfacts' };
        }
      }
      return null;
    })(),

    // Fuente D: Open Beauty Facts (Cuidado personal, champús, jabones)
    (async () => {
      const res = await fetchWithTimeout(`https://world.openbeautyfacts.org/api/v0/product/${cleanCode}.json`, {
        headers: { 'User-Agent': 'supermerca2 - Chile - Mobile/1.0' }
      });
      if (res && res.ok) {
        const json = await res.json();
        if (json.status === 1 && json.product) {
          const name = json.product.product_name_es || json.product.product_name || '';
          const brand = json.product.brands || '';
          const size = json.product.quantity
            || (json.product.product_quantity ? `${json.product.product_quantity} ${json.product.product_quantity_unit || 'g'}` : '');
          if (name) return { name, brand, size, source: 'openbeautyfacts' };
        }
      }
      return null;
    })(),

    // Fuente E: UPCitemdb (Catálogo general de códigos de barras)
    (async () => {
      const res = await fetchWithTimeout(`https://api.upcitemdb.com/prod/trial/lookup?upc=${cleanCode}`);
      if (res && res.ok) {
        const json = await res.json();
        if (json.items && json.items.length > 0) {
          const item = json.items[0];
          const name = item.title || '';
          const brand = item.brand || '';
          if (name) return { name, brand, size: [item.size, item.weight].filter(Boolean).join(' '), source: 'upcitemdb' };
        }
      }
      return null;
    })()
  ];

  const results = await Promise.allSettled(promises);

  const found = results
    .filter((r) => r.status === 'fulfilled' && r.value && r.value.name)
    .map((r) => r.value);
  if (found.length === 0) return { name: '', brand: '', size: '', isSaved: false };

  // Nombre y marca de la primera fuente (en orden de confianza). El tamaño (36 g, 1 L…)
  // se toma de cualquier fuente que lo traiga: en su campo de cantidad o dentro de su nombre.
  const primary = found[0];
  const sizeHints = found.flatMap((f) => [f.size, f.name]);
  const name = nameWithSize(primary.name.trim(), ...sizeHints);
  return {
    name,
    brand: (primary.brand || found.find((f) => f.brand)?.brand || '').trim(),
    size: formatSize(name),
    isSaved: false
  };
}

export default lookupProductBarcode;
