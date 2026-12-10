import React, { useState, useEffect, useMemo, useCallback, memo } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  FlatList, 
  TouchableOpacity, 
  Modal, 
  TextInput, 
  Alert, 
  ActivityIndicator, 
  KeyboardAvoidingView, 
  Platform, 
  Dimensions,
  ScrollView 
} from 'react-native';
import { doc, setDoc, deleteDoc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { Notifications } from '../utils/notifications';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { subscribeToCollection, getCachedData, preprocessItem } from '../utils/inventoryCache';
import { lookupProductBarcode } from '../services/productLookupService';

const { width, height } = Dimensions.get('window');

// -------------------------------------------------------------
// Componente Memoizado de Tarjeta del Inventario Actual
// -------------------------------------------------------------
const InventoryCard = memo(({ item, accentColor, onEdit, onDelete, todayTime }) => {
  let expStatus = { label: 'Sin vencimiento', color: '#64748b', isExpired: false };
  
  if (item.expirationDate && item._expTime && item._expTime !== Infinity) {
    const diffDays = Math.round((item._expTime - todayTime) / 86400000);
    if (diffDays < 0) {
      expStatus = { label: `Vencido (${Math.abs(diffDays)}d)`, color: '#f43f5e', isExpired: true };
    } else if (diffDays <= 30) {
      expStatus = { label: `Vence en ${diffDays}d`, color: '#f59e0b', isExpired: false };
    } else if (diffDays <= 90) {
      expStatus = { label: `Vence en ${diffDays}d`, color: '#38bdf8', isExpired: false };
    } else {
      expStatus = { label: `Vence: ${item.expirationDate}`, color: '#10b981', isExpired: false };
    }
  }

  return (
    <TouchableOpacity 
      style={[styles.itemCard, { borderLeftWidth: 4, borderLeftColor: expStatus.isExpired ? '#f43f5e' : accentColor }]} 
      onPress={() => onEdit(item)} 
      activeOpacity={0.85}
    >
      <View style={[styles.iconContainer, { backgroundColor: accentColor + '18', borderColor: accentColor + '30', borderWidth: 1 }]}>
        <Ionicons name="cube-outline" size={22} color={accentColor} />
      </View>
      
      <View style={styles.itemInfo}>
        <Text style={styles.itemName}>{item.name}</Text>
        {item.brand ? <Text style={styles.itemBrand} numberOfLines={1}>{item.brand}</Text> : null}
        
        <View style={styles.metaRow}>
          <View style={styles.qtyBadge}>
            <Text style={styles.qtyText}>Cant: {item.quantity}</Text>
          </View>

          {item.expirationDate ? (
            <View style={[styles.expBadge, { backgroundColor: expStatus.color + '18', borderColor: expStatus.color + '55' }]}>
              <Ionicons 
                name={expStatus.isExpired ? "alert-circle" : "calendar-outline"} 
                size={13} 
                color={expStatus.color} 
                style={{ marginRight: 4 }} 
              />
              <Text style={[styles.expBadgeText, { color: expStatus.color }]}>
                {expStatus.label}
              </Text>
            </View>
          ) : (
            <View style={[styles.expBadge, { backgroundColor: 'rgba(100, 116, 139, 0.12)', borderColor: 'rgba(100, 116, 139, 0.25)' }]}>
              <Text style={[styles.expBadgeText, { color: '#94a3b8' }]}>Sin fecha</Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity onPress={() => onEdit(item)} style={styles.editBtn}>
          <Ionicons name="pencil" size={17} color={accentColor} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onDelete(item)} style={styles.deleteBtn}>
          <Ionicons name="trash" size={17} color="#f43f5e" />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
});

// -------------------------------------------------------------
// Componente Memoizado de Tarjeta del Catálogo de Productos
// -------------------------------------------------------------
const CatalogCard = memo(({ item, accentColor, onSelect }) => {
  return (
    <TouchableOpacity 
      style={styles.catalogItemCard}
      onPress={() => onSelect(item)}
      activeOpacity={0.8}
    >
      <View style={styles.catalogItemIcon}>
        <Ionicons name="pricetag-outline" size={20} color="#00e5ff" />
      </View>
      <View style={styles.catalogItemTextContainer}>
        <Text style={styles.catalogItemName}>{item.name}</Text>
        <Text style={styles.catalogItemMeta} numberOfLines={1}>
          {item.brand ? item.brand : 'Sin marca registrada'}
        </Text>
      </View>
      <View style={[styles.selectBadge, { borderColor: accentColor + '60' }]}>
        <Ionicons name="calendar" size={14} color={accentColor} style={{ marginRight: 4 }} />
        <Text style={[styles.selectBadgeText, { color: accentColor }]}>Elegir</Text>
      </View>
    </TouchableOpacity>
  );
});

export default function LocationInventoryScreen({ route }) {
  const { location } = route.params; // 'casa' or 'campo'
  const collectionName = `inventory_${location}`;
  const accentColor = location === 'casa' ? '#10b981' : '#f59e0b';
  const locationTitle = location === 'casa' ? 'Casa' : 'Campo';

  // Inicio instantáneo con datos cacheados si existen
  const initialData = getCachedData(collectionName);
  const initialCatalog = getCachedData('products');

  const [inventory, setInventory] = useState(initialData || []);
  const [catalogProducts, setCatalogProducts] = useState(initialCatalog || []);
  const [loading, setLoading] = useState(!initialData);
  const [searchQuery, setSearchQuery] = useState('');

  // Modal Unificado: modo 'catalog' (seleccionar de la lista) o modo 'form' (ingresar vencimiento)
  const [modalVisible, setModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState('catalog'); // 'catalog' | 'form'
  const [isEditing, setIsEditing] = useState(false);
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');

  // Cámara y escaneo
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  // Campos del formulario
  const [docId, setDocId] = useState('');
  const [barcodeId, setBarcodeId] = useState('');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [expirationDate, setExpirationDate] = useState(''); // DD-MM-AAAA
  const [existingNotificationIds, setExistingNotificationIds] = useState([]);

  // Timestamp de hoy normalizado para cálculos ultrarrápidos
  const todayTime = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now.getTime();
  }, []);

  // Filtro de estado: 'all' | 'expiring' | 'expired'
  const [filterStatus, setFilterStatus] = useState('all');

  // Conteo de estados de caducidad para banners y chips
  const statusCounts = useMemo(() => {
    let expiring = 0;
    let expired = 0;
    for (const item of inventory) {
      if (item.expirationDate && item._expTime && item._expTime !== Infinity) {
        const diffDays = Math.round((item._expTime - todayTime) / 86400000);
        if (diffDays < 0) {
          expired++;
        } else if (diffDays <= 30) {
          expiring++;
        }
      }
    }
    return { total: inventory.length, expiring, expired };
  }, [inventory, todayTime]);

  // 1. Suscripción ultrarrápida al inventario de la ubicación con caché en memoria
  useEffect(() => {
    const unsubscribe = subscribeToCollection(collectionName, (items) => {
      setInventory(items);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [collectionName]);

  // 2. Suscripción al catálogo global de productos
  useEffect(() => {
    const unsubscribe = subscribeToCollection('products', (prods) => {
      setCatalogProducts(prods);
    });
    return () => unsubscribe();
  }, []);

  // Parse DD-MM-AAAA to JS Date
  const parseDate = useCallback((dateStr) => {
    if (!dateStr) return new Date(NaN);
    const parts = dateStr.split(/[-/]/);
    if (parts.length === 3) {
      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const year = parseInt(parts[2], 10);
      return new Date(year, month, day);
    }
    return new Date(NaN);
  }, []);

  // Abrir Modal en modo Catálogo (Carga en 0ms)
  const openAddFlow = useCallback(() => {
    setCatalogSearchQuery('');
    setIsEditing(false);
    setModalMode('catalog');
    setModalVisible(true);
  }, []);

  // Al seleccionar un producto del catálogo, transición instantánea (0ms) a modo Formulario
  const handleSelectCatalogProduct = useCallback((prod) => {
    setDocId('');
    setBarcodeId(prod.id || prod.barcode || '');
    setName(prod.name || '');
    setBrand(prod.brand || '');
    setQuantity('1');
    setExpirationDate('');
    setExistingNotificationIds([]);
    setIsEditing(false);
    setModalMode('form'); // Cambio inmediato de vista sin desmontar modal
  }, []);

  // Crear producto manual o no listado
  const handleOpenManualForm = useCallback(() => {
    setDocId('');
    setBarcodeId('');
    setName(catalogSearchQuery.trim());
    setBrand('');
    setQuantity('1');
    setExpirationDate('');
    setExistingNotificationIds([]);
    setIsEditing(false);
    setModalMode('form');
  }, [catalogSearchQuery]);

  // Abrir formulario para editar un producto existente
  const handleOpenEditForm = useCallback((item) => {
    setDocId(item.id);
    setBarcodeId(item.barcode || '');
    setName(item.name || '');
    setBrand(item.brand || '');
    setQuantity(item.quantity?.toString() || '1');
    setExpirationDate(item.expirationDate || '');
    setExistingNotificationIds(item.notificationIds || []);
    setIsEditing(true);
    setModalMode('form');
    setModalVisible(true);
  }, []);

  // Sumar meses a la fecha de hoy (+1 mes, +3 meses, +6 meses, +1 año)
  const addMonthsToToday = useCallback((months) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    setExpirationDate(`${day}-${month}-${year}`);
  }, []);

  // Ajustar cantidad rápida
  const changeQuantity = useCallback((delta) => {
    setQuantity((prev) => {
      const cur = parseInt(prev, 10) || 1;
      return String(Math.max(1, cur + delta));
    });
  }, []);

  // Iniciar escaneo de cámara
  const startScanning = useCallback(async () => {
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
      }, 150);
    } catch (err) {
      console.log('Error solicitando permisos de cámara:', err);
    }
  }, [permission, requestPermission]);

  // Manejador de código escaneado con búsqueda en múltiples tiendas y catálogos
  const handleBarcodeScanned = useCallback(async ({ data }) => {
    if (!data || !scanning) return;
    setScanning(false);
    const cleanCode = String(data).trim();
    setBarcodeId(cleanCode);

    // Consultar el servicio multi-tienda (Firestore, OpenFoodFacts, Go-UPC, OpenProducts, OpenBeauty, UPCitemdb)
    const result = await lookupProductBarcode(cleanCode);

    if (result.isSaved) {
      // Ya registrado en Firestore: abrir directamente
      setName(result.name);
      setBrand(result.brand);
      setDocId('');
      setQuantity('1');
      setExpirationDate('');
      setExistingNotificationIds([]);
      setIsEditing(false);
      setModalMode('form');
      setTimeout(() => setModalVisible(true), 150);
      return;
    }

    // Al presionar OK: autocompletar nombre y marca y abrir formulario
    const applyAutocomplete = () => {
      setName(result.name || '');
      setBrand(result.brand || '');
      setDocId('');
      setQuantity('1');
      setExpirationDate('');
      setExistingNotificationIds([]);
      setIsEditing(false);
      setModalMode('form');
      setTimeout(() => setModalVisible(true), 150);
    };

    const message = result.name 
      ? `El código ${cleanCode} no está guardado en tu inventario.\n\nDetectado en tiendas:\n• Nombre: ${result.name}\n• Marca: ${result.brand || 'Sin marca'}\n\nPresiona OK para autocompletar el nombre y la marca.`
      : `El código ${cleanCode} no está guardado en el inventario ni en las tiendas asociadas.\n\nPresiona OK para ingresar los datos manualmente.`;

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
  }, [scanning]);

  // Programación de notificaciones de vencimiento
  const scheduleNotifications = useCallback(async (expDateStr, prodName) => {
    const expDate = parseDate(expDateStr);
    if (isNaN(expDate.getTime())) return [];

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const daysUntilExp = Math.round((expDate.getTime() - now.getTime()) / 86400000);

    const notificationIds = [];
    const triggerDays = [90, 60, 30];

    for (let days of triggerDays) {
      if (daysUntilExp > days) {
        const triggerDate = new Date(expDate);
        triggerDate.setDate(triggerDate.getDate() - days);
        
        if (triggerDate > now) {
          try {
            const id = await Notifications.scheduleNotificationAsync({
              content: {
                title: `[${locationTitle}] Producto por vencer ⚠️`,
                body: `El producto '${prodName}' en tu Inventario ${locationTitle} vencerá el '${expDateStr}'. Consúmelo a tiempo.`,
              },
              trigger: { 
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date: triggerDate,
                channelId: 'default' 
              },
            });
            notificationIds.push(id);
          } catch (e) {
            console.log("Error scheduling notification", e);
          }
        }
      }
    }
    return notificationIds;
  }, [locationTitle, parseDate]);

  const cancelNotifications = useCallback(async (ids) => {
    for (let id of ids) {
      try {
        await Notifications.cancelScheduledNotificationAsync(id);
      } catch (e) {
        console.log("Error cancelling notification", e);
      }
    }
  }, []);

  // Proceder con el guardado en Firestore
  const proceedSave = useCallback(async (notifIds) => {
    const id = docId || Math.random().toString(36).substr(2, 9);
    try {
      const cleanName = name.trim();
      const cleanBrand = brand.trim() || '';
      const cleanExp = expirationDate.trim();
      const numQty = parseInt(quantity, 10) || 1;

      await setDoc(doc(db, collectionName, id), {
        name: cleanName,
        brand: cleanBrand,
        quantity: numQty,
        expirationDate: cleanExp,
        notificationIds: notifIds,
        barcode: barcodeId.trim(),
        updatedAt: new Date().toISOString()
      }, { merge: true });

      setModalVisible(false);
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "No se pudo guardar el producto en el inventario.");
    }
  }, [docId, name, brand, expirationDate, quantity, barcodeId, collectionName]);

  // Guardar producto
  const saveItem = useCallback(async () => {
    if (!name.trim()) {
      Alert.alert("Error", "El nombre del producto es obligatorio.");
      return;
    }

    let newNotificationIds = existingNotificationIds;

    if (expirationDate.trim()) {
      const expDate = parseDate(expirationDate);
      if (isNaN(expDate.getTime())) {
        Alert.alert("Formato Inválido", "La fecha de vencimiento debe tener el formato DD-MM-AAAA.");
        return;
      }
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const daysUntilExp = Math.round((expDate.getTime() - now.getTime()) / 86400000);

      if (daysUntilExp < 0) {
        Alert.alert(
          "Producto Vencido", 
          "La fecha ingresada ya caducó. ¿Deseas guardarlo de todas formas?",
          [
            { text: "Modificar fecha", style: "cancel" },
            { 
              text: "Guardar igual", 
              onPress: async () => {
                if (existingNotificationIds.length > 0) {
                  await cancelNotifications(existingNotificationIds);
                }
                proceedSave([]);
              }
            }
          ]
        );
        return;
      }

      if (daysUntilExp < 90 && daysUntilExp >= 0) {
        Alert.alert(
          "Vencimiento Próximo",
          `Este producto vencerá en ${daysUntilExp} días (menos de 3 meses). ¿Deseas guardarlo?`,
          [
            { text: "Cancelar", style: "cancel" },
            { 
              text: "Confirmar y Guardar", 
              onPress: async () => {
                if (existingNotificationIds.length > 0) {
                  await cancelNotifications(existingNotificationIds);
                }
                const notifs = await scheduleNotifications(expirationDate, name.trim());
                proceedSave(notifs);
              } 
            }
          ]
        );
        return;
      }

      if (existingNotificationIds.length > 0) {
        await cancelNotifications(existingNotificationIds);
      }
      newNotificationIds = await scheduleNotifications(expirationDate, name.trim());
    }

    proceedSave(newNotificationIds);
  }, [name, expirationDate, existingNotificationIds, parseDate, cancelNotifications, scheduleNotifications, proceedSave]);

  // Eliminar producto
  const deleteItem = useCallback(async (item) => {
    Alert.alert("Eliminar Producto", `¿Seguro que deseas eliminar "${item.name}" de ${locationTitle}?`, [
      { text: "Cancelar", style: "cancel" },
      { 
        text: "Eliminar", 
        style: "destructive", 
        onPress: async () => {
          if (item.notificationIds && item.notificationIds.length > 0) {
            await cancelNotifications(item.notificationIds);
          }
          await deleteDoc(doc(db, collectionName, item.id));
        }
      }
    ]);
  }, [locationTitle, cancelNotifications, collectionName]);

  // -----------------------------------------------------------------
  // Filtros y Ordenamiento Ultra-optimizados con useMemo (O(1) por item)
  // -----------------------------------------------------------------
  const filteredInventory = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return inventory
      .filter(item => {
        if (q && item._searchKey && !item._searchKey.includes(q)) return false;
        if (filterStatus === 'expiring') {
          if (!item.expirationDate || !item._expTime || item._expTime === Infinity) return false;
          const diffDays = Math.round((item._expTime - todayTime) / 86400000);
          return diffDays >= 0 && diffDays <= 30;
        }
        if (filterStatus === 'expired') {
          if (!item.expirationDate || !item._expTime || item._expTime === Infinity) return false;
          const diffDays = Math.round((item._expTime - todayTime) / 86400000);
          return diffDays < 0;
        }
        return true;
      })
      .sort((a, b) => {
        const timeA = a._expTime ?? Infinity;
        const timeB = b._expTime ?? Infinity;
        if (timeA !== timeB) return timeA - timeB;
        return (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' });
      });
  }, [inventory, searchQuery, filterStatus, todayTime]);

  const filteredCatalog = useMemo(() => {
    if (!modalVisible || modalMode !== 'catalog') return [];
    const q = catalogSearchQuery.toLowerCase().trim();
    return catalogProducts
      .filter(item => !q || (item._searchKey && item._searchKey.includes(q)))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' }));
  }, [catalogProducts, catalogSearchQuery, modalVisible, modalMode]);

  // Renders estables para FlatLists
  const renderInventoryItem = useCallback(({ item }) => (
    <InventoryCard 
      item={item} 
      accentColor={accentColor} 
      onEdit={handleOpenEditForm} 
      onDelete={deleteItem} 
      todayTime={todayTime}
    />
  ), [accentColor, handleOpenEditForm, deleteItem, todayTime]);

  const renderCatalogItem = useCallback(({ item }) => (
    <CatalogCard 
      item={item} 
      accentColor={accentColor} 
      onSelect={handleSelectCatalogProduct} 
    />
  ), [accentColor, handleSelectCatalogProduct]);

  const keyExtractor = useCallback((item) => item.id, []);

  const CustomButton = ({ title, onPress, color, icon, outlined, textColor }) => (
    <TouchableOpacity 
      style={[
        styles.customButton, 
        outlined ? styles.outlinedButton : { backgroundColor: color || accentColor },
        outlined && { borderColor: color || '#f43f5e' }
      ]} 
      onPress={onPress}
      activeOpacity={0.8}
    >
      {icon && (
        <Ionicons 
          name={icon} 
          size={20} 
          color={outlined ? (color || '#f43f5e') : (textColor || '#fff')} 
          style={{ marginRight: 8 }} 
        />
      )}
      <Text style={[styles.customButtonText, outlined ? { color: color || '#f43f5e' } : { color: textColor || '#fff' }]}>
        {title}
      </Text>
    </TouchableOpacity>
  );

  if (loading && inventory.length === 0) {
    return <View style={styles.center}><ActivityIndicator size="large" color={accentColor} /></View>;
  }

  return (
    <View style={styles.container}>
      
      {/* 1. Modal de Cámara para Escaneo Profesional con Retícula */}
      <Modal
        visible={scanning}
        animationType="slide"
        onRequestClose={() => {
          setScanning(false);
          setTimeout(() => setModalVisible(true), 150);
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
                setTimeout(() => setModalVisible(true), 150);
              }}
            >
              <Ionicons name="close-circle" size={22} color="#fff" style={{ marginRight: 6 }} />
              <Text style={styles.cancelScanText}>Cancelar Escaneo</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 2. Cabecera y Resumen de Estado de la Ubicación */}
      <View style={styles.header}>
        {/* Banner de Ubicación y Contadores */}
        <View style={styles.locationBanner}>
          <View style={styles.locationBannerLeft}>
            <View style={[styles.locationBadge, { backgroundColor: accentColor + '18', borderColor: accentColor + '35' }]}>
              <Ionicons name={location === 'casa' ? 'home' : 'leaf'} size={15} color={accentColor} style={{ marginRight: 6 }} />
              <Text style={[styles.locationBadgeText, { color: accentColor }]}>
                {locationTitle}
              </Text>
            </View>
            <Text style={styles.locationSubtitle}>
              {statusCounts.total} {statusCounts.total === 1 ? 'producto' : 'productos'} en despensa
            </Text>
          </View>
          <View style={styles.statPillsRow}>
            {statusCounts.expiring > 0 && (
              <View style={[styles.statPill, { backgroundColor: 'rgba(245, 158, 11, 0.15)', borderColor: 'rgba(245, 158, 11, 0.3)' }]}>
                <Ionicons name="time" size={11} color="#f59e0b" style={{ marginRight: 4 }} />
                <Text style={[styles.statPillText, { color: '#fbbf24' }]}>{statusCounts.expiring} por vencer</Text>
              </View>
            )}
            {statusCounts.expired > 0 && (
              <View style={[styles.statPill, { backgroundColor: 'rgba(244, 63, 94, 0.15)', borderColor: 'rgba(244, 63, 94, 0.3)' }]}>
                <Ionicons name="alert-circle" size={11} color="#f43f5e" style={{ marginRight: 4 }} />
                <Text style={[styles.statPillText, { color: '#f43f5e' }]}>{statusCounts.expired} vencidos</Text>
              </View>
            )}
          </View>
        </View>

        {/* Buscador */}
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color="#64748b" style={{ marginRight: 8 }} />
          <TextInput 
            style={styles.searchInput} 
            placeholder={`Buscar en ${locationTitle}...`} 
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

        {/* Chips de Filtro Rápido */}
        <View style={styles.filterChipsRow}>
          <TouchableOpacity 
            style={[styles.filterChip, filterStatus === 'all' && [styles.filterChipActive, { borderColor: accentColor, backgroundColor: accentColor + '18' }]]}
            onPress={() => setFilterStatus('all')}
          >
            <Text style={[styles.filterChipText, filterStatus === 'all' && { color: accentColor, fontWeight: '800' }]}>
              Todos ({statusCounts.total})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.filterChip, filterStatus === 'expiring' && [styles.filterChipActive, { borderColor: '#f59e0b', backgroundColor: 'rgba(245, 158, 11, 0.18)' }]]}
            onPress={() => setFilterStatus('expiring')}
          >
            <Ionicons name="time-outline" size={13} color={filterStatus === 'expiring' ? '#fbbf24' : '#94a3b8'} style={{ marginRight: 4 }} />
            <Text style={[styles.filterChipText, filterStatus === 'expiring' && { color: '#fbbf24', fontWeight: '800' }]}>
              Por vencer ({statusCounts.expiring})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.filterChip, filterStatus === 'expired' && [styles.filterChipActive, { borderColor: '#f43f5e', backgroundColor: 'rgba(244, 63, 94, 0.18)' }]]}
            onPress={() => setFilterStatus('expired')}
          >
            <Ionicons name="alert-circle-outline" size={13} color={filterStatus === 'expired' ? '#f43f5e' : '#94a3b8'} style={{ marginRight: 4 }} />
            <Text style={[styles.filterChipText, filterStatus === 'expired' && { color: '#f43f5e', fontWeight: '800' }]}>
              Vencidos ({statusCounts.expired})
            </Text>
          </TouchableOpacity>
        </View>

        <CustomButton 
          title={`Añadir a Inventario ${locationTitle}`} 
          onPress={openAddFlow} 
          icon="add-circle" 
          color={accentColor}
          textColor={location === 'casa' ? '#ffffff' : '#000000'}
        />
      </View>
      
      {/* 3. Lista del Inventario Actual de Casa / Campo (Ultrarrápida y Virtualizada) */}
      <FlatList
        data={filteredInventory}
        keyExtractor={keyExtractor}
        renderItem={renderInventoryItem}
        contentContainerStyle={styles.listContent}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name={location === 'casa' ? 'home-outline' : 'leaf-outline'} size={60} color="#475569" />
            <Text style={styles.emptyText}>
              {searchQuery ? `No se encontraron productos con "${searchQuery}".` : `El inventario de ${locationTitle} está vacío.`}
            </Text>
            <TouchableOpacity style={[styles.emptyActionBtn, { borderColor: accentColor }]} onPress={openAddFlow}>
              <Ionicons name="add" size={18} color={accentColor} style={{ marginRight: 6 }} />
              <Text style={[styles.emptyActionText, { color: accentColor }]}>Añadir primer producto</Text>
            </TouchableOpacity>
          </View>
        }
      />

      {/* 4. MODAL UNIFICADO: Selección de Catálogo o Formulario de Vencimiento */}
      <Modal 
        visible={modalVisible} 
        animationType="fade" 
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : undefined} 
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            
            {/* VISTA 1: Catálogo de Productos para Elegir */}
            {modalMode === 'catalog' ? (
              <>
                <View style={styles.catalogHeader}>
                  <View>
                    <Text style={styles.catalogTitle}>Seleccionar Producto</Text>
                    <Text style={styles.catalogSubtitle}>Elige un producto guardado para añadir a {locationTitle}</Text>
                  </View>
                  <TouchableOpacity 
                    style={styles.closeModalBtn} 
                    onPress={() => setModalVisible(false)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons name="close" size={24} color="#94a3b8" />
                  </TouchableOpacity>
                </View>

                {/* Buscador de productos del inventario */}
                <View style={styles.catalogSearchBox}>
                  <Ionicons name="search" size={18} color="#64748b" style={{ marginRight: 8 }} />
                  <TextInput
                    style={styles.catalogSearchInput}
                    placeholder="Buscar por nombre o marca..."
                    placeholderTextColor="#64748b"
                    value={catalogSearchQuery}
                    onChangeText={setCatalogSearchQuery}
                  />
                  {catalogSearchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setCatalogSearchQuery('')}>
                      <Ionicons name="close-circle" size={18} color="#64748b" />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Accesos Rápidos: Escanear o Crear Personalizado */}
                <View style={styles.quickOptionsRow}>
                  <TouchableOpacity 
                    style={styles.quickOptionScanBtn} 
                    onPress={startScanning}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="barcode-outline" size={18} color="#00e5ff" style={{ marginRight: 6 }} />
                    <Text style={styles.quickOptionScanText}>Escanear Código</Text>
                  </TouchableOpacity>

                  <TouchableOpacity 
                    style={styles.quickOptionManualBtn} 
                    onPress={handleOpenManualForm}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="create-outline" size={18} color="#94a3b8" style={{ marginRight: 6 }} />
                    <Text style={styles.quickOptionManualText}>Crear No Listado</Text>
                  </TouchableOpacity>
                </View>

                {/* Lista virtualizada del catálogo */}
                <FlatList
                  data={filteredCatalog}
                  keyExtractor={keyExtractor}
                  renderItem={renderCatalogItem}
                  contentContainerStyle={{ paddingBottom: 20 }}
                  initialNumToRender={10}
                  maxToRenderPerBatch={10}
                  windowSize={5}
                  removeClippedSubviews={Platform.OS === 'android'}
                  ListEmptyComponent={
                    <View style={styles.emptyCatalogContainer}>
                      <Ionicons name="cube-outline" size={44} color="#475569" style={{ marginBottom: 10 }} />
                      <Text style={styles.emptyCatalogTitle}>
                        {catalogSearchQuery ? `No encontramos "${catalogSearchQuery}"` : 'No hay productos en el catálogo'}
                      </Text>
                      <Text style={styles.emptyCatalogSubtitle}>
                        Puedes ingresarlo como un producto nuevo directamente.
                      </Text>
                      <TouchableOpacity 
                        style={[styles.createDirectBtn, { backgroundColor: accentColor }]}
                        onPress={handleOpenManualForm}
                      >
                        <Ionicons name="add-circle-outline" size={18} color={location === 'casa' ? '#fff' : '#000'} style={{ marginRight: 6 }} />
                        <Text style={[styles.createDirectBtnText, { color: location === 'casa' ? '#fff' : '#000' }]}>
                          {catalogSearchQuery ? `Crear "${catalogSearchQuery}"` : 'Crear Producto'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  }
                />
              </>
            ) : (
              /* VISTA 2: Formulario de Vencimiento y Cantidad */
              <>
                <View style={styles.modalTitleRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    {!isEditing && (
                      <TouchableOpacity 
                        style={styles.backToCatalogBtn} 
                        onPress={() => setModalMode('catalog')}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="arrow-back" size={20} color={accentColor} />
                      </TouchableOpacity>
                    )}
                    <View>
                      <Text style={styles.modalTitle}>
                        {isEditing ? 'Editar Producto' : 'Fecha de Vencimiento'}
                      </Text>
                      <Text style={styles.modalSub}>
                        {locationTitle} • Ingresa vencimiento y cantidad
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity 
                    onPress={() => setModalVisible(false)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons name="close" size={22} color="#94a3b8" />
                  </TouchableOpacity>
                </View>

                <ScrollView 
                  showsVerticalScrollIndicator={false} 
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: 240 }}
                >
                  
                  {/* Campo Nombre del Producto */}
                  <Text style={styles.inputSectionLabel}>Nombre del Producto *:</Text>
                  <TextInput
                    style={styles.input}
                    value={name}
                    onChangeText={setName}
                    placeholder="Nombre del producto (ej. Leche Entera)"
                    placeholderTextColor="#64748b"
                  />

                  {/* Campo Marca */}
                  <Text style={styles.inputSectionLabel}>Marca:</Text>
                  <TextInput
                    style={styles.input}
                    value={brand}
                    onChangeText={setBrand}
                    placeholder="Marca (ej. Colun, Soprole, Nestlé...)"
                    placeholderTextColor="#64748b"
                  />

                  {/* Campo Código de Barras (Opcional) */}
                  <View style={styles.barcodeRow}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <TextInput 
                        style={[styles.input, { marginBottom: 0 }]} 
                        placeholderTextColor="#64748b" 
                        placeholder="Código de barras (opcional)" 
                        value={barcodeId} 
                        onChangeText={setBarcodeId} 
                      />
                    </View>
                    <TouchableOpacity 
                      style={styles.scanBtn} 
                      onPress={startScanning}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="barcode" size={20} color="#00e5ff" />
                    </TouchableOpacity>
                  </View>

                  {/* Cantidad con Stepper [-] [1] [+] */}
                  <Text style={styles.inputSectionLabel}>Cantidad de unidades:</Text>
                  <View style={styles.stepperContainer}>
                    <TouchableOpacity 
                      style={styles.stepperBtn} 
                      onPress={() => changeQuantity(-1)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="remove" size={20} color="#ffffff" />
                    </TouchableOpacity>

                    <TextInput 
                      style={styles.stepperInput} 
                      placeholderTextColor="#64748b" 
                      value={quantity} 
                      onChangeText={setQuantity} 
                      keyboardType="numeric" 
                    />

                    <TouchableOpacity 
                      style={styles.stepperBtn} 
                      onPress={() => changeQuantity(1)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="add" size={20} color="#ffffff" />
                    </TouchableOpacity>
                  </View>

                  {/* Fecha de Vencimiento */}
                  <View style={styles.expirationHeaderRow}>
                    <Text style={styles.inputSectionLabel}>Fecha de Vencimiento:</Text>
                    <Text style={styles.dateFormatHint}>Formato: DD-MM-AAAA</Text>
                  </View>

                  <View style={styles.dateInputContainer}>
                    <Ionicons name="calendar-outline" size={20} color={accentColor} style={{ marginRight: 10 }} />
                    <TextInput 
                      style={styles.dateInput} 
                      placeholderTextColor="#64748b" 
                      placeholder="DD-MM-AAAA (ej. 25-12-2025)" 
                      value={expirationDate} 
                      onChangeText={(text) => {
                        let cleaned = text.replace(/[^0-9]/g, '');
                        let formatted = cleaned;
                        if (cleaned.length > 2) {
                          formatted = cleaned.slice(0, 2) + '-' + cleaned.slice(2);
                        }
                        if (cleaned.length > 4) {
                          formatted = formatted.slice(0, 5) + '-' + cleaned.slice(4, 8);
                        }
                        setExpirationDate(formatted);
                      }} 
                      keyboardType="numeric" 
                      maxLength={10}
                    />
                    {expirationDate.length > 0 && (
                      <TouchableOpacity onPress={() => setExpirationDate('')}>
                        <Ionicons name="close-circle" size={18} color="#64748b" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Chips de acceso rápido */}
                  <Text style={styles.quickDateLabel}>Accesos rápidos de vencimiento:</Text>
                  <View style={styles.chipsContainer}>
                    <TouchableOpacity style={styles.chipBtn} onPress={() => addMonthsToToday(1)}>
                      <Text style={styles.chipText}>+1 Mes</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.chipBtn} onPress={() => addMonthsToToday(3)}>
                      <Text style={styles.chipText}>+3 Meses</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.chipBtn} onPress={() => addMonthsToToday(6)}>
                      <Text style={styles.chipText}>+6 Meses</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.chipBtn} onPress={() => addMonthsToToday(12)}>
                      <Text style={styles.chipText}>+1 Año</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Alertas Automáticas */}
                  <View style={styles.notifNoticeBox}>
                    <Ionicons name="notifications-outline" size={18} color="#38bdf8" style={{ marginRight: 8 }} />
                    <Text style={styles.notifNoticeText}>
                      Te avisaremos automáticamente 90, 60 y 30 días antes del vencimiento.
                    </Text>
                  </View>

                  {/* Botones de Acción Guardar / Cancelar */}
                  <View style={styles.modalActions}>
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <CustomButton 
                        title="Cancelar" 
                        color="#f43f5e" 
                        outlined 
                        onPress={() => setModalVisible(false)} 
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <CustomButton 
                        title="Guardar" 
                        color={accentColor} 
                        textColor={location === 'casa' ? '#ffffff' : '#000000'}
                        onPress={saveItem} 
                      />
                    </View>
                  </View>

                </ScrollView>
              </>
            )}

          </View>
        </KeyboardAvoidingView>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0f1d' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0a0f1d' },
  
  header: { padding: 16, paddingBottom: 10 },
  locationBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    backgroundColor: '#0f172a',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1e293b'
  },
  locationBannerLeft: {
    flex: 1,
  },
  locationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    marginBottom: 4,
  },
  locationBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  locationSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '500',
  },
  statPillsRow: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 4,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  statPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  filterChipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  filterChipActive: {
    // Definido dinámicamente según acento
  },
  filterChipText: {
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
    marginBottom: 10, 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 14.5, color: '#ffffff' },

  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 14, 
    borderRadius: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 3
  },
  outlinedButton: { backgroundColor: 'transparent', borderWidth: 1 },
  customButtonText: { fontSize: 15, fontWeight: '700' },

  listContent: { paddingHorizontal: 16, paddingBottom: 30 },
  
  // Empty State
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 60, paddingHorizontal: 20 },
  emptyText: { textAlign: 'center', marginTop: 14, color: '#64748b', fontSize: 15, lineHeight: 22 },
  emptyActionBtn: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    marginTop: 18, 
    paddingVertical: 10, 
    paddingHorizontal: 18, 
    borderRadius: 20, 
    borderWidth: 1 
  },
  emptyActionText: { fontWeight: '700', fontSize: 14 },

  // Tarjetas del inventario
  itemCard: { 
    backgroundColor: '#111827', 
    padding: 16, 
    borderRadius: 16, 
    marginBottom: 12, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  iconContainer: { 
    width: 44, 
    height: 44, 
    borderRadius: 22, 
    justifyContent: 'center', 
    alignItems: 'center', 
    marginRight: 14 
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 16, fontWeight: '700', color: '#ffffff', marginBottom: 2 },
  itemBrand: { fontSize: 13, color: '#94a3b8', marginBottom: 6 },
  
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  qtyBadge: { 
    backgroundColor: '#1e293b', 
    paddingHorizontal: 8, 
    paddingVertical: 3, 
    borderRadius: 8 
  },
  qtyText: { fontSize: 12, fontWeight: '700', color: '#e2e8f0' },
  
  expBadge: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 8, 
    paddingVertical: 3, 
    borderRadius: 8, 
    borderWidth: 1 
  },
  expBadgeText: { fontSize: 12, fontWeight: '700' },

  actions: { flexDirection: 'row', alignItems: 'center', marginLeft: 8 },
  editBtn: { 
    padding: 8, 
    backgroundColor: 'rgba(255, 255, 255, 0.06)', 
    borderRadius: 10, 
    marginRight: 6 
  },
  deleteBtn: { 
    padding: 8, 
    backgroundColor: 'rgba(244, 63, 94, 0.15)', 
    borderRadius: 10 
  },

  // Modal Unificado
  modalOverlay: { 
    flex: 1, 
    backgroundColor: 'rgba(0, 0, 0, 0.8)', 
    justifyContent: 'flex-end' 
  },
  modalContent: { 
    backgroundColor: '#0f172a', 
    borderTopLeftRadius: 24, 
    borderTopRightRadius: 24, 
    borderWidth: 1, 
    borderColor: '#1e293b', 
    padding: 20, 
    maxHeight: height * 0.9 
  },
  
  // Header Catálogo
  catalogHeader: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'flex-start', 
    marginBottom: 16 
  },
  catalogTitle: { fontSize: 20, fontWeight: '800', color: '#ffffff' },
  catalogSubtitle: { fontSize: 13, color: '#94a3b8', marginTop: 2 },
  closeModalBtn: { padding: 4 },

  catalogSearchBox: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#111827', 
    borderRadius: 12, 
    paddingHorizontal: 12, 
    marginBottom: 12, 
    borderWidth: 1, 
    borderColor: '#334155' 
  },
  catalogSearchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: '#ffffff' },

  quickOptionsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  quickOptionScanBtn: { 
    flex: 1, 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    backgroundColor: 'rgba(0, 229, 255, 0.12)', 
    borderWidth: 1, 
    borderColor: 'rgba(0, 229, 255, 0.4)', 
    borderRadius: 12, 
    paddingVertical: 10 
  },
  quickOptionScanText: { color: '#00e5ff', fontSize: 13, fontWeight: '700' },

  quickOptionManualBtn: { 
    flex: 1, 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    backgroundColor: '#111827', 
    borderWidth: 1, 
    borderColor: '#334155', 
    borderRadius: 12, 
    paddingVertical: 10 
  },
  quickOptionManualText: { color: '#e2e8f0', fontSize: 13, fontWeight: '600' },

  catalogItemCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#111827', 
    padding: 14, 
    borderRadius: 14, 
    marginBottom: 10, 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  catalogItemIcon: { 
    width: 38, 
    height: 38, 
    borderRadius: 19, 
    backgroundColor: 'rgba(0, 229, 255, 0.12)', 
    alignItems: 'center', 
    justifyContent: 'center', 
    marginRight: 12 
  },
  catalogItemTextContainer: { flex: 1 },
  catalogItemName: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
  catalogItemMeta: { fontSize: 13, color: '#94a3b8', marginTop: 2 },
  
  selectBadge: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 10, 
    paddingVertical: 6, 
    borderRadius: 10, 
    borderWidth: 1, 
    backgroundColor: 'rgba(255, 255, 255, 0.04)' 
  },
  selectBadgeText: { fontSize: 13, fontWeight: '700' },

  emptyCatalogContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 16 },
  emptyCatalogTitle: { fontSize: 16, fontWeight: '700', color: '#f8fafc', textAlign: 'center', marginBottom: 6 },
  emptyCatalogSubtitle: { fontSize: 13, color: '#64748b', textAlign: 'center', marginBottom: 16, lineHeight: 18 },
  createDirectBtn: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 18, 
    paddingVertical: 10, 
    borderRadius: 12 
  },
  createDirectBtnText: { fontWeight: '700', fontSize: 14 },

  // Header Formulario
  modalTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  modalTitle: { fontSize: 20, fontWeight: '800', color: '#ffffff' },
  modalSub: { fontSize: 13, color: '#94a3b8', marginTop: 2 },
  backToCatalogBtn: { marginRight: 10, padding: 4 },

  selectedProductCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#111827', 
    padding: 12, 
    borderRadius: 14, 
    borderWidth: 1, 
    marginBottom: 12 
  },
  selectedProductIcon: { 
    width: 40, 
    height: 40, 
    borderRadius: 20, 
    alignItems: 'center', 
    justifyContent: 'center', 
    marginRight: 12 
  },
  selectedProductLabel: { fontSize: 11, color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase' },
  selectedProductNameInput: { fontSize: 15, fontWeight: '700', color: '#ffffff', paddingVertical: 2 },
  selectedProductBrand: { fontSize: 12, color: '#64748b' },

  barcodeRow: { flexDirection: 'row', marginBottom: 14 },
  scanBtn: { 
    backgroundColor: 'rgba(0, 229, 255, 0.12)', 
    borderWidth: 1, 
    borderColor: 'rgba(0, 229, 255, 0.4)', 
    justifyContent: 'center', 
    alignItems: 'center', 
    borderRadius: 10, 
    paddingHorizontal: 15 
  },
  input: { 
    backgroundColor: '#111827', 
    color: '#ffffff', 
    padding: 12, 
    marginBottom: 12, 
    borderRadius: 10, 
    fontSize: 14, 
    fontWeight: '500', 
    borderWidth: 1, 
    borderColor: '#334155' 
  },

  inputSectionLabel: { fontSize: 13, fontWeight: '700', color: '#e2e8f0', marginBottom: 6 },
  stepperContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  stepperBtn: { 
    width: 44, 
    height: 44, 
    backgroundColor: '#1e293b', 
    borderRadius: 10, 
    alignItems: 'center', 
    justifyContent: 'center' 
  },
  stepperInput: { 
    flex: 1, 
    backgroundColor: '#111827', 
    color: '#ffffff', 
    height: 44, 
    marginHorizontal: 10, 
    borderRadius: 10, 
    textAlign: 'center', 
    fontSize: 18, 
    fontWeight: '700', 
    borderWidth: 1, 
    borderColor: '#334155' 
  },

  expirationHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  dateFormatHint: { fontSize: 12, color: '#64748b' },
  
  dateInputContainer: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#111827', 
    borderRadius: 10, 
    paddingHorizontal: 12, 
    borderWidth: 1, 
    borderColor: '#334155', 
    marginBottom: 10 
  },
  dateInput: { flex: 1, color: '#ffffff', paddingVertical: 12, fontSize: 15, fontWeight: '600' },

  quickDateLabel: { fontSize: 12, color: '#94a3b8', marginBottom: 6 },
  chipsContainer: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  chipBtn: { 
    flex: 1, 
    paddingVertical: 8, 
    backgroundColor: '#1e293b', 
    borderRadius: 8, 
    alignItems: 'center', 
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155'
  },
  chipText: { color: '#e2e8f0', fontSize: 12, fontWeight: '600' },

  notifNoticeBox: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: 'rgba(56, 189, 248, 0.1)', 
    borderColor: 'rgba(56, 189, 248, 0.25)', 
    borderWidth: 1, 
    padding: 10, 
    borderRadius: 10, 
    marginBottom: 16 
  },
  notifNoticeText: { flex: 1, fontSize: 12, color: '#94a3b8', lineHeight: 16 },

  modalActions: { flexDirection: 'row', marginTop: 4 },

  // Cámara
  cameraModal: { flex: 1, backgroundColor: '#000000' },
  reticleContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  reticleBox: { width: width * 0.75, height: width * 0.55, position: 'relative', justifyContent: 'center', alignItems: 'center' },
  reticleCorner: { position: 'absolute', width: 28, height: 28, borderColor: '#00e5ff' },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
  reticleLaser: { width: '90%', height: 2, backgroundColor: 'rgba(0, 229, 255, 0.75)' },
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
  cameraControls: { position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center' },
  cancelScanBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#e11d48', paddingVertical: 12, paddingHorizontal: 24, borderRadius: 24 },
  cancelScanText: { color: '#ffffff', fontWeight: '700', fontSize: 15 }
});
