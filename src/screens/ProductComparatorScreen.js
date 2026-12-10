import React, { useState, useEffect } from 'react';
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
  Dimensions
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { doc, getDoc, setDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import {
  fetchRealUnimarc,
  fetchRealLider,
  fetchRealTottus,
  cleanSearchTerm
} from '../services/multiStoreService';

const { width } = Dimensions.get('window');

// Supermercados oficiales solicitados: Unimarc, Líder y Tottus
const TARGET_STORES = [
  { id: 'unimarc', name: 'Unimarc', color: '#e11d48', logoLetter: 'u', defaultLink: 'https://www.unimarc.cl' },
  { id: 'lider', name: 'Líder', color: '#0284c7', logoLetter: '★', defaultLink: 'https://www.lider.cl' },
  { id: 'tottus', name: 'Tottus', color: '#16a34a', logoLetter: 'T', defaultLink: 'https://www.tottus.cl' },
];

export default function ProductComparatorScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();

  // Estados de escáner y carga
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState('');
  const [pricesLoading, setPricesLoading] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [showManualInput, setShowManualInput] = useState(false);

  // Estados del producto y tiendas
  const [barcode, setBarcode] = useState(route?.params?.barcode || null);
  const [productData, setProductData] = useState(null);
  const [storesComparison, setStoresComparison] = useState([]);
  const [bestStore, setBestStore] = useState(null);
  const [maxSavings, setMaxSavings] = useState(0);
  const [isFromCache, setIsFromCache] = useState(false);

  // Modal de guardado en despensa
  const [saveModalVisible, setSaveModalVisible] = useState(false);
  const [saveLocation, setSaveLocation] = useState('casa'); // 'casa', 'campo', 'wishlist'
  const [saveQuantity, setSaveQuantity] = useState('1');
  const [isSaving, setIsSaving] = useState(false);

  // Al abrir la pantalla, si no hay producto precargado, abrir el escáner automáticamente
  useEffect(() => {
    if (!barcode && !productData) {
      setScanning(true);
    } else if (barcode && !productData) {
      processBarcode(barcode, false);
    }
  }, []);

  const handleBarcodeScanned = ({ data }) => {
    if (scanning) {
      setScanning(false);
      processBarcode(data, false);
    }
  };

  /**
   * Carga instantánea de la ficha del producto desde Firestore (nombre, marca, foto, nutrición)
   * NUNCA usa el precio con el que el usuario guardó el producto como precio de supermercado.
   */
  const loadProductMetadataFromCache = (code, cached) => {
    const nutrition = cached.nutrition || {
      calories: 45,
      proteins: 0.5,
      fat: 0.2,
      carbs: 10.5,
      description: 'Densidad calórica moderada'
    };

    setProductData({
      barcode: code,
      name: cached.name || `Producto (${code})`,
      brand: cached.brand || 'Marca general',
      quantity: cached.quantity || '1L',
      photoUrl: cached.photoUrl || '',
      nutrition: nutrition
    });

    // Si ya teníamos guardados precios reales verificados previamente de scrapers, mostrarlos
    if (Array.isArray(cached.realStores) && cached.realStores.length > 0) {
      const stores = [...cached.realStores].sort((a, b) => a.price - b.price);
      const lowest = stores[0] || null;
      const highest = stores.length > 1 ? stores[stores.length - 1] : null;
      setStoresComparison(stores);
      setBestStore(lowest);
      setMaxSavings(lowest && highest ? Math.max(0, highest.price - lowest.price) : 0);
    } else {
      // No inventar precios ni usar cached.price (que es el precio manual de la despensa)
      setStoresComparison([]);
      setBestStore(null);
      setMaxSavings(0);
    }

    setIsFromCache(true);
  };

  /**
   * Procesa el código de barras:
   * 1. Si existe en la base de datos, muestra la ficha INMEDIATAMENTE (<100ms).
   * 2. Consulta en vivo los precios REALES de góndola en Unimarc, Líder y Tottus.
   */
  const processBarcode = async (code, forceRefresh = false) => {
    if (!code) return;
    const cleanCode = String(code).trim();
    setBarcode(cleanCode);

    let knownName = '';
    let knownBrand = '';
    let hasCachedMetadata = false;

    // 1. FAST PATH: Consultar Firestore para mostrar la ficha del producto AL INSTANTE
    if (!forceRefresh) {
      try {
        const docRef = doc(db, 'products', cleanCode);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const cached = docSnap.data();
          if (cached.name) {
            knownName = cached.name;
            knownBrand = cached.brand || '';
            hasCachedMetadata = true;
            loadProductMetadataFromCache(cleanCode, cached);
            setLoading(false); // La pantalla se abre sin demora

            // OPTIMIZACIÓN DE COSTOS (APIFY):
            // Si ya cuenta con precios reales verificados (realStores) y tienen menos de 48 horas:
            // ¡NO gastar saldo de Apify! Mostrar los precios guardados directamente (Costo: $0.00).
            const lastCheck = cached.lastRealPriceCheck?.toDate
              ? cached.lastRealPriceCheck.toDate()
              : (cached.lastRealPriceCheck ? new Date(cached.lastRealPriceCheck) : null);
            const now = new Date();
            const hoursDiff = lastCheck ? (now - lastCheck) / (1000 * 60 * 60) : 999;

            if (Array.isArray(cached.realStores) && cached.realStores.length > 0 && hoursDiff < 48) {
              setPricesLoading(false);
              return; // Salida inmediata con ahorro del 100% de llamadas
            }
          }
        }
      } catch (err) {
        console.log('Error leyendo caché inicial:', err);
      }
    }

    // Si no teníamos la ficha en caché, mostramos pantalla de carga completa
    if (!hasCachedMetadata) {
      setLoading(true);
      setLoadingStep('Buscando producto en Unimarc y base nutricional...');
    } else {
      // Si ya mostramos la ficha, activamos solo el indicador de consulta de precios en vivo
      setPricesLoading(true);
    }

    try {
      let foundName = knownName;
      let foundBrand = knownBrand;
      let foundPhoto = '';
      let foundQuantity = '1L';
      let nutritionData = null;

      // Paso 1: Consultar Unimarc (por código de barras) y OpenFoodFacts en paralelo
      const unimarcPromise = fetchRealUnimarc(cleanCode);
      const offPromise = fetch(`https://world.openfoodfacts.org/api/v0/product/${cleanCode}.json`, {
        headers: { 'User-Agent': 'supermerca2 - Chile - Android/1.0' }
      }).then(r => r.json()).catch(() => null);

      const [unimarcRes, offRes] = await Promise.all([unimarcPromise, offPromise]);

      if (unimarcRes) {
        if (!foundName) foundName = unimarcRes.productTitle || '';
        if (!foundBrand) foundBrand = unimarcRes.brand || '';
        foundPhoto = unimarcRes.photoUrl || '';
      }

      // Extraer datos nutricionales de OpenFoodFacts si no estaban en caché
      if (offRes && offRes.status === 1 && offRes.product) {
        const op = offRes.product;
        if (!foundName) foundName = op.product_name_es || op.product_name || '';
        if (!foundBrand) foundBrand = op.brands || '';
        if (!foundPhoto) foundPhoto = op.image_front_url || op.image_url || '';
        if (op.quantity) foundQuantity = op.quantity;

        const nut = op.nutriments || {};
        const calories = Math.round(nut['energy-kcal_100g'] ?? nut['energy-kcal'] ?? 0);
        const proteins = parseFloat((nut.proteins_100g ?? nut.proteins ?? 0).toFixed(1));
        const fat = parseFloat((nut.fat_100g ?? nut.fat ?? 0).toFixed(1));
        const carbs = parseFloat((nut.carbohydrates_100g ?? nut.carbohydrates ?? 0).toFixed(1));

        nutritionData = {
          calories: calories || null,
          proteins: proteins || 0,
          fat: fat || 0,
          carbs: carbs || 0,
          source: 'openfoodfacts'
        };
      }

      // Si no hay datos nutricionales en OpenFoodFacts, generar estimación estándar
      if (!nutritionData || !nutritionData.calories) {
        const lowerName = (foundName || '').toLowerCase();
        let estCal = 45;
        let estProt = 0.5;
        let estFat = 0.2;
        let estCarb = 10.5;
        let desc = 'Baja densidad calórica';

        if (lowerName.includes('néctar') || lowerName.includes('jugo')) {
          estCal = 19;
          estProt = 0.2;
          estFat = 0.1;
          estCarb = 4.5;
          desc = 'Baja densidad calórica';
        } else if (lowerName.includes('leche')) {
          estCal = 60;
          estProt = 3.2;
          estFat = 3.1;
          estCarb = 4.8;
          desc = 'Densidad calórica moderada';
        } else if (lowerName.includes('aceite')) {
          estCal = 884;
          estProt = 0.0;
          estFat = 100.0;
          estCarb = 0.0;
          desc = 'Alta densidad calórica';
        } else if (lowerName.includes('galleta') || lowerName.includes('chocolate')) {
          estCal = 480;
          estProt = 5.5;
          estFat = 22.0;
          estCarb = 65.0;
          desc = 'Alta densidad calórica';
        }

        nutritionData = {
          calories: estCal,
          proteins: estProt,
          fat: estFat,
          carbs: estCarb,
          description: desc,
          isEstimate: true
        };
      } else {
        nutritionData.description = nutritionData.calories < 50
          ? 'Baja densidad calórica'
          : nutritionData.calories < 150
            ? 'Densidad calórica moderada'
            : 'Alta densidad calórica';
      }

      if (!foundQuantity || foundQuantity === '1L') {
        const match = (foundName || '').match(/(\d+(?:[\.,]\d+)?\s*(?:ml|cc|l|lt|litro|litros|g|gr|kg|kilo|kilos|un))/i);
        if (match) {
          foundQuantity = match[0].toUpperCase();
        }
      }

      if (!foundName) {
        foundName = `Producto (${cleanCode})`;
      }

      // Actualizar la ficha en pantalla si no estaba en caché
      setProductData(prev => ({
        barcode: cleanCode,
        name: foundName,
        brand: foundBrand || prev?.brand || 'Marca general',
        quantity: foundQuantity || prev?.quantity || '1L',
        photoUrl: foundPhoto || prev?.photoUrl || '',
        nutrition: nutritionData || prev?.nutrition
      }));

      // Paso 2: Consultar precios reales en Líder y Tottus en paralelo
      setLoadingStep('Consultando precios reales en Líder y Tottus...');
      const cleanTerm = cleanSearchTerm(foundName, foundBrand);

      const [liderRes, tottusRes] = await Promise.allSettled([
        fetchRealLider(cleanTerm, cleanCode),
        fetchRealTottus(cleanTerm, cleanCode)
      ]);

      // Consolidar ÚNICAMENTE precios reales de góndola
      const realStores = [];

      if (unimarcRes && unimarcRes.price > 0) {
        realStores.push(unimarcRes);
      }
      if (liderRes.status === 'fulfilled' && liderRes.value && liderRes.value.price > 0) {
        realStores.push(liderRes.value);
      }
      if (tottusRes.status === 'fulfilled' && tottusRes.value && tottusRes.value.price > 0) {
        realStores.push(tottusRes.value);
      }

      // Ordenar por precio real ascendente (el más barato primero)
      realStores.sort((a, b) => a.price - b.price);

      const lowest = realStores[0] || null;
      const highest = realStores.length > 1 ? realStores[realStores.length - 1] : null;
      const savings = lowest && highest ? Math.max(0, highest.price - lowest.price) : 0;

      setStoresComparison(realStores);
      setBestStore(lowest);
      setMaxSavings(savings);

      // Guardar en Firestore los precios REALES de supermercado en 'realStores'
      // NO mezclar con el precio manual que el usuario pone en su despensa
      await setDoc(doc(db, 'products', cleanCode), {
        name: foundName,
        brand: foundBrand,
        photoUrl: foundPhoto,
        quantity: foundQuantity,
        nutrition: nutritionData,
        realStores: realStores, // Precios reales verificados de supermercados
        lastRealPriceCheck: serverTimestamp()
      }, { merge: true });

    } catch (error) {
      console.error('Error al procesar el código de barras:', error);
      Alert.alert('Aviso', 'No se pudieron consultar los precios en vivo. Mostrando los últimos datos disponibles.');
    } finally {
      setLoading(false);
      setPricesLoading(false);
    }
  };

  const openStoreLink = (url) => {
    if (url) {
      Linking.openURL(url).catch(err => console.log('Error abriendo enlace:', err));
    }
  };

  const handleSaveToPantry = async () => {
    if (!productData) return;
    setIsSaving(true);
    try {
      const qty = parseInt(saveQuantity, 10) || 1;

      if (saveLocation === 'wishlist') {
        await addDoc(collection(db, 'wishlist'), {
          productName: productData.name,
          comment: `Mejor precio real: $${bestStore?.price || 0} en ${bestStore?.name || 'Supermercado'}`,
          addedAt: serverTimestamp()
        });
      } else {
        const collectionName = `inventory_${saveLocation}`;
        const today = new Date();
        const day = String(today.getDate()).padStart(2, '0');
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const year = today.getFullYear();
        const dateStr = `${day}-${month}-${year}`;

        await addDoc(collection(db, collectionName), {
          name: productData.name,
          barcode: productData.barcode,
          brand: productData.brand,
          price: bestStore?.price || 0, // Guarda el precio real más bajo encontrado
          photoUrl: productData.photoUrl || '',
          quantity: qty,
          addedDate: dateStr,
          expirationDate: ''
        });
      }

      setSaveModalVisible(false);
      Alert.alert(
        '¡Guardado exitoso! 🎉',
        `"${productData.name}" se guardó correctamente en ${
          saveLocation === 'casa'
            ? 'tu Inventario Casa'
            : saveLocation === 'campo'
            ? 'tu Inventario Campo'
            : 'tu Lista Por Comprar'
        }.`
      );
    } catch (e) {
      console.error('Error guardando en despensa:', e);
      Alert.alert('Error', 'No se pudo guardar el producto en la base de datos.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />

      {/* Modal de Cámara */}
      <Modal
        visible={scanning}
        animationType="slide"
        onRequestClose={() => setScanning(false)}
      >
        <View style={styles.cameraModal}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{
              barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr']
            }}
            onBarcodeScanned={handleBarcodeScanned}
          />
          
          <View style={styles.reticleContainer}>
            <View style={styles.reticleBox}>
              <View style={[styles.reticleCorner, styles.topLeft]} />
              <View style={[styles.reticleCorner, styles.topRight]} />
              <View style={[styles.reticleCorner, styles.bottomLeft]} />
              <View style={[styles.reticleCorner, styles.bottomRight]} />
              <View style={styles.reticleLaser} />
            </View>
            <Text style={styles.reticleHint}>Enfoca el código de barras en el marco</Text>
          </View>

          <View style={[styles.cameraControls, { paddingBottom: Math.max(insets.bottom, 20) }]}>
            <TouchableOpacity
              style={styles.cancelScanBtn}
              onPress={() => setScanning(false)}
            >
              <Ionicons name="close" size={24} color="#fff" />
              <Text style={styles.cancelScanText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Barra Superior */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#f8fafc" />
        </TouchableOpacity>

        <View style={styles.topBarTitleContainer}>
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {productData ? productData.name : 'Comparador de Precios'}
          </Text>
          {isFromCache && (
            <View style={styles.cacheBadge}>
              <Ionicons name="flash" size={10} color="#22d3ee" style={{ marginRight: 3 }} />
              <Text style={styles.cacheBadgeText}>Ficha instantánea</Text>
            </View>
          )}
        </View>

        <View style={styles.topBarActions}>
          {productData && (
            <TouchableOpacity
              style={styles.refreshBtn}
              onPress={() => processBarcode(barcode, true)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="refresh-outline" size={20} color="#38bdf8" />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.reScanBtn}
            onPress={() => setScanning(true)}
          >
            <Ionicons name="scan-outline" size={20} color="#22d3ee" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Contenido Principal */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#06b6d4" />
          <Text style={styles.loadingTitle}>Consultando precios reales de góndola...</Text>
          <Text style={styles.loadingSubtitle}>{loadingStep}</Text>
          <Text style={styles.loadingNote}>
            Comparando únicamente precios reales en Unimarc, Líder y Tottus.
          </Text>
        </View>
      ) : productData ? (
        <View style={styles.mainWrapper}>
          <ScrollView
            style={styles.scrollContainer}
            contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + insets.bottom }]}
            showsVerticalScrollIndicator={false}
          >
            {/* 1. Hero Card del Producto */}
            <View style={styles.productHeroCard}>
              <View style={styles.imageBox}>
                {productData.photoUrl ? (
                  <Image
                    source={{ uri: productData.photoUrl }}
                    style={styles.productImage}
                    resizeMode="contain"
                  />
                ) : (
                  <View style={styles.imagePlaceholder}>
                    <Ionicons name="fast-food-outline" size={64} color="#475569" />
                  </View>
                )}
              </View>

              <Text style={styles.productTitle}>{productData.name}</Text>
              <Text style={styles.productBrand}>{productData.brand}</Text>

              <View style={styles.volumeBadge}>
                <Ionicons name="water-outline" size={14} color="#06b6d4" />
                <Text style={styles.volumeText}>{productData.quantity}</Text>
              </View>
            </View>

            {/* 2. Sección "¿Dónde conviene?" */}
            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>¿Dónde conviene?</Text>
                <Text style={styles.storeFilterSubtitle}>
                  Precios reales en góndola: Unimarc · Líder · Tottus
                </Text>
              </View>
              <TouchableOpacity
                style={styles.liveRefreshTag}
                onPress={() => processBarcode(barcode, true)}
                disabled={pricesLoading}
              >
                <Ionicons
                  name={pricesLoading ? "sync" : "refresh"}
                  size={12}
                  color="#38bdf8"
                  style={{ marginRight: 4 }}
                />
                <Text style={styles.liveRefreshText}>
                  {pricesLoading ? 'Consultando...' : 'Actualizar'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Indicador de actualización de precios en vivo en la sección */}
            {pricesLoading && (
              <View style={styles.pricesLoadingCard}>
                <ActivityIndicator size="small" color="#06b6d4" style={{ marginRight: 10 }} />
                <Text style={styles.pricesLoadingCardText}>
                  Consultando precios reales en Unimarc, Líder y Tottus...
                </Text>
              </View>
            )}

            {/* Tarjeta Destacada del Supermercado con Precio Real Más Barato */}
            {bestStore ? (
              <View style={styles.bestStoreCard}>
                <View style={styles.bestStoreRow}>
                  <View style={styles.bestStoreLeft}>
                    <View style={[styles.storeLogoBadge, { backgroundColor: bestStore.color }]}>
                      <Text style={styles.storeLogoText}>{bestStore.logoLetter}</Text>
                    </View>
                    <View style={styles.storeNameCol}>
                      <Text style={styles.bestStoreName}>{bestStore.name}</Text>
                      <Text style={styles.bestStoreSubtitle}>Mejor precio real verificado</Text>
                    </View>
                  </View>

                  <Text style={styles.bestStorePrice}>
                    ${bestStore.price.toLocaleString('es-CL')}
                  </Text>
                </View>

                <View style={styles.timelineWrapper}>
                  <View style={styles.timelineBar}>
                    <View style={styles.timelineDot} />
                    <View style={styles.timelineLine} />
                    <View style={styles.timelineDot} />
                  </View>
                  <View style={styles.timelineLabels}>
                    <Text style={styles.timelineText}>
                      ${bestStore.price.toLocaleString('es-CL')} · Precio real
                    </Text>
                    <Text style={styles.timelineText}>
                      ${bestStore.price.toLocaleString('es-CL')} · Hoy
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.viewStoreBtn}
                  onPress={() => openStoreLink(bestStore.url)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="open-outline" size={15} color="#22d3ee" style={{ marginRight: 6 }} />
                  <Text style={styles.viewStoreText}>Ver en {bestStore.name}</Text>
                </TouchableOpacity>
              </View>
            ) : !pricesLoading ? (
              <View style={styles.noPricesCard}>
                <Ionicons name="alert-circle-outline" size={24} color="#f59e0b" style={{ marginRight: 10 }} />
                <Text style={styles.noPricesText}>
                  No se encontraron precios en línea para este producto en Unimarc, Líder o Tottus.
                </Text>
              </View>
            ) : null}

            {/* Lista de los Otros Supermercados con sus precios reales */}
            <View style={styles.otherStoresList}>
              {TARGET_STORES.map((targetStore) => {
                const foundInStore = storesComparison.find(s => s.id === targetStore.id);
                const isTheBest = bestStore && bestStore.id === targetStore.id;

                // Si ya está destacado en la tarjeta principal superior, no duplicar abajo
                if (isTheBest) return null;

                if (foundInStore) {
                  const diff = foundInStore.price - (bestStore?.price || 0);
                  return (
                    <TouchableOpacity
                      key={targetStore.id}
                      style={styles.storeListItem}
                      onPress={() => openStoreLink(foundInStore.url || targetStore.defaultLink)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.storeItemLeft}>
                        <View style={[styles.storeSmallBadge, { backgroundColor: targetStore.color }]}>
                          <Text style={styles.storeSmallBadgeText}>{targetStore.logoLetter}</Text>
                        </View>
                        <View>
                          <Text style={styles.storeItemName}>{targetStore.name}</Text>
                          <Text style={styles.storeItemDiff}>
                            {diff > 0 ? `+$${diff.toLocaleString('es-CL')}/un` : 'Mismo precio'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.storeItemRight}>
                        <Text style={styles.storeItemPrice}>
                          ${foundInStore.price.toLocaleString('es-CL')}
                        </Text>
                        <Ionicons name="open-outline" size={14} color="#64748b" style={{ marginLeft: 6 }} />
                      </View>
                    </TouchableOpacity>
                  );
                } else if (!pricesLoading) {
                  // No se encontró precio en este supermercado
                  return (
                    <View key={targetStore.id} style={[styles.storeListItem, styles.storeUnavailableItem]}>
                      <View style={styles.storeItemLeft}>
                        <View style={[styles.storeSmallBadge, { backgroundColor: '#334155' }]}>
                          <Text style={styles.storeSmallBadgeText}>{targetStore.logoLetter}</Text>
                        </View>
                        <View>
                          <Text style={[styles.storeItemName, { color: '#64748b' }]}>{targetStore.name}</Text>
                          <Text style={styles.storeItemUnavailableText}>Sin stock / No listado</Text>
                        </View>
                      </View>
                      <Text style={styles.storeUnavailableBadge}>No disp.</Text>
                    </View>
                  );
                }
                return null;
              })}
            </View>

            {/* Banner de Ahorro Destacado */}
            {maxSavings > 0 && bestStore && (
              <View style={styles.savingsBanner}>
                <Ionicons name="trending-down" size={18} color="#22d3ee" style={{ marginRight: 8 }} />
                <Text style={styles.savingsText}>
                  Te ahorras ${maxSavings.toLocaleString('es-CL')} eligiendo {bestStore.name}
                </Text>
              </View>
            )}

            {/* 3. Sección "Nutrición" */}
            <View style={[styles.sectionHeader, { marginTop: 24 }]}>
              <Text style={styles.sectionTitle}>Nutrición</Text>
              <Text style={styles.sectionSubtitle}>por 100 g</Text>
            </View>

            {/* Tarjeta de Densidad Calórica */}
            <View style={styles.calorieCard}>
              <View style={styles.calorieCircle}>
                <Text style={styles.calorieValue}>
                  {productData.nutrition?.calories || '--'}
                </Text>
                <Text style={styles.calorieUnit}>kcal</Text>
              </View>
              <View style={styles.calorieInfo}>
                <Text style={styles.calorieTitle}>
                  {productData.nutrition?.description || 'Densidad calórica por 100 g'}
                </Text>
                <Text style={styles.calorieSub}>
                  {productData.nutrition?.calories
                    ? `${productData.nutrition.calories} kcal por cada 100 g.`
                    : 'Información nutricional no informada.'}
                </Text>
              </View>
            </View>

            {/* Desglose de Macronutrientes */}
            <View style={styles.macrosRow}>
              <View style={styles.macroCard}>
                <Text style={styles.macroValue}>
                  {productData.nutrition?.proteins ?? 0} g
                </Text>
                <Text style={styles.macroLabel}>Proteínas</Text>
                <View style={[styles.macroBar, { backgroundColor: '#10b981' }]} />
              </View>

              <View style={styles.macroCard}>
                <Text style={styles.macroValue}>
                  {productData.nutrition?.fat ?? 0} g
                </Text>
                <Text style={styles.macroLabel}>Grasas</Text>
                <View style={[styles.macroBar, { backgroundColor: '#f59e0b' }]} />
              </View>

              <View style={styles.macroCard}>
                <Text style={styles.macroValue}>
                  {productData.nutrition?.carbs ?? 0} g
                </Text>
                <Text style={styles.macroLabel}>Carbohidratos</Text>
                <View style={[styles.macroBar, { backgroundColor: '#818cf8' }]} />
              </View>
            </View>
          </ScrollView>

          {/* Botón Flotante Inferior: "Guardalo en tu despensa" */}
          <View style={[styles.bottomStickyBar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <TouchableOpacity
              style={styles.pantryBtn}
              onPress={() => setSaveModalVisible(true)}
              activeOpacity={0.85}
            >
              <Ionicons name="heart" size={22} color="#000" style={{ marginRight: 10 }} />
              <Text style={styles.pantryBtnText}>Guardalo en tu despensa</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        /* Vista de Bienvenida / Sin Producto */
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconBox}>
            <Ionicons name="barcode-outline" size={80} color="#06b6d4" />
          </View>
          <Text style={styles.emptyTitle}>Escáner Comparador</Text>
          <Text style={styles.emptySubtitle}>
            Compara en tiempo real los precios reales de <Text style={{ color: '#ffffff', fontWeight: 'bold' }}>Unimarc, Líder y Tottus</Text>.
          </Text>

          <TouchableOpacity
            style={styles.startScanBtn}
            onPress={() => setScanning(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="camera" size={22} color="#000" style={{ marginRight: 8 }} />
            <Text style={styles.startScanBtnText}>Abrir Escáner de Cámara</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.manualCodeBtn}
            onPress={() => setShowManualInput(!showManualInput)}
          >
            <Text style={styles.manualCodeBtnText}>
              {showManualInput ? 'Ocultar ingreso manual' : '¿No puedes escanear? Ingresar código a mano'}
            </Text>
          </TouchableOpacity>

          {showManualInput && (
            <View style={styles.manualInputRow}>
              <TextInput
                style={styles.manualInput}
                placeholder="Ej: 7802575000576"
                placeholderTextColor="#64748b"
                value={manualCode}
                onChangeText={setManualCode}
                keyboardType="numeric"
              />
              <TouchableOpacity
                style={styles.manualSubmitBtn}
                onPress={() => {
                  if (manualCode.trim()) {
                    processBarcode(manualCode.trim(), false);
                  }
                }}
              >
                <Ionicons name="search" size={20} color="#000" />
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {/* Modal de Guardado en Despensa */}
      <Modal
        visible={saveModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSaveModalVisible(false)}
      >
        <View style={styles.saveModalOverlay}>
          <View style={styles.saveModalCard}>
            <View style={styles.saveModalHeader}>
              <Text style={styles.saveModalTitle}>Guardar en tu Despensa</Text>
              <TouchableOpacity onPress={() => setSaveModalVisible(false)}>
                <Ionicons name="close" size={24} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.saveModalProdName}>
              {productData?.name}
            </Text>

            <Text style={styles.saveModalLabel}>Elige la ubicación de guardado:</Text>

            <View style={styles.locationOptions}>
              <TouchableOpacity
                style={[
                  styles.locOptionBtn,
                  saveLocation === 'casa' && styles.locOptionBtnActive
                ]}
                onPress={() => setSaveLocation('casa')}
              >
                <Ionicons
                  name="home"
                  size={20}
                  color={saveLocation === 'casa' ? '#10b981' : '#64748b'}
                />
                <Text
                  style={[
                    styles.locOptionText,
                    saveLocation === 'casa' && styles.locOptionTextActive
                  ]}
                >
                  Inventario Casa
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.locOptionBtn,
                  saveLocation === 'campo' && styles.locOptionBtnActive
                ]}
                onPress={() => setSaveLocation('campo')}
              >
                <Ionicons
                  name="leaf"
                  size={20}
                  color={saveLocation === 'campo' ? '#f59e0b' : '#64748b'}
                />
                <Text
                  style={[
                    styles.locOptionText,
                    saveLocation === 'campo' && styles.locOptionTextActive
                  ]}
                >
                  Inventario Campo
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.locOptionBtn,
                  saveLocation === 'wishlist' && styles.locOptionBtnActive
                ]}
                onPress={() => setSaveLocation('wishlist')}
              >
                <Ionicons
                  name="cart"
                  size={20}
                  color={saveLocation === 'wishlist' ? '#6366f1' : '#64748b'}
                />
                <Text
                  style={[
                    styles.locOptionText,
                    saveLocation === 'wishlist' && styles.locOptionTextActive
                  ]}
                >
                  Por Comprar
                </Text>
              </TouchableOpacity>
            </View>

            {saveLocation !== 'wishlist' && (
              <View style={styles.quantityRow}>
                <Text style={styles.quantityLabel}>Cantidad de unidades:</Text>
                <View style={styles.quantityCounter}>
                  <TouchableOpacity
                    style={styles.qtyBtn}
                    onPress={() => {
                      const cur = parseInt(saveQuantity, 10) || 1;
                      if (cur > 1) setSaveQuantity(String(cur - 1));
                    }}
                  >
                    <Ionicons name="remove" size={18} color="#fff" />
                  </TouchableOpacity>
                  <Text style={styles.qtyValue}>{saveQuantity}</Text>
                  <TouchableOpacity
                    style={styles.qtyBtn}
                    onPress={() => {
                      const cur = parseInt(saveQuantity, 10) || 1;
                      setSaveQuantity(String(cur + 1));
                    }}
                  >
                    <Ionicons name="add" size={18} color="#fff" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <TouchableOpacity
              style={styles.confirmSaveBtn}
              onPress={handleSaveToPantry}
              disabled={isSaving}
              activeOpacity={0.8}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#000" />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color="#000" style={{ marginRight: 8 }} />
                  <Text style={styles.confirmSaveBtnText}>Confirmar Guardado</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0a0f1d'
  },
  mainWrapper: {
    flex: 1
  },

  // Barra Superior
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b'
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1e293b',
    justifyContent: 'center',
    alignItems: 'center'
  },
  topBarTitleContainer: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 8
  },
  topBarTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#f8fafc',
    textAlign: 'center'
  },
  cacheBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 2
  },
  cacheBadgeText: {
    color: '#22d3ee',
    fontSize: 10,
    fontWeight: '700'
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1e293b',
    justifyContent: 'center',
    alignItems: 'center'
  },
  reScanBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(34, 211, 238, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 238, 0.3)'
  },

  // Scroll Container
  scrollContainer: {
    flex: 1
  },
  scrollContent: {
    padding: 16
  },

  // Hero Card del Producto
  productHeroCard: {
    alignItems: 'center',
    marginBottom: 20
  },
  imageBox: {
    width: '100%',
    height: 190,
    borderRadius: 20,
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 12
  },
  productImage: {
    width: '100%',
    height: '100%'
  },
  imagePlaceholder: {
    justifyContent: 'center',
    alignItems: 'center'
  },
  productTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
    lineHeight: 28,
    marginBottom: 4
  },
  productBrand: {
    fontSize: 14,
    fontWeight: '600',
    color: '#94a3b8',
    textAlign: 'center',
    marginBottom: 8
  },
  volumeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 6
  },
  volumeText: {
    color: '#cbd5e1',
    fontSize: 13,
    fontWeight: '600'
  },

  // Sección "¿Dónde conviene?"
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#ffffff'
  },
  sectionSubtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b'
  },
  storeFilterSubtitle: {
    fontSize: 12,
    color: '#22d3ee',
    fontWeight: '600',
    marginTop: 2
  },
  liveRefreshTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)'
  },
  liveRefreshText: {
    fontSize: 11,
    color: '#38bdf8',
    fontWeight: '700'
  },

  pricesLoadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(6, 182, 212, 0.1)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.25)'
  },
  pricesLoadingCardText: {
    color: '#22d3ee',
    fontSize: 12,
    fontWeight: '600'
  },

  // Tarjeta Mejor Supermercado
  bestStoreCard: {
    backgroundColor: '#0f172a',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#06b6d4',
    padding: 18,
    marginBottom: 14,
    shadowColor: '#06b6d4',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 4
  },
  bestStoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  bestStoreLeft: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  storeLogoBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12
  },
  storeLogoText: {
    color: '#ffffff',
    fontWeight: '900',
    fontSize: 16
  },
  storeNameCol: {
    justifyContent: 'center'
  },
  bestStoreName: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff'
  },
  bestStoreSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '500',
    marginTop: 2
  },
  bestStorePrice: {
    fontSize: 24,
    fontWeight: '900',
    color: '#22d3ee'
  },

  timelineWrapper: {
    marginVertical: 6,
    paddingHorizontal: 4
  },
  timelineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 12,
    justifyContent: 'space-between'
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#06b6d4'
  },
  timelineLine: {
    flex: 1,
    height: 2,
    backgroundColor: 'rgba(6, 182, 212, 0.4)'
  },
  timelineLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4
  },
  timelineText: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600'
  },

  viewStoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(34, 211, 238, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 238, 0.25)'
  },
  viewStoreText: {
    color: '#22d3ee',
    fontSize: 13,
    fontWeight: '700'
  },

  noPricesCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#334155'
  },
  noPricesText: {
    color: '#94a3b8',
    fontSize: 13,
    flex: 1,
    lineHeight: 18
  },

  // Lista de Otros Supermercados
  otherStoresList: {
    gap: 8,
    marginBottom: 12
  },
  storeListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1e293b'
  },
  storeUnavailableItem: {
    backgroundColor: '#0c1322',
    borderColor: '#1e293b',
    opacity: 0.65
  },
  storeItemLeft: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  storeSmallBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12
  },
  storeSmallBadgeText: {
    color: '#ffffff',
    fontWeight: '900',
    fontSize: 13
  },
  storeItemName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#f8fafc'
  },
  storeItemDiff: {
    fontSize: 12,
    fontWeight: '600',
    color: '#f43f5e',
    marginTop: 2
  },
  storeItemUnavailableText: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2
  },
  storeItemRight: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  storeItemPrice: {
    fontSize: 16,
    fontWeight: '800',
    color: '#f1f5f9'
  },
  storeUnavailableBadge: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
    backgroundColor: '#1e293b',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6
  },

  // Banner de Ahorro
  savingsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(6, 182, 212, 0.12)',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.3)',
    marginVertical: 8
  },
  savingsText: {
    color: '#22d3ee',
    fontWeight: '700',
    fontSize: 14
  },

  // Sección Nutrición
  calorieCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111827',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
    marginBottom: 12
  },
  calorieCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: 'rgba(6, 182, 212, 0.15)',
    borderWidth: 2,
    borderColor: '#06b6d4',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16
  },
  calorieValue: {
    fontSize: 20,
    fontWeight: '900',
    color: '#ffffff'
  },
  calorieUnit: {
    fontSize: 11,
    fontWeight: '700',
    color: '#06b6d4'
  },
  calorieInfo: {
    flex: 1
  },
  calorieTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 4
  },
  calorieSub: {
    fontSize: 13,
    color: '#94a3b8',
    lineHeight: 18
  },

  macrosRow: {
    flexDirection: 'row',
    gap: 10
  },
  macroCard: {
    flex: 1,
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1e293b',
    alignItems: 'center'
  },
  macroValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
    marginBottom: 4
  },
  macroLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94a3b8',
    marginBottom: 8
  },
  macroBar: {
    width: '100%',
    height: 3,
    borderRadius: 2
  },

  // Sticky Bar
  bottomStickyBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(10, 15, 29, 0.95)',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#1e293b'
  },
  pantryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00e5ff',
    paddingVertical: 16,
    borderRadius: 28,
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6
  },
  pantryBtnText: {
    color: '#000000',
    fontSize: 16,
    fontWeight: '900'
  },

  // Loading State
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32
  },
  loadingTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
    marginTop: 18,
    marginBottom: 8
  },
  loadingSubtitle: {
    color: '#22d3ee',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 10
  },
  loadingNote: {
    color: '#64748b',
    fontSize: 12,
    textAlign: 'center'
  },

  // Empty State
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32
  },
  emptyIconBox: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(6, 182, 212, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.3)'
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#ffffff',
    marginBottom: 10
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 28
  },
  startScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00e5ff',
    paddingVertical: 15,
    paddingHorizontal: 28,
    borderRadius: 24,
    marginBottom: 16,
    width: '100%'
  },
  startScanBtnText: {
    color: '#000',
    fontSize: 16,
    fontWeight: '800'
  },
  manualCodeBtn: {
    padding: 10
  },
  manualCodeBtnText: {
    color: '#64748b',
    fontSize: 13,
    textDecorationLine: 'underline'
  },
  manualInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    width: '100%',
    gap: 8
  },
  manualInput: {
    flex: 1,
    backgroundColor: '#111827',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#ffffff',
    fontSize: 15
  },
  manualSubmitBtn: {
    backgroundColor: '#00e5ff',
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center'
  },

  // Modal Cámara
  cameraModal: {
    flex: 1,
    backgroundColor: '#000000'
  },
  reticleContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center'
  },
  reticleBox: {
    width: width * 0.75,
    height: width * 0.55,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center'
  },
  reticleCorner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: '#00e5ff'
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 10
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 10
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 10
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 10
  },
  reticleLaser: {
    width: '90%',
    height: 2,
    backgroundColor: 'rgba(0, 229, 255, 0.75)',
    shadowColor: '#00e5ff',
    shadowOpacity: 1,
    shadowRadius: 8
  },
  reticleHint: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    overflow: 'hidden'
  },
  cameraControls: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)'
  },
  cancelScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ef4444',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
    marginVertical: 16
  },
  cancelScanText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 15,
    marginLeft: 6
  },

  // Modal Guardado
  saveModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  saveModalCard: {
    width: '100%',
    backgroundColor: '#0f172a',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: '#334155'
  },
  saveModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  saveModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff'
  },
  saveModalProdName: {
    fontSize: 15,
    color: '#22d3ee',
    fontWeight: '600',
    marginBottom: 16
  },
  saveModalLabel: {
    fontSize: 13,
    color: '#94a3b8',
    fontWeight: '600',
    marginBottom: 10
  },
  locationOptions: {
    gap: 8,
    marginBottom: 18
  },
  locOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent'
  },
  locOptionBtnActive: {
    borderColor: '#06b6d4',
    backgroundColor: 'rgba(6, 182, 212, 0.12)'
  },
  locOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#cbd5e1',
    marginLeft: 10
  },
  locOptionTextActive: {
    color: '#ffffff',
    fontWeight: '800'
  },
  quantityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    backgroundColor: '#1e293b',
    padding: 12,
    borderRadius: 14
  },
  quantityLabel: {
    color: '#cbd5e1',
    fontSize: 13,
    fontWeight: '600'
  },
  quantityCounter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center'
  },
  qtyValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
    minWidth: 20,
    textAlign: 'center'
  },
  confirmSaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00e5ff',
    paddingVertical: 14,
    borderRadius: 16
  },
  confirmSaveBtnText: {
    color: '#000000',
    fontSize: 15,
    fontWeight: '800'
  }
});
