import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  ScrollView,
  Dimensions,
  Alert,
  TouchableOpacity,
  Modal
} from 'react-native';
import { doc, deleteDoc } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/theme';

const { width, height } = Dimensions.get('window');

export default function HistoryDetailScreen({ route, navigation }) {
  const { purchase } = route.params;
  const [isImageViewerVisible, setImageViewerVisible] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const lastTapRef = useRef(0);

  const handleDelete = () => {
    Alert.alert(
      "Eliminar Compra",
      "¿Estás seguro de que deseas borrar esta compra del historial?",
      [
        { text: "Cancelar", style: "cancel" },
        { 
          text: "Eliminar", 
          style: "destructive",
          onPress: async () => {
            try {
              await deleteDoc(doc(db, 'shopping_history', purchase.id));
              navigation.goBack();
            } catch (e) {
              console.error(e);
              Alert.alert("Error", "No se pudo eliminar la compra.");
            }
          }
        }
      ]
    );
  };

  const openViewer = () => {
    setZoomScale(1);
    setImageViewerVisible(true);
  };

  const handleZoom = (delta) => {
    setZoomScale((prev) => {
      const next = Math.min(3, Math.max(1, Math.round((prev + delta) * 10) / 10));
      return next;
    });
  };

  const handleDoubleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setZoomScale((prev) => (prev > 1.2 ? 1 : 2));
    }
    lastTapRef.current = now;
  };

  const CustomButton = ({ title, onPress, color, icon, textColor, borderColor }) => (
    <TouchableOpacity 
      style={[
        styles.customButton, 
        { backgroundColor: color || '#00e5ff' },
        borderColor && { borderWidth: 1, borderColor: borderColor }
      ]} 
      onPress={onPress} 
      activeOpacity={0.8}
    >
      {icon && <Ionicons name={icon} size={18} color={textColor || '#fff'} style={{ marginRight: 8 }} />}
      <Text style={[styles.customButtonText, { color: textColor || '#fff' }]}>{title}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scrollContainer} showsVerticalScrollIndicator={false}>
        {/* Tarjeta de Resumen / Total */}
        <View style={styles.headerCard}>
          <View style={styles.headerBadge}>
            <Ionicons name="receipt" size={13} color="#00e5ff" style={{ marginRight: 5 }} />
            <Text style={styles.headerBadgeText}>DETALLE DE BOLETA</Text>
          </View>
          <Text style={styles.headerLabel}>Total Pagado</Text>
          <Text style={styles.totalText}>${purchase.totalAmount?.toLocaleString('es-CL')}</Text>
          <Text style={styles.headerSub}>
            {purchase.items?.length || 0} {purchase.items?.length === 1 ? 'producto comprado' : 'productos comprados'}
          </Text>
        </View>
        
        {/* Sección Lista de Productos */}
        <Text style={styles.sectionTitle}>Productos Comprados</Text>
        <View style={styles.listContainer}>
          {purchase.items && purchase.items.length > 0 ? (
            purchase.items.map((item, index) => (
              <View key={index} style={styles.itemCard}>
                <View style={styles.itemIconBox}>
                  <Ionicons name="cart-outline" size={16} color="#00e5ff" />
                </View>
                <View style={styles.itemInfo}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.itemBrand}>{item.brand || 'Sin marca'}</Text>
                  <Text style={styles.itemMath}>
                    {item.quantity} un. x ${item.price?.toLocaleString('es-CL')}
                  </Text>
                </View>
                <Text style={styles.subtotal}>${item.subtotal?.toLocaleString('es-CL')}</Text>
              </View>
            ))
          ) : (
            <Text style={styles.noItemsText}>Sin desglose de productos para esta boleta.</Text>
          )}
        </View>

        {/* Sección Boleta Adjunta */}
        <Text style={styles.sectionTitle}>Boleta Adjunta</Text>
        <View style={styles.receiptContainer}>
          {purchase.receiptUrl ? (
            <TouchableOpacity activeOpacity={0.88} onPress={openViewer}>
              <Image 
                source={{ uri: purchase.receiptUrl }} 
                style={styles.receiptImage} 
                resizeMode="cover"
              />
              <View style={styles.zoomIconOverlay}>
                <Ionicons name="expand" size={18} color="#00e5ff" style={{ marginRight: 5 }} />
                <Text style={styles.zoomOverlayText}>Ver foto completa</Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.noImageContainer}>
              <Ionicons name="image-outline" size={38} color="#475569" />
              <Text style={styles.noImageText}>No se adjuntó foto de boleta para esta compra.</Text>
            </View>
          )}
        </View>
        
        {/* Botón de Borrado */}
        <View style={styles.deleteButtonContainer}>
          <CustomButton 
            title="Eliminar Compra del Historial" 
            color="rgba(244, 63, 94, 0.12)" 
            borderColor="#f43f5e" 
            textColor="#f43f5e" 
            icon="trash-outline" 
            onPress={handleDelete} 
          />
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Visor Nativo de Boleta en Pantalla Completa con Zoom y Pan */}
      <Modal
        visible={isImageViewerVisible}
        animationType="fade"
        transparent={false}
        statusBarTranslucent={true}
        onRequestClose={() => setImageViewerVisible(false)}
      >
        <View style={styles.viewerModalContainer}>
          {/* Header del Visor */}
          <View style={styles.viewerHeader}>
            <TouchableOpacity 
              style={styles.viewerCloseBtn} 
              onPress={() => setImageViewerVisible(false)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="close" size={24} color="#ffffff" />
            </TouchableOpacity>

            <View style={styles.viewerHeaderTitleBox}>
              <Text style={styles.viewerTitle}>Foto de Boleta</Text>
              <Text style={styles.viewerSubtitle}>
                ${purchase.totalAmount?.toLocaleString('es-CL')} · {purchase.items?.length || 0} prod.
              </Text>
            </View>

            <TouchableOpacity 
              style={styles.viewerResetBtn}
              onPress={() => setZoomScale(1)}
            >
              <Text style={styles.viewerResetText}>Restablecer</Text>
            </TouchableOpacity>
          </View>

          {/* Área de Visualización con Zoom y Pan */}
          <View style={styles.imageScrollContainer}>
            <ScrollView
              horizontal={true}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.zoomCenter}
            >
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.zoomCenter}
              >
                <TouchableOpacity
                  activeOpacity={1}
                  onPress={handleDoubleTap}
                >
                  <Image
                    source={{ uri: purchase.receiptUrl }}
                    style={{
                      width: width * zoomScale,
                      height: (height * 0.74) * zoomScale,
                    }}
                    resizeMode="contain"
                  />
                </TouchableOpacity>
              </ScrollView>
            </ScrollView>
          </View>

          {/* Barra Inferior de Controles de Zoom */}
          <View style={styles.zoomToolbar}>
            <TouchableOpacity
              style={[styles.zoomBtn, zoomScale <= 1 && styles.zoomBtnDisabled]}
              onPress={() => handleZoom(-0.5)}
              disabled={zoomScale <= 1}
            >
              <Ionicons name="remove" size={20} color={zoomScale <= 1 ? '#64748b' : '#00e5ff'} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.zoomLevelBadge}
              onPress={() => setZoomScale((prev) => (prev >= 2.5 ? 1 : prev + 0.5))}
            >
              <Ionicons name="search" size={14} color="#00e5ff" style={{ marginRight: 5 }} />
              <Text style={styles.zoomLevelText}>{Math.round(zoomScale * 100)}%</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.zoomBtn, zoomScale >= 3 && styles.zoomBtnDisabled]}
              onPress={() => handleZoom(0.5)}
              disabled={zoomScale >= 3}
            >
              <Ionicons name="add" size={20} color={zoomScale >= 3 ? '#64748b' : '#00e5ff'} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#070b15' },
  scrollContainer: { flex: 1 },
  
  headerCard: { 
    backgroundColor: '#0f172a', 
    margin: 16, 
    marginBottom: 10,
    padding: 22, 
    borderRadius: 20, 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
    marginBottom: 10,
  },
  headerBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#00e5ff',
    letterSpacing: 0.5,
  },
  headerLabel: { fontSize: 13, color: '#94a3b8', fontWeight: '600', marginBottom: 4 },
  totalText: { fontSize: 36, fontWeight: '900', color: '#00e5ff' },
  headerSub: { fontSize: 12.5, color: '#64748b', marginTop: 4 },
  
  sectionTitle: { 
    fontSize: 16, 
    fontWeight: '800', 
    color: '#f8fafc', 
    marginHorizontal: 16, 
    marginTop: 16, 
    marginBottom: 10 
  },
  
  listContainer: { paddingHorizontal: 16 },
  itemCard: { 
    flexDirection: 'row', 
    backgroundColor: '#0f172a', 
    padding: 14, 
    borderRadius: 14, 
    marginBottom: 8, 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: '#1e293b',
    borderLeftWidth: 4,
    borderLeftColor: '#00e5ff'
  },
  itemIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 229, 255, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  itemInfo: { flex: 1 },
  itemName: { fontWeight: '700', fontSize: 15, color: '#ffffff', marginBottom: 2 },
  itemBrand: { color: '#94a3b8', fontSize: 12, marginBottom: 3 },
  itemMath: { color: '#94a3b8', fontSize: 12, fontWeight: '500' },
  subtotal: { fontSize: 16, fontWeight: '900', color: '#00e5ff' },
  noItemsText: { color: '#64748b', fontSize: 13, fontStyle: 'italic', paddingVertical: 10 },
  
  receiptContainer: { 
    marginHorizontal: 16, 
    borderRadius: 16, 
    overflow: 'hidden', 
    backgroundColor: '#0f172a', 
    borderWidth: 1, 
    borderColor: '#1e293b' 
  },
  receiptImage: { width: '100%', height: 380 },
  noImageContainer: { padding: 36, alignItems: 'center', justifyContent: 'center' },
  noImageText: { marginTop: 8, color: '#64748b', textAlign: 'center', fontSize: 13 },
  
  deleteButtonContainer: { marginHorizontal: 16, marginTop: 22 },
  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 14, 
    borderRadius: 14 
  },
  customButtonText: { fontSize: 15, fontWeight: '800' },
  
  zoomIconOverlay: { 
    position: 'absolute', 
    bottom: 12, 
    right: 12, 
    backgroundColor: 'rgba(7, 11, 21, 0.85)', 
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.4)',
    flexDirection: 'row',
    alignItems: 'center',
  },
  zoomOverlayText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },

  // Modal Viewer
  viewerModalContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 45,
    paddingBottom: 14,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
    zIndex: 10,
  },
  viewerCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerHeaderTitleBox: {
    alignItems: 'center',
  },
  viewerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
  },
  viewerSubtitle: {
    color: '#94a3b8',
    fontSize: 12,
    marginTop: 2,
  },
  viewerResetBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
  },
  viewerResetText: {
    color: '#00e5ff',
    fontSize: 12,
    fontWeight: '700',
  },
  imageScrollContainer: {
    flex: 1,
    backgroundColor: '#050811',
  },
  zoomCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoomToolbar: {
    position: 'absolute',
    bottom: 30,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
    borderRadius: 30,
    paddingHorizontal: 8,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 8,
  },
  zoomBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnDisabled: {
    opacity: 0.4,
  },
  zoomLevelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  zoomLevelText: {
    color: '#00e5ff',
    fontSize: 14,
    fontWeight: '800',
  },
});
