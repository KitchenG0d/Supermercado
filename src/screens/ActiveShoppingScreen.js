import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  Dimensions,
  Platform,
  KeyboardAvoidingView
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import {
  collection,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  serverTimestamp,
  arrayUnion
} from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { lookupProductBarcode } from '../services/productLookupService';

const { width } = Dimensions.get('window');

export default function ActiveShoppingScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [items, setItems] = useState([]);
  const [activeTab, setActiveTab] = useState('cart'); // 'cart' | 'add'
  const [recentAdded, setRecentAdded] = useState(null);

  // Form state
  const [productId, setProductId] = useState('');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [photoUrl, setPhotoUrl] = useState('');

  // Ofertas / Promociones (ej: 2x300, 5x1000)
  const [hasPromo, setHasPromo] = useState(false);
  const [promoQty, setPromoQty] = useState('');
  const [promoPrice, setPromoPrice] = useState('');

  useEffect(() => {
    loadActiveSession();
  }, []);

  const loadActiveSession = async () => {
    try {
      const sessionRef = doc(db, 'active_shopping', 'current_session');
      const docSnap = await getDoc(sessionRef);
      if (docSnap.exists() && docSnap.data().status === 'active') {
        const loadedItems = docSnap.data().items || [];
        setItems(loadedItems);
        if (loadedItems.length === 0) {
          setActiveTab('cart');
        }
      } else {
        await setDoc(sessionRef, { status: 'active', items: [], total: 0 });
      }
    } catch (e) {
      console.log('Error loading session', e);
    }
  };

  const syncSession = async (newItems) => {
    const total = newItems.reduce((acc, item) => acc + (item.subtotal !== undefined ? item.subtotal : (item.price * item.quantity)), 0);
    const sessionRef = doc(db, 'active_shopping', 'current_session');
    await updateDoc(sessionRef, { status: 'active', items: newItems, total, lastUpdatedAt: serverTimestamp() });
  };

  const startScanning = async () => {
    if (!permission || !permission.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert("Permiso Requerido", "Debes otorgar permiso de cámara para poder escanear.");
        return;
      }
    }
    setScanning(true);
  };

  /**
   * Al escanear un código de barras en el carrito de compras:
   * 1. Auto-rellena nombre y marca si ya existen en Firestore o servicios externos.
   * 2. Cambia a la pestaña 'add' para completar precio/cantidad fácilmente.
   */
  const handleBarcodeScanned = async ({ data }) => {
    setScanning(false);
    setActiveTab('add');
    const cleanCode = String(data).trim();
    setProductId(cleanCode);

    try {
      const result = await lookupProductBarcode(cleanCode);

      if (result.isSaved) {
        setName(result.name);
        setBrand(result.brand);
        setPrice('');
        setPromoPrice('');
        setPromoQty('');
        setHasPromo(false);
        return;
      }

      const applyAutocomplete = () => {
        setName(result.name || '');
        setBrand(result.brand || '');
        setPrice('');
        setPromoPrice('');
        setPromoQty('');
        setHasPromo(false);
      };

      const message = result.name 
        ? `El código ${cleanCode} no está guardado en tu inventario.\n\nDetectado en tiendas:\n• Nombre: ${result.name}\n• Marca: ${result.brand || 'Sin marca'}\n\nPresiona OK para autocompletar el nombre y la marca.`
        : `El código ${cleanCode} no está guardado en tu inventario ni en las tiendas asociadas.\n\nPresiona OK para ingresar los datos manualmente.`;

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
    } catch (error) {
      console.error('Error al procesar escaneo:', error);
      Alert.alert("Aviso", "Ingresa los datos y precios manualmente.");
    }
  };

  /**
   * Vista previa dinámica del cálculo de oferta según cantidad y precio
   */
  const getPromoPreview = () => {
    if (!hasPromo) return null;
    const q = parseInt(quantity, 10) || 0;
    const pq = parseInt(promoQty, 10) || 0;
    const pp = parseFloat(promoPrice) || 0;
    const norm = parseFloat(price) || 0;

    if (pq <= 0 || pp <= 0) {
      return 'Ingresa la cantidad y el precio de la oferta (ej: 2 por $300)';
    }

    const packs = Math.floor(q / pq);
    const rem = q % pq;

    if (q <= 0) {
      return `Oferta configurada: ${pq} un. por $${pp.toLocaleString('es-CL')}`;
    }

    if (rem === 0) {
      const sub = packs * pp;
      return `Llevas ${q} un. (${packs} pack de ${pq}): Total $${sub.toLocaleString('es-CL')}`;
    } else {
      if (norm > 0) {
        const sub = (packs * pp) + (rem * norm);
        return `${packs > 0 ? `${packs} pack(s) ($${(packs * pp).toLocaleString('es-CL')}) + ` : ''}${rem} un. normal ($${(rem * norm).toLocaleString('es-CL')}) = Total $${sub.toLocaleString('es-CL')}`;
      } else {
        return `${packs > 0 ? `${packs} pack(s) ($${(packs * pp).toLocaleString('es-CL')}) + ` : ''}${rem} un. restante: Ingresa precio normal unitario ($)`;
      }
    }
  };

  const addItem = async () => {
    const totalQty = parseInt(quantity, 10);
    if (!name.trim()) {
      Alert.alert('Error', 'Ingresa el nombre del producto');
      return;
    }
    if (isNaN(totalQty) || totalQty <= 0) {
      Alert.alert('Error', 'Ingresa una cantidad válida');
      return;
    }

    let finalSubtotal = 0;
    let promoDetails = null;
    const normPrice = parseFloat(price) || 0;
    const pq = parseInt(promoQty, 10) || 0;
    const pp = parseFloat(promoPrice) || 0;

    if (hasPromo) {
      if (pq <= 0 || pp <= 0) {
        Alert.alert('Error', 'Ingresa los datos de la oferta (ej: 2 por $300)');
        return;
      }

      const packs = Math.floor(totalQty / pq);
      const remainder = totalQty % pq;

      // Si sobran unidades que no completan el pack de oferta, se necesita precio normal
      if (remainder > 0 && normPrice <= 0) {
        Alert.alert(
          'Precio normal requerido',
          `Llevas ${totalQty} unidades con oferta ${pq}x$${pp.toLocaleString('es-CL')}. Las ${remainder} unidad(es) sobrante(s) necesitan su precio normal ($).`
        );
        return;
      }

      finalSubtotal = (packs * pp) + (remainder * (normPrice > 0 ? normPrice : (pp / pq)));

      promoDetails = {
        promoQty: pq,
        promoPrice: pp,
        promoText: `${pq}x$${pp.toLocaleString('es-CL')}`,
        packs: packs,
        remainder: remainder
      };
    } else {
      if (normPrice <= 0) {
        Alert.alert('Error', 'Ingresa el precio del producto ($)');
        return;
      }
      finalSubtotal = totalQty * normPrice;
    }

    const finalProductId = productId || Math.random().toString(36).substr(2, 9);

    const newItem = {
      productId: finalProductId,
      name: name.trim(),
      brand: brand.trim(),
      price: normPrice > 0 ? normPrice : (pp / (pq || 1)),
      quantity: totalQty,
      photoUrl,
      subtotal: Math.round(finalSubtotal),
      hasPromo: !!hasPromo,
      promoDetails: promoDetails
    };

    // Actualizar nombre y marca en Firestore
    try {
      const today = new Date();
      const day = String(today.getDate()).padStart(2, '0');
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const year = today.getFullYear();
      const todayFormatted = `${day}-${month}-${year}`;

      const productRef = doc(db, 'products', finalProductId);
      await setDoc(productRef, {
        name: name.trim(),
        brand: brand.trim(),
        photoUrl: photoUrl || '',
        priceHistory: arrayUnion({
          date: todayFormatted,
          price: newItem.price
        })
      }, { merge: true });
    } catch (e) {
      console.log('Error guardando en inventario:', e);
    }

    const newItems = [...items, newItem];
    setItems(newItems);
    syncSession(newItems);

    // Limpiar formulario para el siguiente producto
    setProductId('');
    setName('');
    setBrand('');
    setPrice('');
    setQuantity('1');
    setPhotoUrl('');
    setHasPromo(false);
    setPromoQty('');
    setPromoPrice('');

    // Feedback sutil sin bloquear pantalla y campos listos de inmediato
    setRecentAdded(newItem.name);
    setTimeout(() => {
      setRecentAdded(null);
    }, 2500);
  };

  /**
   * Modificar cantidad de un producto directamente en la lista del carro
   */
  const updateItemQuantity = (index, delta) => {
    const newItems = [...items];
    const item = { ...newItems[index] };
    const currentQty = parseInt(item.quantity, 10) || 1;
    const newQty = Math.max(1, currentQty + delta);
    if (newQty === currentQty) return;

    item.quantity = newQty;
    const normPrice = parseFloat(item.price) || 0;

    if (item.hasPromo && item.promoDetails) {
      const { promoQty, promoPrice } = item.promoDetails;
      const pq = parseInt(promoQty, 10) || 1;
      const pp = parseFloat(promoPrice) || 0;
      const packs = Math.floor(newQty / pq);
      const remainder = newQty % pq;

      item.subtotal = Math.round((packs * pp) + (remainder * (normPrice > 0 ? normPrice : (pp / pq))));
      item.promoDetails = {
        ...item.promoDetails,
        packs,
        remainder
      };
    } else {
      item.subtotal = Math.round(newQty * normPrice);
    }

    newItems[index] = item;
    setItems(newItems);
    syncSession(newItems);
  };

  const removeItem = (index) => {
    const newItems = [...items];
    newItems.splice(index, 1);
    setItems(newItems);
    syncSession(newItems);
  };

  const finalizeShopping = async () => {
    if (items.length === 0) {
      Alert.alert("Error", "No hay productos en el carrito");
      return;
    }

    Alert.alert(
      "Finalizar Compra",
      "¿Deseas tomar una foto de la boleta y finalizar la compra?",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Tomar Foto", onPress: takeReceiptPhoto }
      ]
    );
  };

  const takeReceiptPhoto = async () => {
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.1,
      base64: true,
    });

    if (!result.canceled) {
      saveHistoryWithBase64(result.assets[0].base64);
    }
  };

  const saveHistoryWithBase64 = async (base64Image) => {
    try {
      const base64DataUri = `data:image/jpeg;base64,${base64Image}`;
      const total = items.reduce((acc, item) => acc + item.subtotal, 0);

      const historyRef = doc(collection(db, 'shopping_history'));
      await setDoc(historyRef, {
        date: serverTimestamp(),
        receiptUrl: base64DataUri,
        totalAmount: total,
        items: items
      });

      const sessionRef = doc(db, 'active_shopping', 'current_session');
      await updateDoc(sessionRef, { status: 'none', items: [], total: 0 });
      setItems([]);
      setActiveTab('cart');
      Alert.alert("Éxito", "Compra y boleta guardadas directamente en base de datos");

    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Hubo un problema al guardar la compra.");
    }
  };

  const globalTotal = items.reduce((acc, item) => acc + item.subtotal, 0);
  const totalUnits = items.reduce((acc, it) => acc + (parseInt(it.quantity, 10) || 1), 0);

  const CustomButton = ({ title, onPress, color, icon, textColor, style }) => (
    <TouchableOpacity
      style={[styles.customButton, { backgroundColor: color || '#00e5ff' }, style]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      {icon && <Ionicons name={icon} size={20} color={textColor || (color ? '#fff' : '#000')} style={{ marginRight: 8 }} />}
      <Text style={[styles.customButtonText, { color: textColor || (color ? '#fff' : '#000') }]}>{title}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      {/* Modal de Cámara Profesional con Retícula */}
      <Modal
        visible={scanning}
        animationType="slide"
        onRequestClose={() => setScanning(false)}
      >
        <View style={styles.cameraModalContainer}>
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
              onPress={() => setScanning(false)}
            >
              <Ionicons name="close-circle" size={22} color="#fff" style={{ marginRight: 6 }} />
              <Text style={styles.cancelScanText}>Cancelar Escaneo</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Selector de Pestaña Superior: Separación en dos vistas */}
      <View style={styles.segmentContainer}>
        <TouchableOpacity
          style={[styles.segmentBtn, activeTab === 'cart' && styles.segmentBtnActive]}
          onPress={() => setActiveTab('cart')}
          activeOpacity={0.8}
        >
          <Ionicons
            name={activeTab === 'cart' ? 'cart' : 'cart-outline'}
            size={18}
            color={activeTab === 'cart' ? '#00e5ff' : '#94a3b8'}
            style={{ marginRight: 6 }}
          />
          <Text style={[styles.segmentText, activeTab === 'cart' && styles.segmentTextActive]}>
            Lista del Carro ({items.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.segmentBtn, activeTab === 'add' && styles.segmentBtnActive]}
          onPress={() => setActiveTab('add')}
          activeOpacity={0.8}
        >
          <Ionicons
            name={activeTab === 'add' ? 'add-circle' : 'add-circle-outline'}
            size={18}
            color={activeTab === 'add' ? '#00e5ff' : '#94a3b8'}
            style={{ marginRight: 6 }}
          />
          <Text style={[styles.segmentText, activeTab === 'add' && styles.segmentTextActive]}>
            Agregar Producto
          </Text>
        </TouchableOpacity>
      </View>

      {/* VISTA 1: LISTA DEL CARRO (Ocupa toda la altura de pantalla) */}
      {activeTab === 'cart' ? (
        <View style={styles.cartTabContainer}>
          {/* Banner Resumen de Carrito */}
          <View style={styles.cartSummaryBanner}>
            <View style={styles.cartSummaryLeft}>
              <View style={styles.cartLiveBadge}>
                <View style={styles.livePulseDot} />
                <Text style={styles.cartLiveText}>CARRITO ACTIVO</Text>
              </View>
              <Text style={styles.cartItemsCount}>
                {items.length} {items.length === 1 ? 'producto' : 'productos'} · {totalUnits} un.
              </Text>
            </View>
            <View style={styles.cartSummaryRight}>
              <Text style={styles.cartTotalMiniLabel}>Total en Carro</Text>
              <Text style={styles.cartTotalMiniValue}>${globalTotal.toLocaleString('es-CL')}</Text>
            </View>
          </View>

          {/* Acciones Rápidas del Carro */}
          <View style={styles.cartQuickActions}>
            <TouchableOpacity
              style={styles.cartQuickBtnAdd}
              onPress={() => setActiveTab('add')}
              activeOpacity={0.8}
            >
              <Ionicons name="add-circle" size={17} color="#00e5ff" style={{ marginRight: 6 }} />
              <Text style={styles.cartQuickBtnAddText}>Agregar Manual</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cartQuickBtnScan}
              onPress={startScanning}
              activeOpacity={0.8}
            >
              <Ionicons name="barcode-outline" size={17} color="#000" style={{ marginRight: 6 }} />
              <Text style={styles.cartQuickBtnScanText}>Escanear Código</Text>
            </TouchableOpacity>
          </View>

          {/* Lista de Productos del Carrito a pantalla completa */}
          {items.length === 0 ? (
            <View style={styles.emptyCartContainer}>
              <View style={styles.emptyCartIconWrap}>
                <Ionicons name="cart-outline" size={48} color="#475569" />
              </View>
              <Text style={styles.emptyCartTitle}>Tu carrito está vacío</Text>
              <Text style={styles.emptyCartSubtitle}>
                Escanea códigos de barras o agrega productos manualmente para llevar el total en vivo durante tu compra.
              </Text>
              <TouchableOpacity
                style={styles.emptyAddBtn}
                onPress={() => setActiveTab('add')}
                activeOpacity={0.8}
              >
                <Ionicons name="add-circle" size={19} color="#000" style={{ marginRight: 8 }} />
                <Text style={styles.emptyAddBtnText}>Comenzar a Agregar Productos</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={items}
              keyExtractor={(item, index) => `${item.productId}_${index}`}
              contentContainerStyle={styles.listContent}
              initialNumToRender={10}
              maxToRenderPerBatch={8}
              windowSize={5}
              removeClippedSubviews={Platform.OS === 'android'}
              renderItem={({ item, index }) => (
                <View style={styles.itemCard}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.itemName}>{item.name}</Text>
                    {item.brand ? <Text style={styles.itemBrand}>{item.brand}</Text> : null}

                    {item.hasPromo && item.promoDetails ? (
                      <View style={styles.itemPromoBadgeRow}>
                        <View style={styles.itemPromoTag}>
                          <Ionicons name="pricetag" size={11} color="#fbbf24" style={{ marginRight: 4 }} />
                          <Text style={styles.itemPromoTagText}>Oferta {item.promoDetails.promoText}</Text>
                        </View>
                        <Text style={styles.itemMath}>
                          {item.quantity} un. ({item.promoDetails.packs > 0 ? `${item.promoDetails.packs} pack` : ''}
                          {item.promoDetails.remainder > 0 ? ` + ${item.promoDetails.remainder} norm.` : ''})
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.itemPriceRow}>
                        <Text style={styles.itemMath}>
                          ${item.price?.toLocaleString('es-CL')} c/u
                        </Text>
                      </View>
                    )}

                    {/* Fila inferior: Stepper de cantidad + Subtotal */}
                    <View style={styles.itemBottomRow}>
                      <View style={styles.itemStepper}>
                        <TouchableOpacity
                          style={styles.stepperItemBtn}
                          onPress={() => updateItemQuantity(index, -1)}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="remove" size={16} color="#00e5ff" />
                        </TouchableOpacity>
                        <Text style={styles.stepperItemQty}>{item.quantity}</Text>
                        <TouchableOpacity
                          style={styles.stepperItemBtn}
                          onPress={() => updateItemQuantity(index, 1)}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="add" size={16} color="#00e5ff" />
                        </TouchableOpacity>
                      </View>

                      <Text style={styles.itemSubtotal}>
                        ${item.subtotal?.toLocaleString('es-CL')}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity style={styles.deleteBtn} onPress={() => removeItem(index)}>
                    <Ionicons name="trash-outline" size={18} color="#f43f5e" />
                  </TouchableOpacity>
                </View>
              )}
            />
          )}

          {/* Pie de Pantalla con Total a Pagar y Botón de Checkout */}
          <View style={styles.footer}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total a Pagar</Text>
              <Text style={styles.totalValue}>${globalTotal.toLocaleString('es-CL')}</Text>
            </View>
            <CustomButton
              title="Finalizar Compra"
              onPress={finalizeShopping}
              color="#10b981"
              textColor="#fff"
              icon="checkmark-done-circle"
            />
          </View>
        </View>
      ) : (
        /* VISTA 2: FORMULARIO AMPLIO PARA AGREGAR PRODUCTOS */
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
        >
          <ScrollView
            style={styles.addTabContainer}
            contentContainerStyle={styles.addScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
          {/* Barra de Estado Mini del Carro */}
          <View style={styles.addCartMiniBar}>
            <View style={styles.addCartMiniBarLeft}>
              <Ionicons name="cart" size={18} color="#00e5ff" style={{ marginRight: 8 }} />
              <Text style={styles.addCartMiniBarText}>
                Carro: <Text style={{ color: '#00e5ff', fontWeight: '800' }}>{items.length} prod.</Text> (${globalTotal.toLocaleString('es-CL')})
              </Text>
            </View>
            <TouchableOpacity
              style={styles.addCartMiniBarBtn}
              onPress={() => setActiveTab('cart')}
              activeOpacity={0.8}
            >
              <Text style={styles.addCartMiniBarBtnText}>Ver Lista del Carro →</Text>
            </TouchableOpacity>
          </View>

          {/* Feedback sutil no bloqueante */}
          {recentAdded ? (
            <View style={styles.addedFeedbackBar}>
              <Ionicons name="checkmark-circle" size={16} color="#10b981" style={{ marginRight: 6 }} />
              <Text style={styles.addedFeedbackText}>"{recentAdded}" agregado al carro</Text>
            </View>
          ) : null}

          <View style={styles.formCard}>
            <CustomButton
              title="Escanear Código de Barras"
              onPress={startScanning}
              icon="barcode-outline"
              color="#00e5ff"
              textColor="#000"
            />

            <View style={{ height: 16 }} />

            <Text style={styles.fieldLabel}>Nombre del Producto</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: Leche Entera 1L"
              placeholderTextColor="#64748b"
              value={name}
              onChangeText={setName}
            />

            <Text style={styles.fieldLabel}>Marca (Opcional)</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej: Colun, Soprole"
              placeholderTextColor="#64748b"
              value={brand}
              onChangeText={setBrand}
            />

            <View style={styles.row}>
              <View style={styles.flex1}>
                <Text style={styles.fieldLabel}>Precio Normal ($)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ej: 1190"
                  placeholderTextColor="#64748b"
                  value={price}
                  onChangeText={setPrice}
                  keyboardType="numeric"
                />
              </View>

              <View style={{ width: 12 }} />

              <View style={styles.flex1}>
                <Text style={styles.fieldLabel}>Cantidad</Text>
                <View style={styles.formStepper}>
                  <TouchableOpacity
                    style={styles.formStepperBtn}
                    onPress={() => {
                      const q = Math.max(1, (parseInt(quantity, 10) || 1) - 1);
                      setQuantity(q.toString());
                    }}
                  >
                    <Ionicons name="remove" size={18} color="#00e5ff" />
                  </TouchableOpacity>
                  <TextInput
                    style={styles.formStepperInput}
                    value={quantity}
                    onChangeText={setQuantity}
                    keyboardType="numeric"
                  />
                  <TouchableOpacity
                    style={styles.formStepperBtn}
                    onPress={() => {
                      const q = (parseInt(quantity, 10) || 0) + 1;
                      setQuantity(q.toString());
                    }}
                  >
                    <Ionicons name="add" size={18} color="#00e5ff" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Interruptor de Oferta / Promoción */}
            <TouchableOpacity
              style={[styles.promoToggleBtn, hasPromo && styles.promoToggleBtnActive]}
              onPress={() => setHasPromo(!hasPromo)}
              activeOpacity={0.8}
            >
              <Ionicons
                name={hasPromo ? "pricetag" : "pricetag-outline"}
                size={18}
                color={hasPromo ? "#fbbf24" : "#64748b"}
              />
              <Text style={[styles.promoToggleText, hasPromo && styles.promoToggleTextActive]}>
                {hasPromo ? "Oferta activada (Ej: 2x300, 5x1000)" : "¿Tiene oferta? (Ej: 2x300, 5x1000)"}
              </Text>
              <Ionicons
                name={hasPromo ? "checkbox" : "square-outline"}
                size={20}
                color={hasPromo ? "#fbbf24" : "#64748b"}
              />
            </TouchableOpacity>

            {/* Campos de Oferta cuando está activada */}
            {hasPromo && (
              <View style={styles.promoBox}>
                <Text style={styles.promoBoxTitle}>Configurar Oferta:</Text>
                <View style={styles.promoRow}>
                  <View style={styles.flex1}>
                    <Text style={styles.inputMiniLabel}>Cant. Oferta</Text>
                    <TextInput
                      style={styles.promoInput}
                      placeholder="Ej: 2"
                      placeholderTextColor="#64748b"
                      value={promoQty}
                      onChangeText={setPromoQty}
                      keyboardType="numeric"
                    />
                  </View>

                  <Text style={styles.promoMultiplierText}>x</Text>

                  <View style={styles.flex1}>
                    <Text style={styles.inputMiniLabel}>Precio Oferta ($)</Text>
                    <TextInput
                      style={styles.promoInput}
                      placeholder="Ej: 300"
                      placeholderTextColor="#64748b"
                      value={promoPrice}
                      onChangeText={setPromoPrice}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                {/* Vista previa de cálculo */}
                {getPromoPreview() ? (
                  <Text style={styles.promoPreviewText}>💡 {getPromoPreview()}</Text>
                ) : null}
              </View>
            )}

            <View style={{ height: 8 }} />

            <CustomButton
              title="Agregar al Carrito"
              onPress={addItem}
              color="#00e5ff"
              textColor="#000"
              icon="add-circle"
            />
          </View>

          {/* Botón secundario para volver a ver la lista del carro */}
          <TouchableOpacity
            style={styles.goToCartBtn}
            onPress={() => setActiveTab('cart')}
            activeOpacity={0.8}
          >
            <Ionicons name="cart-outline" size={20} color="#00e5ff" style={{ marginRight: 8 }} />
            <Text style={styles.goToCartBtnText}>
              Ver Lista del Carro ({items.length} {items.length === 1 ? 'producto' : 'productos'})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#070b15' },

  // Selector de Pestaña Superior
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: '#0b1120',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 10,
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
  },
  segmentBtnActive: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.35)',
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  segmentText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#94a3b8',
  },
  segmentTextActive: {
    color: '#00e5ff',
    fontWeight: '800',
  },

  // Contenedor de la Pestaña Carrito
  cartTabContainer: {
    flex: 1,
  },

  // Banner Resumen Carrito
  cartSummaryBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
  },
  cartSummaryLeft: {
    flex: 1,
  },
  cartLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 4,
  },
  livePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00e5ff',
    marginRight: 6,
  },
  cartLiveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#00e5ff',
    letterSpacing: 0.5,
  },
  cartItemsCount: {
    fontSize: 12.5,
    color: '#94a3b8',
    fontWeight: '500',
  },
  cartSummaryRight: {
    alignItems: 'flex-end',
  },
  cartTotalMiniLabel: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
    marginBottom: 1,
  },
  cartTotalMiniValue: {
    fontSize: 22,
    fontWeight: '900',
    color: '#00e5ff',
  },

  // Acciones Rápidas del Carro
  cartQuickActions: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  cartQuickBtnAdd: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0f172a',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
  },
  cartQuickBtnAddText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#00e5ff',
  },
  cartQuickBtnScan: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00e5ff',
    paddingVertical: 10,
    borderRadius: 12,
  },
  cartQuickBtnScanText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },

  // Empty State del Carro
  emptyCartContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emptyCartIconWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  emptyCartTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptyCartSubtitle: {
    fontSize: 13.5,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 22,
  },
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#00e5ff',
    paddingVertical: 13,
    paddingHorizontal: 22,
    borderRadius: 14,
  },
  emptyAddBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#000000',
  },

  // Escáner en Modal con Retícula
  cameraModalContainer: { flex: 1, backgroundColor: '#000000' },
  reticleContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  reticleBox: {
    width: width * 0.75,
    height: width * 0.55,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  reticleCorner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: '#00e5ff',
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 10,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 10,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 10,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 10,
  },
  reticleLaser: {
    width: '90%',
    height: 2,
    backgroundColor: 'rgba(0, 229, 255, 0.75)',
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
    overflow: 'hidden',
  },
  cameraControls: {
    position: 'absolute',
    bottom: 40,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  cancelScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e11d48',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
  },
  cancelScanText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 15,
  },

  // Custom Button
  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 14, 
    borderRadius: 14,
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3
  },
  customButtonText: { fontSize: 15, fontWeight: '800' },

  // Pestaña Agregar
  addTabContainer: { flex: 1 },
  addScrollContent: { paddingBottom: 260 },

  // Mini barra de estado del carrito
  addCartMiniBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  addCartMiniBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addCartMiniBarText: {
    fontSize: 13,
    color: '#94a3b8',
    fontWeight: '500',
  },
  addCartMiniBarBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  addCartMiniBarBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#00e5ff',
  },

  // Feedback Bar
  addedFeedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: '#10b981',
    marginHorizontal: 16,
    marginBottom: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  addedFeedbackText: {
    color: '#10b981',
    fontSize: 13,
    fontWeight: '700',
  },

  // Form Card
  formCard: { 
    backgroundColor: '#0f172a', 
    marginHorizontal: 16, 
    marginTop: 6,
    marginBottom: 14,
    padding: 18, 
    borderRadius: 18, 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#94a3b8', marginBottom: 6 },
  inputMiniLabel: { fontSize: 11, fontWeight: '700', color: '#fbbf24', marginBottom: 4, textAlign: 'center' },
  input: { 
    backgroundColor: '#070b15', 
    color: '#ffffff', 
    padding: 12, 
    marginBottom: 12, 
    borderRadius: 10, 
    fontSize: 14.5, 
    fontWeight: '500', 
    borderWidth: 1, 
    borderColor: '#334155' 
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 },
  flex1: { flex: 1 },

  // Form Stepper
  formStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#070b15',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  formStepperBtn: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formStepperInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    paddingVertical: 10,
  },

  // Ofertas / Promociones
  promoToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#070b15',
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 12,
    borderRadius: 10,
    marginVertical: 10
  },
  promoToggleBtnActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: '#f59e0b'
  },
  promoToggleText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#94a3b8',
    marginLeft: 8
  },
  promoToggleTextActive: {
    color: '#fbbf24',
    fontWeight: '700'
  },
  promoBox: {
    backgroundColor: '#070b15',
    borderWidth: 1.5,
    borderColor: '#f59e0b',
    padding: 12,
    borderRadius: 12,
    marginBottom: 14
  },
  promoBoxTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fbbf24',
    marginBottom: 6
  },
  promoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  promoMultiplierText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#fbbf24',
    marginTop: 14
  },
  promoInput: {
    backgroundColor: '#0f172a',
    color: '#ffffff',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#f59e0b',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center'
  },
  promoPreviewText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#fbbf24',
    marginTop: 8,
    lineHeight: 16
  },

  // Botón secundario ir al carro
  goToCartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
    backgroundColor: '#0f172a',
  },
  goToCartBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#00e5ff',
  },

  // FlatList de Productos en Carrito
  listContent: { paddingHorizontal: 16, paddingBottom: 16 },
  itemCard: { 
    backgroundColor: '#0f172a', 
    padding: 14, 
    borderRadius: 16, 
    marginBottom: 10, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: '#1e293b',
    borderLeftWidth: 4,
    borderLeftColor: '#00e5ff'
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 15.5, fontWeight: '800', color: '#ffffff', marginBottom: 2, lineHeight: 20 },
  itemBrand: { fontSize: 12.5, color: '#94a3b8', marginBottom: 4 },
  itemPromoBadgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  itemPromoTag: { backgroundColor: 'rgba(245, 158, 11, 0.18)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, flexDirection: 'row', alignItems: 'center' },
  itemPromoTagText: { fontSize: 11, fontWeight: '700', color: '#fbbf24' },
  itemPriceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  itemMath: { fontSize: 12.5, color: '#94a3b8', fontWeight: '500' },
  
  // Fila inferior de cada tarjeta (stepper + subtotal)
  itemBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  itemStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#070b15',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  stepperItemBtn: {
    padding: 4,
  },
  stepperItemQty: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#ffffff',
    paddingHorizontal: 10,
  },
  itemSubtotal: { fontSize: 17, fontWeight: '900', color: '#00e5ff' },
  deleteBtn: { padding: 9, backgroundColor: 'rgba(244, 63, 94, 0.12)', borderRadius: 10, marginLeft: 10 },

  // Footer
  footer: { 
    backgroundColor: '#0f172a', 
    padding: 16, 
    borderTopLeftRadius: 24, 
    borderTopRightRadius: 24, 
    borderTopWidth: 1, 
    borderTopColor: '#1e293b',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  totalLabel: { fontSize: 15, color: '#94a3b8', fontWeight: '600' },
  totalValue: { fontSize: 26, fontWeight: '900', color: '#00e5ff' },
});
