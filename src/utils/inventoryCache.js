import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';

const cache = {
  products: null,
  inventory_casa: null,
  inventory_campo: null,
  subscribers: {
    products: new Set(),
    inventory_casa: new Set(),
    inventory_campo: new Set(),
  },
  unsubscribers: {},
};

/**
 * Pre-procesa un elemento para que las búsquedas y ordenamientos sean instantáneos
 */
export const preprocessItem = (id, data) => {
  let expTime = Infinity;
  if (data.expirationDate) {
    const parts = data.expirationDate.split(/[-/]/);
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y = parseInt(parts[2], 10);
      const time = new Date(y, m, d).getTime();
      if (!isNaN(time)) expTime = time;
    }
  }

  const name = (data.name || '').trim();
  const brand = (data.brand || '').trim();

  return {
    id,
    ...data,
    name,
    brand,
    _searchKey: `${name} ${brand}`.toLowerCase(),
    _expTime: expTime,
  };
};

/**
 * Asegura que exista un listener activo en Firestore para la colección dada
 */
const ensureListener = (collectionKey) => {
  if (cache.unsubscribers[collectionKey]) return;

  if (!cache.subscribers[collectionKey]) {
    cache.subscribers[collectionKey] = new Set();
  }

  try {
    const colRef = collection(db, collectionKey);
    cache.unsubscribers[collectionKey] = onSnapshot(
      colRef,
      (snapshot) => {
        const items = [];
        snapshot.forEach((doc) => {
          items.push(preprocessItem(doc.id, doc.data()));
        });
        cache[collectionKey] = items;
        
        // Notificar a todos los componentes que están escuchando
        cache.subscribers[collectionKey].forEach((cb) => {
          try {
            cb(items);
          } catch (e) {
            console.error(`[inventoryCache] Error notificando a suscriptor de ${collectionKey}:`, e);
          }
        });
      },
      (err) => {
        console.warn(`[inventoryCache] Error en onSnapshot de ${collectionKey}:`, err);
      }
    );
  } catch (err) {
    console.error(`[inventoryCache] Error creando listener para ${collectionKey}:`, err);
  }
};

/**
 * Obtiene los datos actualmente cacheados de forma síncrona (0ms)
 */
export const getCachedData = (collectionKey) => {
  return cache[collectionKey] || null;
};

/**
 * Suscribe un componente a los datos de una colección.
 * Si ya hay datos en caché, se entregan de inmediato de forma síncrona.
 */
export const subscribeToCollection = (collectionKey, callback) => {
  if (!cache.subscribers[collectionKey]) {
    cache.subscribers[collectionKey] = new Set();
  }

  // 1. Si ya existen datos en caché, entregarlos de inmediato
  if (cache[collectionKey]) {
    callback(cache[collectionKey]);
  }

  // 2. Registrar el callback
  cache.subscribers[collectionKey].add(callback);

  // 3. Activar listener si aún no existe
  ensureListener(collectionKey);

  // 4. Retornar función de limpieza
  return () => {
    if (cache.subscribers[collectionKey]) {
      cache.subscribers[collectionKey].delete(callback);
    }
  };
};

/**
 * Pre-carga en segundo plano las colecciones más utilizadas al abrir la app
 */
export const preloadInventoryCache = () => {
  ensureListener('products');
  ensureListener('inventory_casa');
  ensureListener('inventory_campo');
};

/**
 * Cierra todos los listeners y borra el caché (usar al cerrar sesión),
 * para que otro usuario no vea datos del anterior ni queden listeners sin permiso.
 */
export const resetInventoryCache = () => {
  Object.values(cache.unsubscribers).forEach((unsub) => {
    try {
      unsub && unsub();
    } catch (e) {
      // ignorar
    }
  });
  cache.unsubscribers = {};
  cache.products = null;
  cache.inventory_casa = null;
  cache.inventory_campo = null;
};

export default {
  getCachedData,
  subscribeToCollection,
  preloadInventoryCache,
  preprocessItem,
  resetInventoryCache,
};
