import React, { useState, useEffect, useMemo, useCallback, memo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  Dimensions,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert
} from 'react-native';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  arrayUnion,
  getDoc,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import ScannerModal from '../components/ScannerModal';
import { useCameraPermissions } from 'expo-camera';
import { lookupProductBarcode } from '../services/productLookupService';
import { subscribeToCollection, getCachedData } from '../utils/inventoryCache';

import { COLORS, RADIUS, SHADOWS } from '../theme/theme';
const { width } = Dimensions.get('window');

/**
 * Obtiene el último precio registrado del producto.
 */
const getLastRegisteredPrice = (item) => {
  if (Array.isArray(item?.priceHistory) && item.priceHistory.length > 0) {
    for (let i = item.priceHistory.length - 1; i >= 0; i--) {
      const entry = item.priceHistory[i];
      const val = typeof entry?.price === 'number' ? entry.price : parseFloat(entry?.price);
      if (!isNaN(val) && val > 0) {
        return val;
      }
    }
  }
  if (typeof item?.price === 'number' && item.price > 0) {
    return item.price;
  }
  const parsed = parseFloat(item?.price);
  if (!isNaN(parsed) && parsed > 0) {
    return parsed;
  }
  return null;
};

// Tarjeta Memoizada para evitar re-renders al tipear o abrir modales
const ProductCard = memo(({ item, onHistory, onEdit, onDelete, onCompare }) => {
  const lastPrice = getLastRegisteredPrice(item);
  return (
    <TouchableOpacity style={styles.pCard} onPress={() => onHistory(item)} activeOpacity={0.9}>
      <View style={styles.pTop}>
        <View style={styles.pIcon}>
          <Ionicons name="pricetag" size={18} color={COLORS.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.pName} numberOfLines={2}>{item.name}</Text>
          <Text style={styles.pBrand} numberOfLines={1}>{item.brand || 'Sin marca'}</Text>
        </View>
        <View style={styles.pPriceBox}>
          {lastPrice !== null ? (
            <>
              <Text style={styles.pPrice}>${lastPrice.toLocaleString('es-CL')}</Text>
              <Text style={styles.pPriceLabel}>último</Text>
            </>
          ) : (
            <Text style={styles.pNoPrice}>Sin precio</Text>
          )}
        </View>
      </View>
      <View style={styles.pActions}>
        <TouchableOpacity onPress={() => onCompare(item)} style={[styles.pChip, styles.pChipPrimary]} accessibilityLabel="Comparar precios">
          <Ionicons name="pricetags-outline" size={14} color={COLORS.primary} />
          <Text style={[styles.pChipText, { color: COLORS.primary }]}>Comparar</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onHistory(item)} style={styles.pChip}>
          <Ionicons name="stats-chart-outline" size={14} color={COLORS.textSecondary} />
          <Text style={styles.pChipText}>Precios</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onEdit(item)} style={styles.pChip}>
          <Ionicons name="pencil-outline" size={14} color={COLORS.textSecondary} />
          <Text style={styles.pChipText}>Editar</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity onPress={() => onDelete(item.id, item.name)} style={styles.pDelete} accessibilityLabel="Eliminar">
          <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
});

export default function InventoryScreen({ navigation }) {
  const initialData = getCachedData('products');
  const [products, setProducts] = useState(initialData || []);
  const [loading, setLoading] = useState(!initialData);
  const [modalVisible, setModalVisible] = useState(false);
  const [chartModalVisible, setChartModalVisible] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);

  // Cámara y escáner
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);

  // Búsqueda y Filtro
  const [searchQuery, setSearchQuery] = useState('');

  // Form
  const [productId, setProductId] = useState('');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState('');

  // Suscripción ultrarrápida al caché de productos
  useEffect(() => {
    const unsubscribe = subscribeToCollection('products', (items) => {
      setProducts(items);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Ordenados de la A a la Z y filtrados por búsqueda de nombre (optimizado con useMemo)
  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return products
      .filter((item) => {
        if (!q) return true;
        const n = (item.name || '').toLowerCase();
        const b = (item.brand || '').toLowerCase();
        return n.includes(q) || b.includes(q);
      })
      .sort((a, b) => {
        const nameA = (a.name || '').trim().toLowerCase();
        const nameB = (b.name || '').trim().toLowerCase();
        return nameA.localeCompare(nameB, 'es', { sensitivity: 'base' });
      });
  }, [products, searchQuery]);

  const openForm = (product = null) => {
    if (product) {
      setProductId(product.id || '');
      setName(product.name || '');
      setBrand(product.brand || '');
      setPrice(product.price ? String(product.price) : '');
    } else {
      setProductId('');
      setName('');
      setBrand('');
      setPrice('');
    }
    setModalVisible(true);
  };

  const startScanning = async () => {
    try {
      if (!permission || !permission.granted) {
        const res = await requestPermission();
        if (!res.granted) {
          Alert.alert("Permiso Requerido", "Debes otorgar permiso de cámara para poder escanear.");
          return;
        }
      }
      setModalVisible(false);
      setTimeout(() => {
        setScanning(true);
      }, 250);
    } catch (err) {
      console.log('Error solicitando permisos de cámara:', err);
    }
  };

  // Bloqueo síncrono: la cámara dispara onBarcodeScanned varias veces por segundo
  // y el estado 'scanning' no alcanza a actualizarse entre llamadas.
  const scanLockRef = useRef(false);
  useEffect(() => {
    if (scanning) scanLockRef.current = false;
  }, [scanning]);

  const handleBarcodeScanned = async ({ data }) => {
    if (!data || scanLockRef.current) return;
    scanLockRef.current = true;
    setScanning(false);
    const cleanCode = String(data).trim();
    setProductId(cleanCode);

    try {
      // Consultar el servicio multi-tienda
      const result = await lookupProductBarcode(cleanCode);

      if (result.isSaved) {
        setName(result.name);
        setBrand(result.brand);
        setTimeout(() => {
          setModalVisible(true);
        }, 150);
        return;
      }

      const applyAutocomplete = () => {
        setName(result.name || '');
        setBrand(result.brand || '');
        setPrice('');
        setTimeout(() => {
          setModalVisible(true);
        }, 150);
      };

      const message = result.name 
        ? `El código ${cleanCode} no está guardado en tu inventario.\n\nDetectado en tiendas:\n• Nombre: ${result.name}\n• Marca: ${result.brand || 'Sin marca'}\n\nPresiona OK para autocompletar el nombre y la marca.`
        : `El código ${cleanCode} no está guardado en tu inventario ni en las tiendas asociadas.\n\nPresiona OK para ingresarlo manualmente.`;

      Alert.alert(
        "Producto No Guardado",
        message,
        [
          { text: "Cancelar", style: "cancel" },
          { 
            text: "OK", 
            onPress: applyAutocomplete 
          }
        ]
      );
    } catch (e) {
      console.log('Error buscando producto:', e);
    }
  };

  const saveProduct = async () => {
    if (!name.trim()) {
      Alert.alert("Campo Obligatorio", "Por favor ingresa el nombre del producto.");
      return;
    }

    const id = productId.trim() || Math.random().toString(36).substr(2, 9);
    try {
      const numericPrice = parseFloat(price) || 0;
      const updateData = {
        name: name.trim(),
        brand: brand.trim() || 'Sin marca',
        updatedAt: serverTimestamp(),
      };

      if (numericPrice > 0) {
        updateData.price = numericPrice;
        const today = new Date();
        const day = String(today.getDate()).padStart(2, '0');
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const year = today.getFullYear();
        updateData.priceHistory = arrayUnion({
          date: `${day}-${month}-${year}`, // Mismo formato DD-MM-AAAA que el resto de la app
          price: numericPrice
        });
      }

      await setDoc(doc(db, 'products', id), updateData, { merge: true });
      setModalVisible(false);
      Alert.alert("¡Éxito!", `"${name.trim()}" se guardó correctamente en el inventario.`);
    } catch (e) {
      console.error('Error guardando producto:', e);
      Alert.alert("Error", "No se pudo guardar el producto. Intenta nuevamente.");
    }
  };

  const deleteProduct = async (id, prodName) => {
    Alert.alert(
      "Eliminar Producto",
      `¿Seguro que deseas eliminar "${prodName || 'este producto'}" del inventario?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteDoc(doc(db, 'products', id));
            } catch (e) {
              console.error(e);
              Alert.alert("Error", "No se pudo eliminar el producto.");
            }
          }
        }
      ]
    );
  };

  const showHistory = (product) => {
    setSelectedProduct(product);
    setChartModalVisible(true);
  };

  const CustomButton = ({ title, onPress, color, icon, outlined, textColor }) => (
    <TouchableOpacity 
      style={[
        styles.customButton, 
        outlined ? styles.outlinedButton : { backgroundColor: color || COLORS.primary },
        outlined && { borderColor: color || COLORS.danger }
      ]} 
      onPress={onPress}
      activeOpacity={0.8}
    >
      {icon && <Ionicons name={icon} size={20} color={outlined ? (color || COLORS.danger) : (textColor || (color ? COLORS.onPrimary : COLORS.text))} style={{ marginRight: 8 }} />}
      <Text style={[styles.customButtonText, outlined ? { color: color || COLORS.danger } : { color: textColor || (color ? COLORS.onPrimary : COLORS.text) }]}>{title}</Text>
    </TouchableOpacity>
  );

  // IMPORTANTE: todos los hooks deben ejecutarse antes de cualquier return temprano
  // (reglas de hooks de React), si no la app se cae al terminar de cargar.
  const handleEdit = useCallback((product) => openForm(product), []);
  const handleDelete = useCallback((id, prodName) => deleteProduct(id, prodName), []);
  const handleHistory = useCallback((product) => showHistory(product), []);
  const handleCompare = useCallback((product) => {
    // Si el id es un código de barras se compara por código; si no, por nombre + marca
    if (/^\d{8,14}$/.test(String(product.id))) {
      navigation.navigate('PriceComparator', { barcode: product.id });
    } else {
      const brand = product.brand && product.brand !== 'Sin marca' ? ` ${product.brand}` : '';
      navigation.navigate('PriceComparator', { query: `${product.name}${brand}` });
    }
  }, [navigation]);
  const renderProductItem = useCallback(({ item }) => (
    <ProductCard
      item={item}
      onHistory={handleHistory}
      onEdit={handleEdit}
      onDelete={handleDelete}
      onCompare={handleCompare}
    />
  ), [handleHistory, handleEdit, handleDelete, handleCompare]);
  const keyExtractor = useCallback((item) => item.id, []);

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color={COLORS.primary} /></View>;
  }

  return (
    <View style={styles.container}>
      {/* Modal de Cámara para Escaneo Profesional con Retícula */}
      <ScannerModal
        visible={scanning}
        onClose={() => {
          setScanning(false);
          setTimeout(() => setModalVisible(true), 250);
        }}
        onBarcodeScanned={handleBarcodeScanned}
      />

      <View style={styles.header}>
        <View style={styles.catalogMetaRow}>
          <View style={styles.catalogBadge}>
            <Ionicons name="cube" size={14} color={COLORS.primary} style={{ marginRight: 5 }} />
            <Text style={styles.catalogBadgeText}>CATÁLOGO GENERAL</Text>
          </View>
          <Text style={styles.catalogCountText}>
            {filteredProducts.length} {filteredProducts.length === 1 ? 'producto' : 'productos'}
          </Text>
        </View>

        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} style={{ marginRight: 8 }} />
          <TextInput 
            style={styles.searchInput} 
            placeholder="Buscar producto por nombre o marca..." 
            placeholderTextColor={COLORS.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        <CustomButton 
          title="Agregar Nuevo Producto" 
          onPress={() => openForm()} 
          icon="add-circle" 
          color={COLORS.primary} 
          textColor={COLORS.onPrimary} 
        />
      </View>
      
      <FlatList
        data={filteredProducts}
        keyExtractor={keyExtractor}
        renderItem={renderProductItem}
        contentContainerStyle={styles.listContent}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="cube-outline" size={60} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>
              {searchQuery ? `No se encontraron productos con "${searchQuery}".` : 'No hay productos registrados en el inventario.'}
            </Text>
          </View>
        }
      />

      {/* Form Modal */}
      <Modal visible={modalVisible} animationType="fade" transparent={true} onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : undefined} 
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 160 }}>
              <Text style={styles.modalTitle}>{productId ? 'Editar' : 'Nuevo'} Producto</Text>

              <TouchableOpacity style={styles.scanActionBtn} onPress={startScanning}>
                <Ionicons name="barcode-outline" size={20} color={COLORS.text} style={{ marginRight: 8 }} />
                <Text style={styles.scanActionBtnText}>Escanear Código con Cámara</Text>
              </TouchableOpacity>
              
              <View style={{ flexDirection: 'row', marginBottom: 12 }}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <TextInput 
                    style={[styles.input, { marginBottom: 0 }]} 
                    placeholderTextColor={COLORS.textMuted} 
                    placeholder="Código de Barras (Opcional)" 
                    value={productId} 
                    onChangeText={setProductId} 
                  />
                </View>
                <TouchableOpacity style={styles.scanIconBtn} onPress={startScanning}>
                  <Ionicons name="barcode" size={22} color={COLORS.primary} />
                </TouchableOpacity>
              </View>

              <TextInput 
                style={styles.input} 
                placeholderTextColor={COLORS.textMuted} 
                placeholder="Nombre del Producto *" 
                value={name} 
                onChangeText={setName} 
              />

              <TextInput 
                style={styles.input} 
                placeholderTextColor={COLORS.textMuted} 
                placeholder="Marca / Categoría (Opcional)" 
                value={brand} 
                onChangeText={setBrand} 
              />

              <TextInput 
                style={styles.input} 
                placeholderTextColor={COLORS.textMuted} 
                placeholder="Precio Unitario ($) (Opcional)" 
                value={price} 
                onChangeText={setPrice} 
                keyboardType="numeric" 
              />
              
              <View style={styles.modalActions}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <CustomButton title="Cancelar" color={COLORS.danger} outlined onPress={() => setModalVisible(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <CustomButton title="Guardar" color={COLORS.primary} textColor={COLORS.onPrimary} onPress={saveProduct} />
                </View>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* History Table Modal */}
      <Modal visible={chartModalVisible} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Historial de Precios</Text>
            <Text style={styles.chartSubtitle}>{selectedProduct?.name}</Text>
            
            <View style={styles.tableContainer}>
              <View style={styles.tableHeader}>
                <Text style={styles.tableHeaderText}>Fecha</Text>
                <Text style={styles.tableHeaderText}>Precio</Text>
              </View>
              <ScrollView style={{ maxHeight: 250 }}>
                {selectedProduct?.priceHistory && selectedProduct.priceHistory.length > 0 ? (
                  selectedProduct.priceHistory.map((entry, index) => (
                    <View key={index} style={styles.tableRow}>
                      <Text style={styles.tableCell}>{entry.date}</Text>
                      <Text style={[styles.tableCell, { color: COLORS.primary, fontWeight: '700' }]}>${entry.price?.toLocaleString('es-CL')}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.emptyText}>No hay historial de precios registrado para este producto.</Text>
                )}
              </ScrollView>
            </View>

            <CustomButton title="Cerrar Tabla" onPress={() => setChartModalVisible(false)} color={COLORS.border} textColor={COLORS.textSecondary} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  header: { padding: 16, paddingBottom: 10 },
  catalogMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  catalogBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 122, 79, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(30, 122, 79, 0.3)',
  },
  catalogBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
    letterSpacing: 0.5,
  },
  catalogCountText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  
  searchContainer: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: COLORS.surface, 
    borderRadius: 14, 
    paddingHorizontal: 14, 
    marginBottom: 12, 
    borderWidth: 1, 
    borderColor: COLORS.border 
  },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 14.5, color: COLORS.text },

  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 13, 
    borderRadius: 14,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3
  },
  outlinedButton: { backgroundColor: 'transparent', borderWidth: 1 },
  customButtonText: { fontSize: 15, fontWeight: '800' },

  listContent: { paddingHorizontal: 16, paddingBottom: 20 },
  itemCard: { 
    backgroundColor: COLORS.surface, 
    padding: 16, 
    borderRadius: 16, 
    marginBottom: 12, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: COLORS.border,
  },
  iconContainer: { 
    width: 44, 
    height: 44, 
    borderRadius: 14, 
    backgroundColor: 'rgba(30, 122, 79, 0.1)', 
    borderWidth: 1,
    borderColor: 'rgba(30, 122, 79, 0.25)',
    justifyContent: 'center', 
    alignItems: 'center', 
    marginRight: 14 
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 2 },
  itemBrand: { fontSize: 13, color: COLORS.textSecondary, marginBottom: 4 },
  
  priceBadgeRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(30, 122, 79, 0.1)', 
    paddingHorizontal: 8, 
    paddingVertical: 2, 
    borderRadius: 6, 
    borderWidth: 1, 
    borderColor: 'rgba(30, 122, 79, 0.25)',
    marginTop: 2 
  },
  priceLabel: { fontSize: 11, color: COLORS.textSecondary, marginRight: 5, fontWeight: '500' },
  itemPrice: { fontSize: 14, fontWeight: '900', color: COLORS.primary },

  noPriceBadgeRow: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(92, 87, 79, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(92, 87, 79, 0.25)',
    marginTop: 2,
  },
  noPriceText: { fontSize: 11, color: COLORS.textMuted, fontWeight: '500' },
  
  actions: { flexDirection: 'row', gap: 6 },
  historyBtn: { padding: 8, backgroundColor: 'rgba(47, 111, 179, 0.12)', borderRadius: 10 },
  editBtn: { padding: 8, backgroundColor: 'rgba(46, 158, 98, 0.12)', borderRadius: 10 },
  deleteBtn: { padding: 8, backgroundColor: 'rgba(214, 69, 50, 0.12)', borderRadius: 10 },

  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(27, 26, 23, 0.45)', padding: 20 },
  modalContent: { backgroundColor: COLORS.surface, padding: 24, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border },
  modalTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, marginBottom: 16, textAlign: 'center' },
  chartSubtitle: { fontSize: 15, color: COLORS.textSecondary, textAlign: 'center', marginBottom: 14 },
  
  scanActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary, paddingVertical: 12, borderRadius: 12, marginBottom: 14 },
  scanActionBtnText: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  scanIconBtn: { backgroundColor: 'rgba(30, 122, 79, 0.12)', borderWidth: 1, borderColor: 'rgba(30, 122, 79, 0.4)', justifyContent: 'center', alignItems: 'center', borderRadius: 10, paddingHorizontal: 15 },

  input: { backgroundColor: COLORS.surface, color: COLORS.text, padding: 14, marginBottom: 12, borderRadius: 10, fontSize: 15, fontWeight: '500', borderWidth: 1, borderColor: COLORS.borderStrong },
  modalActions: { flexDirection: 'row', marginTop: 10 },

  tableContainer: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, overflow: 'hidden', marginBottom: 20 },
  tableHeader: { flexDirection: 'row', backgroundColor: COLORS.surface, padding: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tableHeaderText: { flex: 1, fontWeight: '700', color: COLORS.text, textAlign: 'center', fontSize: 14 },
  tableRow: { flexDirection: 'row', padding: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border, backgroundColor: COLORS.surface },
  tableCell: { flex: 1, textAlign: 'center', color: COLORS.textSecondary, fontSize: 14 },
  
  emptyContainer: { alignItems: 'center', marginTop: 50, padding: 20 },
  emptyText: { textAlign: 'center', marginTop: 14, color: COLORS.textMuted, fontSize: 15 },

  // Modal Cámara Profesional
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
    borderColor: COLORS.primary
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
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
    backgroundColor: 'rgba(30, 122, 79, 0.75)'
  },
  reticleHint: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 20,
    backgroundColor: 'rgba(27, 26, 23, 0.45)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    overflow: 'hidden'
  },
  cameraControls: {
    position: 'absolute',
    bottom: 40,
    left: 0,
    right: 0,
    alignItems: 'center'
  },
  cancelScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.dangerDark,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24
  },
  cancelScanText: {
    color: COLORS.text,
    fontWeight: '700',
    fontSize: 15
  },

  // Tarjeta de producto del catálogo (rediseño)
  pCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    padding: 14,
    marginBottom: 10,
    ...SHADOWS.card,
  },
  pTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: COLORS.primarySoft, justifyContent: 'center', alignItems: 'center' },
  pName: { fontSize: 15, fontWeight: '700', color: COLORS.text, lineHeight: 19 },
  pBrand: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 },
  pPriceBox: { alignItems: 'flex-end', minWidth: 64 },
  pPrice: { fontSize: 16, fontWeight: '800', color: COLORS.text, letterSpacing: -0.3 },
  pPriceLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  pNoPrice: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600' },
  pActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.borderStrong },
  pChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: RADIUS.full, backgroundColor: COLORS.bgAlt },
  pChipPrimary: { backgroundColor: COLORS.primarySoft },
  pChipText: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSecondary },
  pDelete: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.dangerSoft, justifyContent: 'center', alignItems: 'center' },
});
