import React, { useState, useEffect, useMemo, useCallback, memo } from 'react';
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
import { CameraView, useCameraPermissions } from 'expo-camera';
import { lookupProductBarcode } from '../services/productLookupService';
import { subscribeToCollection, getCachedData } from '../utils/inventoryCache';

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
const ProductCard = memo(({ item, onHistory, onEdit, onDelete }) => {
  const lastPrice = getLastRegisteredPrice(item);
  return (
    <TouchableOpacity style={styles.itemCard} onPress={() => onHistory(item)} activeOpacity={0.88}>
      <View style={styles.iconContainer}>
        <Ionicons name="pricetag-outline" size={20} color="#00e5ff" />
      </View>
      <View style={styles.itemInfo}>
        <Text style={styles.itemName}>{item.name}</Text>
        <Text style={styles.itemBrand}>{item.brand || 'Sin marca'}</Text>
        
        {lastPrice !== null ? (
          <View style={styles.priceBadgeRow}>
            <Text style={styles.priceLabel}>Último:</Text>
            <Text style={styles.itemPrice}>${lastPrice.toLocaleString('es-CL')}</Text>
          </View>
        ) : (
          <View style={styles.noPriceBadgeRow}>
            <Text style={styles.noPriceText}>Sin precio registrado</Text>
          </View>
        )}
      </View>
      <View style={styles.actions}>
        <TouchableOpacity onPress={() => onHistory(item)} style={styles.historyBtn}>
          <Ionicons name="time-outline" size={16} color="#38bdf8" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onEdit(item)} style={styles.editBtn}>
          <Ionicons name="pencil" size={16} color="#10b981" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onDelete(item.id, item.name)} style={styles.deleteBtn}>
          <Ionicons name="trash" size={16} color="#f43f5e" />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
});

export default function InventoryScreen() {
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

  const handleBarcodeScanned = async ({ data }) => {
    if (!data || !scanning) return;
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
          date: `${day}/${month}/${year}`,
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
        outlined ? styles.outlinedButton : { backgroundColor: color || '#00e5ff' },
        outlined && { borderColor: color || '#f43f5e' }
      ]} 
      onPress={onPress}
      activeOpacity={0.8}
    >
      {icon && <Ionicons name={icon} size={20} color={outlined ? (color || '#f43f5e') : (textColor || (color ? '#fff' : '#000'))} style={{ marginRight: 8 }} />}
      <Text style={[styles.customButtonText, outlined ? { color: color || '#f43f5e' } : { color: textColor || (color ? '#fff' : '#000') }]}>{title}</Text>
    </TouchableOpacity>
  );

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color="#00e5ff" /></View>;
  }

  const handleEdit = useCallback((product) => openForm(product), []);
  const handleDelete = useCallback((id, prodName) => deleteProduct(id, prodName), []);
  const handleHistory = useCallback((product) => showHistory(product), []);
  const renderProductItem = useCallback(({ item }) => (
    <ProductCard 
      item={item} 
      onHistory={handleHistory} 
      onEdit={handleEdit} 
      onDelete={handleDelete} 
    />
  ), [handleHistory, handleEdit, handleDelete]);
  const keyExtractor = useCallback((item) => item.id, []);

  return (
    <View style={styles.container}>
      {/* Modal de Cámara para Escaneo Profesional con Retícula */}
      <Modal
        visible={scanning}
        animationType="slide"
        onRequestClose={() => {
          setScanning(false);
          setTimeout(() => setModalVisible(true), 250);
        }}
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

          <View style={styles.cameraControls}>
            <TouchableOpacity
              style={styles.cancelScanBtn}
              onPress={() => {
                setScanning(false);
                setTimeout(() => setModalVisible(true), 250);
              }}
            >
              <Ionicons name="close-circle" size={22} color="#fff" style={{ marginRight: 6 }} />
              <Text style={styles.cancelScanText}>Cancelar Escaneo</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <View style={styles.header}>
        <View style={styles.catalogMetaRow}>
          <View style={styles.catalogBadge}>
            <Ionicons name="cube" size={14} color="#00e5ff" style={{ marginRight: 5 }} />
            <Text style={styles.catalogBadgeText}>CATÁLOGO GENERAL</Text>
          </View>
          <Text style={styles.catalogCountText}>
            {filteredProducts.length} {filteredProducts.length === 1 ? 'producto' : 'productos'}
          </Text>
        </View>

        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color="#64748b" style={{ marginRight: 8 }} />
          <TextInput 
            style={styles.searchInput} 
            placeholder="Buscar producto por nombre o marca..." 
            placeholderTextColor="#64748b"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close-circle" size={18} color="#64748b" />
            </TouchableOpacity>
          )}
        </View>

        <CustomButton 
          title="Agregar Nuevo Producto" 
          onPress={() => openForm()} 
          icon="add-circle" 
          color="#00e5ff" 
          textColor="#000" 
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
            <Ionicons name="cube-outline" size={60} color="#475569" />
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
                <Ionicons name="barcode-outline" size={20} color="#000" style={{ marginRight: 8 }} />
                <Text style={styles.scanActionBtnText}>Escanear Código con Cámara</Text>
              </TouchableOpacity>
              
              <View style={{ flexDirection: 'row', marginBottom: 12 }}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <TextInput 
                    style={[styles.input, { marginBottom: 0 }]} 
                    placeholderTextColor="#64748b" 
                    placeholder="Código de Barras (Opcional)" 
                    value={productId} 
                    onChangeText={setProductId} 
                  />
                </View>
                <TouchableOpacity style={styles.scanIconBtn} onPress={startScanning}>
                  <Ionicons name="barcode" size={22} color="#00e5ff" />
                </TouchableOpacity>
              </View>

              <TextInput 
                style={styles.input} 
                placeholderTextColor="#64748b" 
                placeholder="Nombre del Producto *" 
                value={name} 
                onChangeText={setName} 
              />

              <TextInput 
                style={styles.input} 
                placeholderTextColor="#64748b" 
                placeholder="Marca / Categoría (Opcional)" 
                value={brand} 
                onChangeText={setBrand} 
              />

              <TextInput 
                style={styles.input} 
                placeholderTextColor="#64748b" 
                placeholder="Precio Unitario ($) (Opcional)" 
                value={price} 
                onChangeText={setPrice} 
                keyboardType="numeric" 
              />
              
              <View style={styles.modalActions}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <CustomButton title="Cancelar" color="#f43f5e" outlined onPress={() => setModalVisible(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <CustomButton title="Guardar" color="#00e5ff" textColor="#000" onPress={saveProduct} />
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
                      <Text style={[styles.tableCell, { color: '#00e5ff', fontWeight: '700' }]}>${entry.price?.toLocaleString('es-CL')}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.emptyText}>No hay historial de precios registrado para este producto.</Text>
                )}
              </ScrollView>
            </View>

            <CustomButton title="Cerrar Tabla" onPress={() => setChartModalVisible(false)} color="#1e293b" textColor="#cbd5e1" />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0f1d' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0a0f1d' },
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
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
  },
  catalogBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#00e5ff',
    letterSpacing: 0.5,
  },
  catalogCountText: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '600',
  },
  
  searchContainer: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#0f172a', 
    borderRadius: 14, 
    paddingHorizontal: 14, 
    marginBottom: 12, 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 14.5, color: '#ffffff' },

  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 13, 
    borderRadius: 14,
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3
  },
  outlinedButton: { backgroundColor: 'transparent', borderWidth: 1 },
  customButtonText: { fontSize: 15, fontWeight: '800' },

  listContent: { paddingHorizontal: 16, paddingBottom: 20 },
  itemCard: { 
    backgroundColor: '#0f172a', 
    padding: 16, 
    borderRadius: 16, 
    marginBottom: 12, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: '#1e293b',
    borderLeftWidth: 4,
    borderLeftColor: '#00e5ff'
  },
  iconContainer: { 
    width: 44, 
    height: 44, 
    borderRadius: 14, 
    backgroundColor: 'rgba(0, 229, 255, 0.1)', 
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
    justifyContent: 'center', 
    alignItems: 'center', 
    marginRight: 14 
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 16, fontWeight: '800', color: '#ffffff', marginBottom: 2 },
  itemBrand: { fontSize: 13, color: '#94a3b8', marginBottom: 4 },
  
  priceBadgeRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0, 229, 255, 0.1)', 
    paddingHorizontal: 8, 
    paddingVertical: 2, 
    borderRadius: 6, 
    borderWidth: 1, 
    borderColor: 'rgba(0, 229, 255, 0.25)',
    marginTop: 2 
  },
  priceLabel: { fontSize: 11, color: '#94a3b8', marginRight: 5, fontWeight: '500' },
  itemPrice: { fontSize: 14, fontWeight: '900', color: '#00e5ff' },

  noPriceBadgeRow: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(100, 116, 139, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(100, 116, 139, 0.25)',
    marginTop: 2,
  },
  noPriceText: { fontSize: 11, color: '#64748b', fontWeight: '500' },
  
  actions: { flexDirection: 'row', gap: 6 },
  historyBtn: { padding: 8, backgroundColor: 'rgba(56, 189, 248, 0.12)', borderRadius: 10 },
  editBtn: { padding: 8, backgroundColor: 'rgba(16, 185, 129, 0.12)', borderRadius: 10 },
  deleteBtn: { padding: 8, backgroundColor: 'rgba(244, 63, 94, 0.12)', borderRadius: 10 },

  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.75)', padding: 20 },
  modalContent: { backgroundColor: '#0f172a', padding: 24, borderRadius: 20, borderWidth: 1, borderColor: '#1e293b' },
  modalTitle: { fontSize: 20, fontWeight: '800', color: '#ffffff', marginBottom: 16, textAlign: 'center' },
  chartSubtitle: { fontSize: 15, color: '#94a3b8', textAlign: 'center', marginBottom: 14 },
  
  scanActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#00e5ff', paddingVertical: 12, borderRadius: 12, marginBottom: 14 },
  scanActionBtnText: { color: '#000000', fontSize: 15, fontWeight: '800' },
  scanIconBtn: { backgroundColor: 'rgba(0, 229, 255, 0.12)', borderWidth: 1, borderColor: 'rgba(0, 229, 255, 0.4)', justifyContent: 'center', alignItems: 'center', borderRadius: 10, paddingHorizontal: 15 },

  input: { backgroundColor: '#111827', color: '#ffffff', padding: 14, marginBottom: 12, borderRadius: 10, fontSize: 15, fontWeight: '500', borderWidth: 1, borderColor: '#334155' },
  modalActions: { flexDirection: 'row', marginTop: 10 },

  tableContainer: { borderWidth: 1, borderColor: '#1e293b', borderRadius: 12, overflow: 'hidden', marginBottom: 20 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#111827', padding: 12, borderBottomWidth: 1, borderBottomColor: '#1e293b' },
  tableHeaderText: { flex: 1, fontWeight: '700', color: '#ffffff', textAlign: 'center', fontSize: 14 },
  tableRow: { flexDirection: 'row', padding: 12, borderBottomWidth: 1, borderBottomColor: '#1e293b', backgroundColor: '#0f172a' },
  tableCell: { flex: 1, textAlign: 'center', color: '#94a3b8', fontSize: 14 },
  
  emptyContainer: { alignItems: 'center', marginTop: 50, padding: 20 },
  emptyText: { textAlign: 'center', marginTop: 14, color: '#64748b', fontSize: 15 },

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
    backgroundColor: 'rgba(0, 229, 255, 0.75)'
  },
  reticleHint: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 20,
    backgroundColor: 'rgba(0,0,0,0.65)',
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
    backgroundColor: '#e11d48',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24
  },
  cancelScanText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 15
  }
});
