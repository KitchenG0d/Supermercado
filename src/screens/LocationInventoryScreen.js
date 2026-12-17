import React, { useState, useEffect, useMemo, useCallback, memo, useRef } from 'react';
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
import ScannerModal from '../components/ScannerModal';
import { Notifications } from '../utils/notifications';
import { useCameraPermissions } from 'expo-camera';
import { subscribeToCollection, getCachedData, preprocessItem } from '../utils/inventoryCache';
import { lookupProductBarcode } from '../services/productLookupService';

import { COLORS, RADIUS, SHADOWS } from '../theme/theme';
const { width, height } = Dimensions.get('window');

// -------------------------------------------------------------
// Componente Memoizado de Tarjeta del Inventario Actual
// -------------------------------------------------------------
const InventoryCard = memo(({ item, accentColor, onEdit, onDelete, todayTime }) => {
  let expStatus = { label: 'Sin vencimiento', color: COLORS.textMuted, isExpired: false };
  
  if (item.expirationDate && item._expTime && item._expTime !== Infinity) {
    const diffDays = Math.round((item._expTime - todayTime) / 86400000);
    if (diffDays < 0) {
      expStatus = { label: `Vencido (${Math.abs(diffDays)}d)`, color: COLORS.danger, isExpired: true };
    } else if (diffDays <= 30) {
      expStatus = { label: `Vence en ${diffDays}d`, color: COLORS.warning, isExpired: false };
    } else if (diffDays <= 90) {
      expStatus = { label: `Vence en ${diffDays}d`, color: COLORS.info, isExpired: false };
    } else {
      expStatus = { label: `Vence: ${item.expirationDate}`, color: COLORS.success, isExpired: false };
    }
  }

  const soft = expStatus.isExpired ? COLORS.dangerSoft : (accentColor === COLORS.warning ? COLORS.campoSoft : COLORS.casaSoft);
  const pillBg =
    expStatus.color === COLORS.danger ? COLORS.dangerSoft
    : expStatus.color === COLORS.warning ? COLORS.warningSoft
    : expStatus.color === COLORS.info ? COLORS.infoSoft
    : expStatus.color === COLORS.success ? COLORS.successSoft
    : COLORS.bgAlt;
  const pillText = expStatus.color === COLORS.warning ? COLORS.warningText : expStatus.color;

  return (
    <TouchableOpacity style={[styles.invCard, expStatus.isExpired && styles.invCardExpired]} onPress={() => onEdit(item)} activeOpacity={0.9}>
      <View style={[styles.invIcon, { backgroundColor: soft }]}>
        <Ionicons name={expStatus.isExpired ? 'alert' : 'cube'} size={20} color={expStatus.isExpired ? COLORS.danger : accentColor} />
      </View>

      <View style={{ flex: 1 }}>
        <Text style={styles.invName} numberOfLines={2}>{item.name}</Text>
        {item.brand ? <Text style={styles.invBrand} numberOfLines={1}>{item.brand}</Text> : null}
        <View style={styles.invMeta}>
          <View style={styles.invQty}>
            <Text style={styles.invQtyText}>× {item.quantity}</Text>
          </View>
          <View style={[styles.invPill, { backgroundColor: pillBg }]}>
            <Ionicons
              name={expStatus.isExpired ? 'alert-circle' : item.expirationDate ? 'calendar-outline' : 'remove-circle-outline'}
              size={12}
              color={item.expirationDate ? pillText : COLORS.textMuted}
            />
            <Text style={[styles.invPillText, { color: item.expirationDate ? pillText : COLORS.textMuted }]}>
              {item.expirationDate ? expStatus.label : 'Sin fecha'}
            </Text>
          </View>
        </View>
      </View>

      <TouchableOpacity onPress={() => onDelete(item)} style={styles.invDelete} hitSlop={6} accessibilityLabel="Eliminar">
        <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
      </TouchableOpacity>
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
        <Ionicons name="pricetag-outline" size={20} color={COLORS.primary} />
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
  const accentColor = location === 'casa' ? COLORS.success : COLORS.warning;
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
  // Bloqueo síncrono: la cámara dispara onBarcodeScanned varias veces por segundo
  // y el estado 'scanning' no alcanza a actualizarse entre llamadas.
  const scanLockRef = useRef(false);
  useEffect(() => {
    if (scanning) scanLockRef.current = false;
  }, [scanning]);

  const handleBarcodeScanned = useCallback(async ({ data }) => {
    if (!data || scanLockRef.current) return;
    scanLockRef.current = true;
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
        outlined && { borderColor: color || COLORS.danger }
      ]} 
      onPress={onPress}
      activeOpacity={0.8}
    >
      {icon && (
        <Ionicons 
          name={icon} 
          size={20} 
          color={outlined ? (color || COLORS.danger) : (textColor || COLORS.onPrimary)} 
          style={{ marginRight: 8 }} 
        />
      )}
      <Text style={[styles.customButtonText, outlined ? { color: color || COLORS.danger } : { color: textColor || COLORS.onPrimary }]}>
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
      <ScannerModal
        visible={scanning}
        onClose={() => {
          setScanning(false);
          setTimeout(() => setModalVisible(true), 150);
        }}
        onBarcodeScanned={handleBarcodeScanned}
      />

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
              <View style={[styles.statPill, { backgroundColor: 'rgba(199, 134, 27, 0.15)', borderColor: 'rgba(199, 134, 27, 0.3)' }]}>
                <Ionicons name="time" size={11} color={COLORS.warning} style={{ marginRight: 4 }} />
                <Text style={[styles.statPillText, { color: COLORS.warningText }]}>{statusCounts.expiring} por vencer</Text>
              </View>
            )}
            {statusCounts.expired > 0 && (
              <View style={[styles.statPill, { backgroundColor: 'rgba(214, 69, 50, 0.15)', borderColor: 'rgba(214, 69, 50, 0.3)' }]}>
                <Ionicons name="alert-circle" size={11} color={COLORS.danger} style={{ marginRight: 4 }} />
                <Text style={[styles.statPillText, { color: COLORS.danger }]}>{statusCounts.expired} vencidos</Text>
              </View>
            )}
          </View>
        </View>

        {/* Buscador */}
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} style={{ marginRight: 8 }} />
          <TextInput 
            style={styles.searchInput} 
            placeholder={`Buscar en ${locationTitle}...`} 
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
            style={[styles.filterChip, filterStatus === 'expiring' && [styles.filterChipActive, { borderColor: COLORS.warning, backgroundColor: 'rgba(199, 134, 27, 0.18)' }]]}
            onPress={() => setFilterStatus('expiring')}
          >
            <Ionicons name="time-outline" size={13} color={filterStatus === 'expiring' ? COLORS.warningText : COLORS.textSecondary} style={{ marginRight: 4 }} />
            <Text style={[styles.filterChipText, filterStatus === 'expiring' && { color: COLORS.warningText, fontWeight: '800' }]}>
              Por vencer ({statusCounts.expiring})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.filterChip, filterStatus === 'expired' && [styles.filterChipActive, { borderColor: COLORS.danger, backgroundColor: 'rgba(214, 69, 50, 0.18)' }]]}
            onPress={() => setFilterStatus('expired')}
          >
            <Ionicons name="alert-circle-outline" size={13} color={filterStatus === 'expired' ? COLORS.danger : COLORS.textSecondary} style={{ marginRight: 4 }} />
            <Text style={[styles.filterChipText, filterStatus === 'expired' && { color: COLORS.danger, fontWeight: '800' }]}>
              Vencidos ({statusCounts.expired})
            </Text>
          </TouchableOpacity>
        </View>

        <CustomButton 
          title={`Añadir a Inventario ${locationTitle}`} 
          onPress={openAddFlow} 
          icon="add-circle" 
          color={accentColor}
          textColor={COLORS.onPrimary}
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
            <Ionicons name={location === 'casa' ? 'home-outline' : 'leaf-outline'} size={60} color={COLORS.textMuted} />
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
                    <Ionicons name="close" size={24} color={COLORS.textSecondary} />
                  </TouchableOpacity>
                </View>

                {/* Buscador de productos del inventario */}
                <View style={styles.catalogSearchBox}>
                  <Ionicons name="search" size={18} color={COLORS.textMuted} style={{ marginRight: 8 }} />
                  <TextInput
                    style={styles.catalogSearchInput}
                    placeholder="Buscar por nombre o marca..."
                    placeholderTextColor={COLORS.textMuted}
                    value={catalogSearchQuery}
                    onChangeText={setCatalogSearchQuery}
                  />
                  {catalogSearchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setCatalogSearchQuery('')}>
                      <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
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
                    <Ionicons name="barcode-outline" size={18} color={COLORS.primary} style={{ marginRight: 6 }} />
                    <Text style={styles.quickOptionScanText}>Escanear Código</Text>
                  </TouchableOpacity>

                  <TouchableOpacity 
                    style={styles.quickOptionManualBtn} 
                    onPress={handleOpenManualForm}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="create-outline" size={18} color={COLORS.textSecondary} style={{ marginRight: 6 }} />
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
                      <Ionicons name="cube-outline" size={44} color={COLORS.textMuted} style={{ marginBottom: 10 }} />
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
                        <Ionicons name="add-circle-outline" size={18} color={COLORS.onPrimary} style={{ marginRight: 6 }} />
                        <Text style={[styles.createDirectBtnText, { color: COLORS.onPrimary }]}>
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
                    <Ionicons name="close" size={22} color={COLORS.textSecondary} />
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
                    placeholderTextColor={COLORS.textMuted}
                  />

                  {/* Campo Marca */}
                  <Text style={styles.inputSectionLabel}>Marca:</Text>
                  <TextInput
                    style={styles.input}
                    value={brand}
                    onChangeText={setBrand}
                    placeholder="Marca (ej. Colun, Soprole, Nestlé...)"
                    placeholderTextColor={COLORS.textMuted}
                  />

                  {/* Campo Código de Barras (Opcional) */}
                  <View style={styles.barcodeRow}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <TextInput 
                        style={[styles.input, { marginBottom: 0 }]} 
                        placeholderTextColor={COLORS.textMuted} 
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
                      <Ionicons name="barcode" size={20} color={COLORS.primary} />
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
                      <Ionicons name="remove" size={20} color={COLORS.text} />
                    </TouchableOpacity>

                    <TextInput 
                      style={styles.stepperInput} 
                      placeholderTextColor={COLORS.textMuted} 
                      value={quantity} 
                      onChangeText={setQuantity} 
                      keyboardType="numeric" 
                    />

                    <TouchableOpacity 
                      style={styles.stepperBtn} 
                      onPress={() => changeQuantity(1)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="add" size={20} color={COLORS.text} />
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
                      placeholderTextColor={COLORS.textMuted} 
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
                        <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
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
                    <Ionicons name="notifications-outline" size={18} color={COLORS.info} style={{ marginRight: 8 }} />
                    <Text style={styles.notifNoticeText}>
                      Te avisaremos automáticamente 90, 60 y 30 días antes del vencimiento.
                    </Text>
                  </View>

                  {/* Botones de Acción Guardar / Cancelar */}
                  <View style={styles.modalActions}>
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <CustomButton 
                        title="Cancelar" 
                        color={COLORS.danger} 
                        outlined 
                        onPress={() => setModalVisible(false)} 
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <CustomButton 
                        title="Guardar" 
                        color={accentColor} 
                        textColor={COLORS.onPrimary}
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
  container: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  
  header: { padding: 16, paddingBottom: 10 },
  locationBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    backgroundColor: COLORS.surface,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border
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
    color: COLORS.textSecondary,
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
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipActive: {
    // Definido dinámicamente según acento
  },
  filterChipText: {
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
    marginBottom: 10, 
    borderWidth: 1, 
    borderColor: COLORS.border 
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 14.5, color: COLORS.text },

  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 14, 
    borderRadius: 14,
    shadowColor: '#3B2F1E',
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
  emptyText: { textAlign: 'center', marginTop: 14, color: COLORS.textMuted, fontSize: 15, lineHeight: 22 },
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
    backgroundColor: COLORS.surface, 
    padding: 16, 
    borderRadius: 16, 
    marginBottom: 12, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: COLORS.border 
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
  itemName: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 2 },
  itemBrand: { fontSize: 13, color: COLORS.textSecondary, marginBottom: 6 },
  
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  qtyBadge: { 
    backgroundColor: COLORS.border, 
    paddingHorizontal: 8, 
    paddingVertical: 3, 
    borderRadius: 8 
  },
  qtyText: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  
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
    backgroundColor: 'rgba(27, 26, 23, 0.04)', 
    borderRadius: 10, 
    marginRight: 6 
  },
  deleteBtn: { 
    padding: 8, 
    backgroundColor: 'rgba(214, 69, 50, 0.15)', 
    borderRadius: 10 
  },

  // Modal Unificado
  modalOverlay: { 
    flex: 1, 
    backgroundColor: 'rgba(27, 26, 23, 0.45)', 
    justifyContent: 'flex-end' 
  },
  modalContent: { 
    backgroundColor: COLORS.surface, 
    borderTopLeftRadius: 24, 
    borderTopRightRadius: 24, 
    borderWidth: 1, 
    borderColor: COLORS.border, 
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
  catalogTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  catalogSubtitle: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  closeModalBtn: { padding: 4 },

  catalogSearchBox: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: COLORS.surface, 
    borderRadius: 12, 
    paddingHorizontal: 12, 
    marginBottom: 12, 
    borderWidth: 1, 
    borderColor: COLORS.borderStrong 
  },
  catalogSearchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: COLORS.text },

  quickOptionsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  quickOptionScanBtn: { 
    flex: 1, 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    backgroundColor: 'rgba(30, 122, 79, 0.12)', 
    borderWidth: 1, 
    borderColor: 'rgba(30, 122, 79, 0.4)', 
    borderRadius: 12, 
    paddingVertical: 10 
  },
  quickOptionScanText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },

  quickOptionManualBtn: { 
    flex: 1, 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    backgroundColor: COLORS.surface, 
    borderWidth: 1, 
    borderColor: COLORS.borderStrong, 
    borderRadius: 12, 
    paddingVertical: 10 
  },
  quickOptionManualText: { color: COLORS.text, fontSize: 13, fontWeight: '600' },

  catalogItemCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: COLORS.surface, 
    padding: 14, 
    borderRadius: 14, 
    marginBottom: 10, 
    borderWidth: 1, 
    borderColor: COLORS.border 
  },
  catalogItemIcon: { 
    width: 38, 
    height: 38, 
    borderRadius: 19, 
    backgroundColor: 'rgba(30, 122, 79, 0.12)', 
    alignItems: 'center', 
    justifyContent: 'center', 
    marginRight: 12 
  },
  catalogItemTextContainer: { flex: 1 },
  catalogItemName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  catalogItemMeta: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  
  selectBadge: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 10, 
    paddingVertical: 6, 
    borderRadius: 10, 
    borderWidth: 1, 
    backgroundColor: 'rgba(27, 26, 23, 0.04)' 
  },
  selectBadgeText: { fontSize: 13, fontWeight: '700' },

  emptyCatalogContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 16 },
  emptyCatalogTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, textAlign: 'center', marginBottom: 6 },
  emptyCatalogSubtitle: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginBottom: 16, lineHeight: 18 },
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
  modalTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  modalSub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  backToCatalogBtn: { marginRight: 10, padding: 4 },

  selectedProductCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: COLORS.surface, 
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
  selectedProductLabel: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600', textTransform: 'uppercase' },
  selectedProductNameInput: { fontSize: 15, fontWeight: '700', color: COLORS.text, paddingVertical: 2 },
  selectedProductBrand: { fontSize: 12, color: COLORS.textMuted },

  barcodeRow: { flexDirection: 'row', marginBottom: 14 },
  scanBtn: { 
    backgroundColor: 'rgba(30, 122, 79, 0.12)', 
    borderWidth: 1, 
    borderColor: 'rgba(30, 122, 79, 0.4)', 
    justifyContent: 'center', 
    alignItems: 'center', 
    borderRadius: 10, 
    paddingHorizontal: 15 
  },
  input: { 
    backgroundColor: COLORS.surface, 
    color: COLORS.text, 
    padding: 12, 
    marginBottom: 12, 
    borderRadius: 10, 
    fontSize: 14, 
    fontWeight: '500', 
    borderWidth: 1, 
    borderColor: COLORS.borderStrong 
  },

  inputSectionLabel: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginBottom: 6 },
  stepperContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  stepperBtn: { 
    width: 44, 
    height: 44, 
    backgroundColor: COLORS.border, 
    borderRadius: 10, 
    alignItems: 'center', 
    justifyContent: 'center' 
  },
  stepperInput: { 
    flex: 1, 
    backgroundColor: COLORS.surface, 
    color: COLORS.text, 
    height: 44, 
    marginHorizontal: 10, 
    borderRadius: 10, 
    textAlign: 'center', 
    fontSize: 18, 
    fontWeight: '700', 
    borderWidth: 1, 
    borderColor: COLORS.borderStrong 
  },

  expirationHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  dateFormatHint: { fontSize: 12, color: COLORS.textMuted },
  
  dateInputContainer: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: COLORS.surface, 
    borderRadius: 10, 
    paddingHorizontal: 12, 
    borderWidth: 1, 
    borderColor: COLORS.borderStrong, 
    marginBottom: 10 
  },
  dateInput: { flex: 1, color: COLORS.text, paddingVertical: 12, fontSize: 15, fontWeight: '600' },

  quickDateLabel: { fontSize: 12, color: COLORS.textSecondary, marginBottom: 6 },
  chipsContainer: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  chipBtn: { 
    flex: 1, 
    paddingVertical: 8, 
    backgroundColor: COLORS.border, 
    borderRadius: 8, 
    alignItems: 'center', 
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong
  },
  chipText: { color: COLORS.text, fontSize: 12, fontWeight: '600' },

  notifNoticeBox: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: 'rgba(47, 111, 179, 0.1)', 
    borderColor: 'rgba(47, 111, 179, 0.25)', 
    borderWidth: 1, 
    padding: 10, 
    borderRadius: 10, 
    marginBottom: 16 
  },
  notifNoticeText: { flex: 1, fontSize: 12, color: COLORS.textSecondary, lineHeight: 16 },

  modalActions: { flexDirection: 'row', marginTop: 4 },

  // Cámara
  cameraModal: { flex: 1, backgroundColor: '#000000' },
  reticleContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  reticleBox: { width: width * 0.75, height: width * 0.55, position: 'relative', justifyContent: 'center', alignItems: 'center' },
  reticleCorner: { position: 'absolute', width: 28, height: 28, borderColor: COLORS.primary },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
  reticleLaser: { width: '90%', height: 2, backgroundColor: 'rgba(30, 122, 79, 0.75)' },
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
  cameraControls: { position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center' },
  cancelScanBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerDark, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 24 },
  cancelScanText: { color: COLORS.text, fontWeight: '700', fontSize: 15 },

  // Tarjeta de inventario (rediseño)
  invCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    ...SHADOWS.card,
  },
  invCardExpired: { borderColor: 'rgba(214, 69, 50, 0.35)' },
  invIcon: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  invName: { fontSize: 15, fontWeight: '700', color: COLORS.text, lineHeight: 19 },
  invBrand: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 1 },
  invMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  invQty: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: RADIUS.full, backgroundColor: COLORS.bgAlt },
  invQtyText: { fontSize: 12, fontWeight: '800', color: COLORS.text },
  invPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: RADIUS.full },
  invPillText: { fontSize: 12, fontWeight: '700' },
  invDelete: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.dangerSoft, justifyContent: 'center', alignItems: 'center' },
});
