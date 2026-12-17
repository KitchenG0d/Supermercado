import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme/theme';

// Solo códigos de barras de productos. Sin 'qr': si no, la cámara lee por ejemplo
// el QR de Expo de la pantalla del PC y lo toma como si fuera un producto.
const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'];
const PRODUCT_CODE_RE = /^\d{6,14}$/;

/**
 * Escáner de códigos de barras compartido por toda la app.
 * - Pide el permiso de cámara si falta.
 * - Linterna para pasillos oscuros.
 * - Entrega un solo código por apertura (la cámara dispara el evento muchas veces).
 *
 * Props: visible, onClose(), onBarcodeScanned({ data }), hint?
 */
export default function ScannerModal({ visible, onClose, onBarcodeScanned, hint }) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const lockRef = useRef(false);

  useEffect(() => {
    if (visible) {
      lockRef.current = false;
    } else {
      setTorch(false);
    }
  }, [visible]);

  const handleScan = (result) => {
    if (!result?.data || lockRef.current) return;
    const code = String(result.data).trim();
    if (!PRODUCT_CODE_RE.test(code)) return; // ignorar lo que no sea un código de producto
    lockRef.current = true;
    onBarcodeScanned?.({ data: code });
  };

  const granted = permission?.granted;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.container}>
        {granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            onBarcodeScanned={visible ? handleScan : undefined}
          />
        ) : (
          <View style={styles.permissionBox}>
            <Ionicons name="camera-outline" size={48} color="#BDB6AA" />
            <Text style={styles.permissionTitle}>Necesitamos tu cámara</Text>
            <Text style={styles.permissionText}>Para leer el código de barras de los productos.</Text>
            <TouchableOpacity style={styles.permissionBtn} onPress={requestPermission} activeOpacity={0.85}>
              <Text style={styles.permissionBtnText}>Permitir cámara</Text>
            </TouchableOpacity>
          </View>
        )}

        {granted && (
          <View style={styles.reticleContainer} pointerEvents="none">
            <View style={styles.reticleBox}>
              <View style={[styles.corner, styles.topLeft]} />
              <View style={[styles.corner, styles.topRight]} />
              <View style={[styles.corner, styles.bottomLeft]} />
              <View style={[styles.corner, styles.bottomRight]} />
              <View style={styles.laser} />
            </View>
            <Text style={styles.hint}>{hint || 'Enfoca el código de barras dentro del marco'}</Text>
          </View>
        )}

        <View style={[styles.controls, { paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
          {granted && (
            <TouchableOpacity
              style={[styles.roundBtn, torch && styles.roundBtnActive]}
              onPress={() => setTorch((t) => !t)}
              accessibilityLabel={torch ? 'Apagar linterna' : 'Encender linterna'}
            >
              <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.cancelBtn} onPress={onClose} activeOpacity={0.85}>
            <Ionicons name="close" size={20} color="#fff" style={{ marginRight: 6 }} />
            <Text style={styles.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const RETICLE_W = 270;
const RETICLE_H = 170;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  permissionBox: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  permissionTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginTop: 14 },
  permissionText: { color: '#BDB6AA', fontSize: 14, marginTop: 6, textAlign: 'center' },
  permissionBtn: {
    marginTop: 20,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  permissionBtnText: { color: COLORS.onPrimary, fontWeight: '800', fontSize: 15 },
  reticleContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  reticleBox: { width: RETICLE_W, height: RETICLE_H, justifyContent: 'center' },
  corner: { position: 'absolute', width: 34, height: 34, borderColor: '#8BE0AE' },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 14 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 14 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 14 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 14 },
  laser: { height: 2, marginHorizontal: 16, backgroundColor: COLORS.rose, opacity: 0.85 },
  hint: {
    marginTop: 22,
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    overflow: 'hidden',
  },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
  },
  roundBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  roundBtnActive: { backgroundColor: COLORS.warning },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(214, 69, 50, 0.92)',
    paddingHorizontal: 22,
    height: 52,
    borderRadius: 26,
  },
  cancelText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
