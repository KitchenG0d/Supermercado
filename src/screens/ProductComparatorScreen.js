import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  ActivityIndicator,
  Alert,
  TextInput,
  Linking,
  Keyboard,
  FlatList,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  collection,
  query,
  where,
  getDocs,
  increment,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { STORES, searchStore, buildStoreQuery } from '../services/multiStoreService';
import { lookupProductBarcode } from '../services/productLookupService';
import { subscribeToCollection, getCachedData } from '../utils/inventoryCache';
import { formatCLP, unitPrice, parseSize, timeAgo, isBarcode, nameWithSize } from '../utils/priceUtils';
import ScannerModal from '../components/ScannerModal';
import { COLORS } from '../theme/theme';

const CACHE_HOURS = 48;

const MATCH_STYLES = {
  confirmada: { label: 'Confirmado por ti', color: COLORS.emerald, icon: 'shield-checkmark' },
  alta: { label: 'Mismo producto', color: COLORS.emerald, icon: 'checkmark-circle' },
  media: { label: 'Parecido · revisa', color: COLORS.amber, icon: 'help-circle' },
  baja: { label: 'Puede ser otro producto', color: COLORS.rose, icon: 'alert-circle' },
};

const emptyEntry = () => ({ status: 'idle', item: null, candidates: [], error: null });
const emptyResults = () => Object.fromEntries(STORES.map((s) => [s.id, emptyEntry()]));
const toDate = (v) => (v?.toDate ? v.toDate() : v ? new Date(v) : null);

/** Datos de OpenFoodFacts: foto, tamaño y nutrición reales (nunca estimados) */
async function fetchOpenFoodFacts(barcode) {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json`, {
      headers: { 'User-Agent': 'supermerca2 - Chile - Mobile/1.0' },
      signal: controller.signal,
    });
    clearTimeout(t);
    const json = await res.json();
    if (json?.status !== 1 || !json.product) return null;
    const p = json.product;
    const n = p.nutriments || {};
    const calories = Math.round(n['energy-kcal_100g'] ?? 0);
    return {
      name: p.product_name_es || p.product_name || '',
      brand: p.brands || '',
      photoUrl: p.image_front_url || p.image_url || '',
      quantity: p.quantity || '',
      nutrition: calories
        ? {
            calories,
            proteins: Number((n.proteins_100g ?? 0).toFixed(1)),
            fat: Number((n.fat_100g ?? 0).toFixed(1)),
            carbs: Number((n.carbohydrates_100g ?? 0).toFixed(1)),
            source: 'openfoodfacts',
          }
        : null,
    };
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Fila de cada supermercado
// ---------------------------------------------------------------------------
function StoreRow({ store, entry, isBest, bestLabel, diffLabel, onOpen, onOptions, onRetry }) {
  const { status, item, candidates, error } = entry;

  if (status === 'loading' || status === 'idle') {
    return (
      <View style={styles.storeRow}>
        <View style={[styles.storeLogo, { backgroundColor: store.color }]}>
          <Text style={styles.storeLogoText}>{store.logoLetter}</Text>
        </View>
        <View style={styles.storeBody}>
          <Text style={styles.storeName}>{store.name}</Text>
          <View style={[styles.skeleton, { width: '80%' }]} />
          <View style={[styles.skeleton, { width: '45%' }]} />
        </View>
        {status === 'loading' ? <ActivityIndicator size="small" color={store.color} /> : null}
      </View>
    );
  }

  if (!item) {
    return (
      <View style={[styles.storeRow, styles.storeRowMuted]}>
        <View style={[styles.storeLogo, { backgroundColor: COLORS.borderLight }]}>
          <Text style={styles.storeLogoText}>{store.logoLetter}</Text>
        </View>
        <View style={styles.storeBody}>
          <Text style={[styles.storeName, { color: COLORS.textSecondary }]}>{store.name}</Text>
          <Text style={styles.storeMuted}>{error || 'No encontrado en esta tienda'}</Text>
        </View>
        <TouchableOpacity style={styles.retryBtn} onPress={onRetry} hitSlop={8}>
          <Ionicons name="refresh" size={16} color={COLORS.sky} />
        </TouchableOpacity>
      </View>
    );
  }

  const match = MATCH_STYLES[item.match] || MATCH_STYLES.media;
  const unit = unitPrice(item.price, item.productTitle);
  const optionsCount = candidates?.length || 0;

  return (
    <View style={[styles.storeRow, isBest && styles.storeRowBest]}>
      <View style={[styles.storeLogo, { backgroundColor: store.color }]}>
        <Text style={styles.storeLogoText}>{store.logoLetter}</Text>
      </View>

      <View style={styles.storeBody}>
        <View style={styles.storeTitleRow}>
          <Text style={styles.storeName}>{store.name}</Text>
          {isBest ? (
            <View style={styles.bestTag}>
              <Text style={styles.bestTagText}>{bestLabel}</Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.storeProductTitle} numberOfLines={2}>
          {item.productTitle || 'Producto sin nombre'}
        </Text>

        <View style={styles.matchRow}>
          <Ionicons name={match.icon} size={13} color={match.color} style={{ marginRight: 4 }} />
          <Text style={[styles.matchText, { color: match.color }]}>{match.label}</Text>
          {unit ? <Text style={styles.unitText}> · {unit.label}</Text> : null}
        </View>

        <View style={styles.storeActions}>
          <TouchableOpacity style={styles.linkBtn} onPress={onOpen} hitSlop={6}>
            <Ionicons name="open-outline" size={13} color={COLORS.sky} style={{ marginRight: 4 }} />
            <Text style={styles.linkText}>Ver en tienda</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={onOptions} hitSlop={6}>
            <Ionicons name="swap-horizontal" size={13} color={COLORS.sky} style={{ marginRight: 4 }} />
            <Text style={styles.linkText}>
              {optionsCount > 1 ? `Otras opciones (${optionsCount - 1})` : '¿No es este? Corregir'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.priceCol}>
        <Text style={[styles.storePrice, isBest && { color: COLORS.emerald }]}>{formatCLP(item.price)}</Text>
        {diffLabel ? <Text style={styles.diffText}>{diffLabel}</Text> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Pantalla
// ---------------------------------------------------------------------------
export default function ProductComparatorScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();

  const [input, setInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [phase, setPhase] = useState('empty'); // 'empty' | 'identifying' | 'ready'
  const [product, setProduct] = useState(null);
  const [results, setResults] = useState(emptyResults);
  const [lastChecked, setLastChecked] = useState(null);
  const [fromCache, setFromCache] = useState(false);
  const [catalog, setCatalog] = useState(getCachedData('products') || []);

  // Selector de alternativas por tienda
  const [optionsStore, setOptionsStore] = useState(null);

  // Guardar en despensa / lista
  const [saveModalVisible, setSaveModalVisible] = useState(false);
  const [saveLocation, setSaveLocation] = useState('casa');
  const [saveQuantity, setSaveQuantity] = useState(1);
  const [isSaving, setIsSaving] = useState(false);

  const searchIdRef = useRef(0);
  const inputRef = useRef(null);
  const resultsRef = useRef(results);
  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  useEffect(() => subscribeToCollection('products', setCatalog), []);

  // Búsquedas recientes: productos con precios reales ya consultados
  const recent = useMemo(
    () =>
      catalog
        .filter((p) => Array.isArray(p.realStores) && p.realStores.length > 0)
        .map((p) => {
          const best = [...p.realStores].sort((a, b) => a.price - b.price)[0];
          return { id: p.id, name: p.name, best, checked: toDate(p.lastRealPriceCheck) };
        })
        .sort((a, b) => (b.checked?.getTime() || 0) - (a.checked?.getTime() || 0))
        .slice(0, 8),
    [catalog]
  );

  // -------------------------------------------------------------------------
  // Búsqueda
  // -------------------------------------------------------------------------
  const setEntry = (token, storeId, entry) => {
    if (token !== searchIdRef.current) return;
    setResults((prev) => ({ ...prev, [storeId]: entry }));
  };

  // Correcciones del usuario por código de barras: { lider: { title, url } | { none: true }, ... }
  const linksRef = useRef({});

  const saveLink = async (storeId, link) => {
    if (!product?.barcode) return; // solo se recuerdan para productos con código
    linksRef.current = { ...linksRef.current, [storeId]: link };
    try {
      await setDoc(
        doc(db, 'products', product.barcode),
        { storeLinks: { [storeId]: { ...link, confirmedAt: new Date().toISOString() } } },
        { merge: true }
      );
    } catch (e) {
      console.log('[comparador] No se pudo guardar la corrección:', e);
    }
  };

  const runStore = async (storeId, prod, token, { ignoreLink = false } = {}) => {
    const link = prod?.barcode && !ignoreLink ? linksRef.current[storeId] : null;
    if (link?.none) {
      // Marcado por el usuario como "no está en esta tienda": no se gasta Apify
      const entry = { ...emptyEntry(), status: 'done', error: 'Marcaste que no está en esta tienda', excluded: true };
      setEntry(token, storeId, entry);
      return entry;
    }
    setEntry(token, storeId, { ...emptyEntry(), status: 'loading' });
    const res = await searchStore(storeId, buildStoreQuery(storeId, prod, link));
    const entry = {
      status: res.error ? 'error' : 'done',
      item: res.item,
      candidates: res.candidates,
      error: res.error,
    };
    setEntry(token, storeId, entry);
    return entry;
  };

  const persistResults = async (prod, finalResults) => {
    if (!prod?.barcode) return; // las búsquedas por nombre no se guardan en el catálogo
    const realStores = STORES.map((s) => finalResults[s.id]?.item).filter(Boolean);
    const data = { realStores, lastRealPriceCheck: serverTimestamp() };
    if (!prod.inCatalog) {
      Object.assign(data, {
        name: prod.name,
        brand: prod.brand || '',
        photoUrl: prod.photoUrl || '',
        quantity: prod.sizeLabel || '',
        ...(prod.nutrition ? { nutrition: prod.nutrition } : {}),
      });
    }
    try {
      await setDoc(doc(db, 'products', prod.barcode), data, { merge: true });
    } catch (e) {
      console.log('[comparador] No se pudo guardar el resultado:', e);
    }
  };

  const identifyBarcode = async (barcode) => {
    let cached = null;
    try {
      const snap = await getDoc(doc(db, 'products', barcode));
      if (snap.exists()) cached = snap.data();
    } catch (e) {
      console.log('[comparador] Error leyendo catálogo:', e);
    }

    if (cached?.name) {
      const nutrition = cached.nutrition && !cached.nutrition.isEstimate && cached.nutrition.calories ? cached.nutrition : null;
      return {
        cached,
        product: {
          barcode,
          name: nameWithSize(cached.name, cached.quantity !== '1L' ? cached.quantity : ''),
          brand: cached.brand || '',
          photoUrl: cached.photoUrl || '',
          sizeLabel: cached.quantity && cached.quantity !== '1L' ? cached.quantity : parseSize(cached.name)?.label || '',
          nutrition,
          inCatalog: true,
        },
      };
    }

    const [lookup, off] = await Promise.all([lookupProductBarcode(barcode), fetchOpenFoodFacts(barcode)]);
    // El tamaño (36 g, 1 L…) va en el nombre: ayuda a encontrar el envase correcto en las tiendas
    const name = nameWithSize(lookup?.name || off?.name || '', off?.quantity);
    return {
      cached,
      product: {
        barcode,
        name,
        brand: lookup?.brand || off?.brand || '',
        photoUrl: off?.photoUrl || '',
        sizeLabel: off?.quantity || parseSize(name)?.label || '',
        nutrition: off?.nutrition || null,
        inCatalog: false,
      },
    };
  };

  const runSearch = useCallback(async ({ barcode, text, force = false }) => {
    const token = ++searchIdRef.current;
    Keyboard.dismiss();
    setResults(emptyResults());
    setLastChecked(null);
    setFromCache(false);

    // ---- Búsqueda por nombre ----
    if (!barcode) {
      linksRef.current = {};
      const prod = { barcode: null, name: text.trim(), brand: '', photoUrl: '', sizeLabel: parseSize(text)?.label || '' };
      setProduct(prod);
      setPhase('ready');
      await Promise.all(STORES.map((s) => runStore(s.id, prod, token)));
      if (token === searchIdRef.current) setLastChecked(new Date());
      return;
    }

    // ---- Búsqueda por código de barras ----
    setProduct({ barcode, name: '', brand: '' });
    setPhase('identifying');
    const { product: prod, cached } = await identifyBarcode(barcode);
    if (token !== searchIdRef.current) return;
    linksRef.current = cached?.storeLinks || {};
    setProduct(prod);
    setPhase('ready');

    // Ahorro de saldo Apify: usar precios guardados si tienen menos de 48 h
    const checkedAt = toDate(cached?.lastRealPriceCheck);
    const fresh = checkedAt && Date.now() - checkedAt.getTime() < CACHE_HOURS * 3600 * 1000;
    if (!force && fresh && Array.isArray(cached?.realStores)) {
      const r = {};
      STORES.forEach((s) => {
        const item = cached.realStores.find((it) => it.id === s.id) || null;
        const none = linksRef.current[s.id]?.none;
        r[s.id] = { status: 'done', item: none ? null : item, candidates: [], error: none ? 'Marcaste que no está en esta tienda' : null, excluded: !!none };
      });
      setResults(r);
      setLastChecked(checkedAt);
      setFromCache(true);
      return;
    }

    const final = {};
    let queryProd = prod;

    // Sin nombre conocido: primero Unimarc por código, y con ese nombre se busca en las demás
    if (!prod.name) {
      final.unimarc = await runStore('unimarc', prod, token);
      if (token !== searchIdRef.current) return;
      const it = final.unimarc.item;
      queryProd = it
        ? { ...prod, name: it.productTitle, brand: prod.brand || it.brand, photoUrl: prod.photoUrl || it.photoUrl, sizeLabel: prod.sizeLabel || parseSize(it.productTitle)?.label || '' }
        : { ...prod, name: '' };
      setProduct({ ...queryProd, name: queryProd.name || `Producto ${barcode}` });
    }

    const pending = STORES.filter((s) => !final[s.id]).map((s) => s.id);
    const entries = await Promise.all(pending.map((id) => runStore(id, queryProd, token)));
    pending.forEach((id, i) => {
      final[id] = entries[i];
    });
    if (token !== searchIdRef.current) return;

    setLastChecked(new Date());
    if (queryProd.name) persistResults(queryProd, final);
  }, []);

  const submitInput = () => {
    const value = input.trim();
    if (!value) return;
    if (isBarcode(value)) runSearch({ barcode: value });
    else if (value.length >= 3) runSearch({ text: value });
    else Alert.alert('Búsqueda muy corta', 'Escribe al menos 3 letras o un código de barras.');
  };

  const refresh = () => {
    if (!product) return;
    if (product.barcode) runSearch({ barcode: product.barcode, force: true });
    else runSearch({ text: product.name, force: true });
  };

  const retryStore = async (storeId) => {
    const token = searchIdRef.current;
    const wasExcluded = !!resultsRef.current[storeId]?.excluded;
    if (wasExcluded) {
      // Volver a buscar = el usuario quiere revisar de nuevo: se olvida el "no está aquí"
      linksRef.current = { ...linksRef.current, [storeId]: undefined };
      if (product?.barcode) {
        setDoc(doc(db, 'products', product.barcode), { storeLinks: { [storeId]: deleteField() } }, { merge: true }).catch(() => {});
      }
    }
    const entry = await runStore(storeId, product, token, { ignoreLink: wasExcluded });
    if (token === searchIdRef.current && product?.barcode && product.name) {
      persistResults(product, { ...resultsRef.current, [storeId]: entry });
    }
  };

  const openOptions = async (storeId) => {
    const entry = results[storeId];
    if (!entry.candidates || entry.candidates.length === 0) {
      // Los resultados guardados no traen alternativas: consultar de nuevo esa tienda
      const token = searchIdRef.current;
      const fresh = await runStore(storeId, product, token);
      if (token !== searchIdRef.current || !fresh.candidates.length) return;
    }
    setOptionsStore(storeId);
  };

  const pickCandidate = (storeId, cand) => {
    const chosen = { ...cand, match: 'confirmada', matchScore: 1.01 };
    const next = { ...resultsRef.current, [storeId]: { ...resultsRef.current[storeId], item: chosen, excluded: false } };
    setResults(next);
    setOptionsStore(null);
    saveLink(storeId, { title: cand.productTitle, url: cand.url || '' });
    if (product?.barcode && product.name) persistResults(product, next);
  };

  // Abrir automáticamente según cómo se llegó a la pantalla
  useEffect(() => {
    const p = route?.params || {};
    if (p.barcode) runSearch({ barcode: String(p.barcode) });
    else if (p.query) {
      setInput(p.query);
      runSearch({ text: p.query });
    } else if (p.focusSearch) {
      setTimeout(() => inputRef.current?.focus(), 350);
    } else setScanning(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // -------------------------------------------------------------------------
  // Resumen: mejor precio (por envase o por litro/kg si los tamaños difieren)
  // -------------------------------------------------------------------------
  const summary = useMemo(() => {
    const found = STORES.map((s) => (results[s.id]?.item ? { ...results[s.id].item, store: s } : null)).filter(Boolean);
    const reliable = found.filter((f) => f.match !== 'baja');
    const pool = (reliable.length ? reliable : found).map((f) => ({ ...f, unit: unitPrice(f.price, f.productTitle) }));

    const sizes = new Set(pool.map((f) => parseSize(f.productTitle)?.base).filter(Boolean));
    const kinds = new Set(pool.map((f) => f.unit?.kind));
    const byUnit = pool.length >= 2 && pool.every((f) => f.unit) && kinds.size === 1 && sizes.size > 1;

    const metric = (f) => (byUnit ? f.unit.value : f.price);
    const sorted = [...pool].sort((a, b) => metric(a) - metric(b));
    const best = sorted[0] || null;
    const worst = sorted.length > 1 ? sorted[sorted.length - 1] : null;
    const savings = best && worst ? metric(worst) - metric(best) : 0;

    const loading = STORES.some((s) => ['loading', 'idle'].includes(results[s.id]?.status));
    return { found, pool, best, worst, savings, byUnit, metric, loading };
  }, [results]);

  const diffLabelFor = (item) => {
    if (!summary.best || item.id === summary.best.id) return null;
    const inPool = summary.pool.find((p) => p.id === item.id);
    if (!inPool) return null;
    const diff = summary.metric(inPool) - summary.metric(summary.best);
    if (diff <= 0) return 'Mismo precio';
    return summary.byUnit ? `+${formatCLP(diff)}/${inPool.unit.kind === 'volume' ? 'L' : 'kg'}` : `+${formatCLP(diff)}`;
  };

  // -------------------------------------------------------------------------
  // Guardar en despensa / Por Comprar (sin duplicar)
  // -------------------------------------------------------------------------
  const handleSave = async () => {
    if (!product?.name) return;
    setIsSaving(true);
    const best = summary.best;
    try {
      if (saveLocation === 'wishlist') {
        const existing = await getDocs(query(collection(db, 'wishlist'), where('productName', '==', product.name)));
        if (existing.empty) {
          await addDoc(collection(db, 'wishlist'), {
            productName: product.name,
            comment: best ? `Más barato: ${formatCLP(best.price)} en ${best.store.name}` : '',
            addedAt: serverTimestamp(),
          });
        }
      } else {
        const collectionName = `inventory_${saveLocation}`;
        const today = new Date();
        const dateStr = `${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;

        let mergedInto = null;
        if (product.barcode) {
          const same = await getDocs(query(collection(db, collectionName), where('barcode', '==', String(product.barcode))));
          mergedInto = same.docs.find((d) => !(d.data().expirationDate || '').trim()) || null;
        }
        if (mergedInto) {
          await updateDoc(mergedInto.ref, { quantity: increment(saveQuantity), updatedAt: new Date().toISOString() });
        } else {
          await addDoc(collection(db, collectionName), {
            name: product.name,
            barcode: product.barcode || '',
            brand: product.brand || '',
            price: best?.price || 0,
            photoUrl: product.photoUrl || '',
            quantity: saveQuantity,
            addedDate: dateStr,
            expirationDate: '',
          });
        }
      }
      setSaveModalVisible(false);
      const where_ = saveLocation === 'casa' ? 'Inventario Casa' : saveLocation === 'campo' ? 'Inventario Campo' : 'Por Comprar';
      Alert.alert('Guardado', `"${product.name}" quedó en ${where_}.`);
    } catch (e) {
      console.error('Error guardando:', e);
      Alert.alert('Error', 'No se pudo guardar. Revisa tu conexión.');
    } finally {
      setIsSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  const bestLabel = summary.byUnit ? 'MEJOR POR LITRO/KG' : 'MÁS BARATO';
  const optionsEntry = optionsStore ? results[optionsStore] : null;
  const optionsStoreMeta = STORES.find((s) => s.id === optionsStore);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />

      <ScannerModal
        visible={scanning}
        onClose={() => setScanning(false)}
        onBarcodeScanned={({ data }) => {
          setScanning(false);
          setInput(data);
          runSearch({ barcode: data });
        }}
        hint="Escanea el código del producto en la góndola"
      />

      {/* Barra superior */}
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Comparar precios</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Buscador: nombre o código */}
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} style={{ marginRight: 8 }} />
          <TextInput
            ref={inputRef}
            style={styles.searchInput}
            placeholder="Nombre del producto o código"
            placeholderTextColor={COLORS.textMuted}
            value={input}
            onChangeText={setInput}
            onSubmitEditing={submitInput}
            returnKeyType="search"
            autoCorrect={false}
          />
          {input.length > 0 ? (
            <TouchableOpacity onPress={() => setInput('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity style={styles.scanBtn} onPress={() => setScanning(true)} activeOpacity={0.85}>
          <Ionicons name="barcode-outline" size={22} color={COLORS.textDark} />
        </TouchableOpacity>
      </View>

      {phase === 'empty' && (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 30 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <View style={styles.introCard}>
            <View style={styles.introIcon}>
              <Ionicons name="pricetags-outline" size={30} color={COLORS.cyan} />
            </View>
            <Text style={styles.introTitle}>¿Dónde está más barato?</Text>
            <Text style={styles.introText}>
              Escanea un producto o escribe su nombre. Buscamos el mismo producto en Unimarc y Líder y te
              mostramos dónde conviene, también por litro o kilo.
            </Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => setScanning(true)} activeOpacity={0.85}>
              <Ionicons name="camera" size={20} color={COLORS.textDark} style={{ marginRight: 8 }} />
              <Text style={styles.primaryBtnText}>Escanear producto</Text>
            </TouchableOpacity>
          </View>

          {recent.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Consultados recientemente</Text>
              {recent.map((r) => (
                <TouchableOpacity
                  key={r.id}
                  style={styles.recentRow}
                  onPress={() => {
                    setInput(r.id);
                    runSearch({ barcode: r.id });
                  }}
                  activeOpacity={0.8}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.recentName} numberOfLines={1}>{r.name}</Text>
                    <Text style={styles.recentMeta}>
                      {r.best ? `${formatCLP(r.best.price)} en ${r.best.name}` : 'Sin precios'}
                      {r.checked ? ` · ${timeAgo(r.checked)}` : ''}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
                </TouchableOpacity>
              ))}
            </>
          )}
        </ScrollView>
      )}

      {phase === 'identifying' && (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.cyan} />
          <Text style={styles.centerTitle}>Identificando producto…</Text>
          <Text style={styles.centerText}>Código {product?.barcode}</Text>
        </View>
      )}

      {phase === 'ready' && product && (
        <View style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 110 + insets.bottom }]} keyboardShouldPersistTaps="handled">
            {/* Ficha del producto */}
            <View style={styles.productCard}>
              <View style={styles.productImageBox}>
                {product.photoUrl ? (
                  <Image source={{ uri: product.photoUrl }} style={styles.productImage} resizeMode="contain" />
                ) : (
                  <Ionicons name="cube-outline" size={34} color={COLORS.textMuted} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.productName} numberOfLines={3}>{product.name || 'Producto'}</Text>
                {product.brand ? <Text style={styles.productBrand}>{product.brand}</Text> : null}
                <View style={styles.chipsRow}>
                  {product.sizeLabel ? (
                    <View style={styles.chip}><Text style={styles.chipText}>{product.sizeLabel}</Text></View>
                  ) : null}
                  {product.barcode ? (
                    <View style={styles.chip}>
                      <Ionicons name="barcode-outline" size={11} color={COLORS.textSecondary} style={{ marginRight: 3 }} />
                      <Text style={styles.chipText}>{product.barcode}</Text>
                    </View>
                  ) : (
                    <View style={styles.chip}><Text style={styles.chipText}>Búsqueda por nombre</Text></View>
                  )}
                </View>
              </View>
            </View>

            {/* Resumen */}
            {summary.best && summary.pool.length >= 2 ? (
              <View style={styles.summaryCard}>
                <Ionicons name="trending-down" size={22} color={COLORS.emerald} style={{ marginRight: 10 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryTitle}>
                    Conviene {summary.best.store.name}
                    {summary.byUnit ? ` (${summary.best.unit.label})` : ` (${formatCLP(summary.best.price)})`}
                  </Text>
                  {summary.savings > 0 ? (
                    <Text style={styles.summaryText}>
                      Ahorras {formatCLP(summary.savings)}
                      {summary.byUnit ? ` por ${summary.best.unit.kind === 'volume' ? 'litro' : 'kilo'}` : ''} frente a{' '}
                      {summary.worst.store.name}
                      {summary.byUnit ? '. Los envases son de distinto tamaño.' : '.'}
                    </Text>
                  ) : (
                    <Text style={styles.summaryText}>Mismo precio en las tiendas encontradas.</Text>
                  )}
                </View>
              </View>
            ) : !summary.loading && summary.found.length === 1 ? (
              <View style={[styles.summaryCard, styles.summaryNeutral]}>
                <Ionicons name="information-circle" size={22} color={COLORS.sky} style={{ marginRight: 10 }} />
                <Text style={[styles.summaryText, { flex: 1 }]}>
                  Solo lo encontramos en {summary.found[0].store.name}. Prueba corregir el nombre si crees que está en otras tiendas.
                </Text>
              </View>
            ) : !summary.loading && summary.found.length === 0 ? (
              <View style={[styles.summaryCard, styles.summaryWarn]}>
                <Ionicons name="search" size={22} color={COLORS.amber} style={{ marginRight: 10 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryTitle}>No lo encontramos en ninguna tienda</Text>
                  <Text style={styles.summaryText}>Prueba con un nombre más simple, por ejemplo "leche entera colun 1 L".</Text>
                </View>
              </View>
            ) : null}

            {/* Tiendas */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Precios en góndola online</Text>
              <TouchableOpacity style={styles.refreshTag} onPress={refresh} disabled={summary.loading} hitSlop={6}>
                <Ionicons name="refresh" size={13} color={COLORS.sky} style={{ marginRight: 4 }} />
                <Text style={styles.refreshText}>
                  {summary.loading ? 'Consultando…' : lastChecked ? `${fromCache ? 'Guardado ' : ''}${timeAgo(lastChecked)}` : 'Actualizar'}
                </Text>
              </TouchableOpacity>
            </View>

            {STORES.map((store) => {
              const entry = results[store.id];
              const isBest = !!summary.best && summary.best.id === store.id && summary.pool.length >= 2;
              return (
                <StoreRow
                  key={store.id}
                  store={store}
                  entry={entry}
                  isBest={isBest}
                  bestLabel={bestLabel}
                  diffLabel={entry.item ? diffLabelFor(entry.item) : null}
                  onOpen={() => Linking.openURL(entry.item?.url || store.home).catch(() => {})}
                  onOptions={() => openOptions(store.id)}
                  onRetry={() => retryStore(store.id)}
                />
              );
            })}

            <Text style={styles.disclaimer}>
              Precios de las tiendas online; en sala pueden variar. "Puede ser otro producto" indica que el buscador de la
              tienda devolvió algo distinto: corrígelo con "¿No es este?".
            </Text>

            {/* Nutrición (solo datos reales) */}
            {product.nutrition ? (
              <View style={styles.nutritionCard}>
                <Text style={styles.sectionTitle}>Nutrición por 100 g</Text>
                <View style={styles.nutritionRow}>
                  {[
                    ['Energía', `${product.nutrition.calories} kcal`],
                    ['Proteínas', `${product.nutrition.proteins} g`],
                    ['Grasas', `${product.nutrition.fat} g`],
                    ['Carbohidratos', `${product.nutrition.carbs} g`],
                  ].map(([label, value]) => (
                    <View key={label} style={styles.nutritionItem}>
                      <Text style={styles.nutritionValue}>{value}</Text>
                      <Text style={styles.nutritionLabel}>{label}</Text>
                    </View>
                  ))}
                </View>
                <Text style={styles.nutritionSource}>Fuente: OpenFoodFacts</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Acción inferior */}
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => {
                setSaveQuantity(1);
                setSaveModalVisible(true);
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="bookmark" size={19} color={COLORS.textDark} style={{ marginRight: 8 }} />
              <Text style={styles.primaryBtnText}>Guardar en despensa o lista</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Selector de alternativas de una tienda */}
      <Modal visible={!!optionsStore} transparent animationType="slide" onRequestClose={() => setOptionsStore(null)}>
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Opciones en {optionsStoreMeta?.name}</Text>
              <TouchableOpacity onPress={() => setOptionsStore(null)} hitSlop={8}>
                <Ionicons name="close" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.sheetSubtitle}>Elige el producto que corresponde a "{product?.name}"</Text>
            <FlatList
              data={optionsEntry?.candidates || []}
              keyExtractor={(c, i) => `${c.productTitle}_${c.price}_${i}`}
              style={{ maxHeight: 420 }}
              renderItem={({ item: c }) => {
                const m = MATCH_STYLES[c.match] || MATCH_STYLES.media;
                const selected = optionsEntry?.item && c.productTitle === optionsEntry.item.productTitle && c.price === optionsEntry.item.price;
                const u = unitPrice(c.price, c.productTitle);
                return (
                  <TouchableOpacity
                    style={[styles.optionRow, selected && styles.optionRowSelected]}
                    onPress={() => pickCandidate(optionsStore, c)}
                    activeOpacity={0.8}
                  >
                    {c.photoUrl ? <Image source={{ uri: c.photoUrl }} style={styles.optionImage} resizeMode="contain" /> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.optionTitle} numberOfLines={2}>{c.productTitle}</Text>
                      <Text style={[styles.matchText, { color: m.color }]}>
                        {m.label}
                        {u ? <Text style={styles.unitText}> · {u.label}</Text> : null}
                      </Text>
                    </View>
                    <Text style={styles.optionPrice}>{formatCLP(c.price)}</Text>
                  </TouchableOpacity>
                );
              }}
            />
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => {
                const id = optionsStore;
                const next = {
                  ...resultsRef.current,
                  [id]: { ...resultsRef.current[id], item: null, error: 'Marcaste que no está en esta tienda', excluded: true },
                };
                setResults(next);
                setOptionsStore(null);
                saveLink(id, { none: true });
                if (product?.barcode && product.name) persistResults(product, next);
              }}
            >
              <Text style={styles.secondaryBtnText}>Ninguno corresponde (no está en esta tienda)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Guardar */}
      <Modal visible={saveModalVisible} transparent animationType="fade" onRequestClose={() => setSaveModalVisible(false)}>
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Guardar producto</Text>
              <TouchableOpacity onPress={() => setSaveModalVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.sheetSubtitle} numberOfLines={2}>{product?.name}</Text>

            <View style={styles.locationRow}>
              {[
                { id: 'casa', label: 'Casa', icon: 'home', color: COLORS.emerald },
                { id: 'campo', label: 'Campo', icon: 'leaf', color: COLORS.amber },
                { id: 'wishlist', label: 'Por Comprar', icon: 'checkbox', color: COLORS.cyan },
              ].map((opt) => {
                const active = saveLocation === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.locationBtn, active && { borderColor: opt.color, backgroundColor: opt.color + '1a' }]}
                    onPress={() => setSaveLocation(opt.id)}
                  >
                    <Ionicons name={opt.icon} size={20} color={active ? opt.color : COLORS.textMuted} />
                    <Text style={[styles.locationText, active && { color: opt.color }]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {saveLocation !== 'wishlist' && (
              <View style={styles.qtyRow}>
                <Text style={styles.qtyLabel}>Unidades</Text>
                <View style={styles.qtyStepper}>
                  <TouchableOpacity style={styles.qtyBtn} onPress={() => setSaveQuantity((q) => Math.max(1, q - 1))}>
                    <Ionicons name="remove" size={18} color={COLORS.text} />
                  </TouchableOpacity>
                  <Text style={styles.qtyValue}>{saveQuantity}</Text>
                  <TouchableOpacity style={styles.qtyBtn} onPress={() => setSaveQuantity((q) => q + 1)}>
                    <Ionicons name="add" size={18} color={COLORS.text} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <TouchableOpacity style={styles.primaryBtn} onPress={handleSave} disabled={isSaving} activeOpacity={0.85}>
              {isSaving ? <ActivityIndicator color={COLORS.textDark} /> : <Text style={styles.primaryBtnText}>Guardar</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.bgDark },
  content: { paddingHorizontal: 16, paddingTop: 8 },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  topTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800' },

  searchRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10, gap: 10 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 48,
  },
  searchInput: { flex: 1, color: COLORS.text, fontSize: 15 },
  scanBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.cyan,
    justifyContent: 'center',
    alignItems: 'center',
  },

  introCard: {
    backgroundColor: COLORS.bgCard,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.borderHighlight,
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 20,
  },
  introIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: COLORS.cyanGlow,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  introTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', marginBottom: 6 },
  introText: { color: COLORS.textSecondary, fontSize: 13.5, lineHeight: 20, textAlign: 'center', marginBottom: 16 },

  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.cyan,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignSelf: 'stretch',
  },
  primaryBtnText: { color: COLORS.textDark, fontSize: 15.5, fontWeight: '800' },
  secondaryBtn: { alignItems: 'center', paddingVertical: 14 },
  secondaryBtnText: { color: COLORS.rose, fontSize: 13.5, fontWeight: '700' },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, marginBottom: 10 },
  sectionTitle: { color: COLORS.text, fontSize: 15.5, fontWeight: '800', marginBottom: 8 },
  refreshTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(47, 111, 179, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginBottom: 8,
  },
  refreshText: { color: COLORS.sky, fontSize: 12, fontWeight: '700' },

  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgCard,
    borderRadius: 14,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  recentName: { color: COLORS.text, fontSize: 14.5, fontWeight: '700' },
  recentMeta: { color: COLORS.textSecondary, fontSize: 12.5, marginTop: 2 },

  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  centerTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginTop: 14 },
  centerText: { color: COLORS.textSecondary, fontSize: 13, marginTop: 4 },

  productCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.bgCard,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
    gap: 14,
  },
  productImageBox: {
    width: 84,
    height: 84,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  productImage: { width: 78, height: 78 },
  productName: { color: COLORS.text, fontSize: 16, fontWeight: '800', lineHeight: 21 },
  productBrand: { color: COLORS.textSecondary, fontSize: 13, marginTop: 2 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chipText: { color: COLORS.textSecondary, fontSize: 11.5, fontWeight: '600' },

  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.emeraldGlow,
    borderWidth: 1,
    borderColor: COLORS.borderEmerald,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
  },
  summaryNeutral: { backgroundColor: 'rgba(47, 111, 179, 0.08)', borderColor: 'rgba(47, 111, 179, 0.3)' },
  summaryWarn: { backgroundColor: COLORS.amberGlow, borderColor: COLORS.borderAmber },
  summaryTitle: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  summaryText: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2 },

  storeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.bgCard,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  storeRowBest: { borderColor: COLORS.emerald, borderWidth: 1.5 },
  storeRowMuted: { opacity: 0.75, alignItems: 'center' },
  storeLogo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  storeLogoText: { color: COLORS.text, fontSize: 17, fontWeight: '900' },
  storeBody: { flex: 1 },
  storeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  storeName: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  storeProductTitle: { color: COLORS.textSecondary, fontSize: 12.5, marginTop: 3, lineHeight: 17 },
  storeMuted: { color: COLORS.textMuted, fontSize: 12.5, marginTop: 2 },
  bestTag: { backgroundColor: COLORS.emerald, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  bestTagText: { color: COLORS.textDark, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.4 },
  matchRow: { flexDirection: 'row', alignItems: 'center', marginTop: 5, flexWrap: 'wrap' },
  matchText: { fontSize: 12, fontWeight: '700' },
  unitText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  storeActions: { flexDirection: 'row', gap: 14, marginTop: 8, flexWrap: 'wrap' },
  linkBtn: { flexDirection: 'row', alignItems: 'center' },
  linkText: { color: COLORS.sky, fontSize: 12, fontWeight: '700' },
  priceCol: { alignItems: 'flex-end', marginLeft: 8 },
  storePrice: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  diffText: { color: COLORS.rose, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  retryBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(47, 111, 179, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  skeleton: { height: 10, borderRadius: 5, backgroundColor: COLORS.border, marginTop: 7 },

  disclaimer: { color: COLORS.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 2, marginBottom: 16 },

  nutritionCard: {
    backgroundColor: COLORS.bgCard,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  nutritionRow: { flexDirection: 'row', justifyContent: 'space-between' },
  nutritionItem: { alignItems: 'center', flex: 1 },
  nutritionValue: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  nutritionLabel: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
  nutritionSource: { color: COLORS.textMuted, fontSize: 10.5, marginTop: 10, textAlign: 'right' },

  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: COLORS.bgDark,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27, 26, 23, 0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.bgCard,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  sheetSubtitle: { color: COLORS.textSecondary, fontSize: 13, marginTop: 4, marginBottom: 14 },

  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
    backgroundColor: COLORS.bgSurface,
  },
  optionRowSelected: { borderColor: COLORS.cyan, backgroundColor: COLORS.cyanGlow },
  optionImage: { width: 44, height: 44, borderRadius: 8, backgroundColor: COLORS.surface },
  optionTitle: { color: COLORS.text, fontSize: 13.5, fontWeight: '700', marginBottom: 3 },
  optionPrice: { color: COLORS.text, fontSize: 15, fontWeight: '900' },

  locationRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  locationBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bgSurface,
    gap: 4,
  },
  locationText: { color: COLORS.textSecondary, fontSize: 12.5, fontWeight: '700' },
  qtyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  qtyLabel: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '600' },
  qtyStepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  qtyBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  qtyValue: { color: COLORS.text, fontSize: 17, fontWeight: '800', minWidth: 24, textAlign: 'center' },
});
