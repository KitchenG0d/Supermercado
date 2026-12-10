import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator } from 'react-native';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/theme';

export default function LiveViewScreen() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sessionRef = doc(db, 'active_shopping', 'current_session');
    const unsubscribe = onSnapshot(sessionRef, (docSnap) => {
      if (docSnap.exists() && docSnap.data().status === 'active') {
        setSession(docSnap.data());
      } else {
        setSession(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00e5ff" />
        <Text style={styles.loadingText}>Sincronizando con el carrito...</Text>
      </View>
    );
  }

  if (!session || !session.items || session.items.length === 0) {
    return (
      <View style={styles.center}>
        <View style={styles.emptyIconBox}>
          <Ionicons name="radio-outline" size={48} color="#475569" />
        </View>
        <Text style={styles.emptyTitle}>Sin Compra en Curso</Text>
        <Text style={styles.emptyText}>
          No hay ninguna sesión activa en este momento. Cuando alguien agregue productos al carrito, aparecerán aquí en vivo al instante.
        </Text>
      </View>
    );
  }

  const totalUnits = session.items.reduce((acc, it) => acc + (parseInt(it.quantity, 10) || 1), 0);

  return (
    <View style={styles.container}>
      {/* Cabecera En Vivo */}
      <View style={styles.header}>
        <View style={styles.liveIndicatorBadge}>
          <View style={styles.pulseDot} />
          <Text style={styles.liveBadgeText}>TRANSMISIÓN EN VIVO</Text>
        </View>
        <Text style={styles.headerSubtitle}>
          {session.items.length} {session.items.length === 1 ? 'producto' : 'productos'} · {totalUnits} unidades
        </Text>
      </View>

      <FlatList
        data={session.items}
        keyExtractor={(item, index) => index.toString()}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={styles.itemCard}>
            <View style={styles.itemIconContainer}>
              <Ionicons name="cart-outline" size={18} color="#00e5ff" />
            </View>
            <View style={styles.itemInfo}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemBrand} numberOfLines={1}>{item.brand || 'Sin marca'}</Text>
              <View style={styles.itemPriceRow}>
                <Text style={styles.itemMath}>
                  {item.quantity} un. x ${item.price?.toLocaleString('es-CL')}
                </Text>
              </View>
            </View>
            <Text style={styles.itemSubtotal}>${item.subtotal?.toLocaleString('es-CL')}</Text>
          </View>
        )}
      />

      {/* Footer Fijo con Total */}
      <View style={styles.footer}>
        <View style={styles.totalRow}>
          <View>
            <Text style={styles.totalLabel}>Total Acumulado</Text>
            <Text style={styles.totalSubtext}>Sincronizado vía Cloud Firestore</Text>
          </View>
          <Text style={styles.totalValue}>${session.total?.toLocaleString('es-CL')}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#070b15' },
  center: { 
    flex: 1, 
    justifyContent: 'center', 
    alignItems: 'center', 
    padding: 32, 
    backgroundColor: '#070b15' 
  },
  loadingText: { marginTop: 14, fontSize: 14, color: '#94a3b8' },
  
  emptyIconBox: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: { fontSize: 20, fontWeight: '800', color: '#ffffff', marginBottom: 8 },
  emptyText: { fontSize: 14, color: '#94a3b8', textAlign: 'center', lineHeight: 21 },
  
  header: { 
    alignItems: 'center', 
    paddingVertical: 14, 
    paddingHorizontal: 20,
    backgroundColor: '#0f172a', 
    borderBottomWidth: 1, 
    borderBottomColor: '#1e293b',
    marginBottom: 8 
  },
  liveIndicatorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(244, 63, 94, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.35)',
    marginBottom: 4,
  },
  pulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#f43f5e',
    marginRight: 7,
  },
  liveBadgeText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#f43f5e',
    letterSpacing: 0.6,
  },
  headerSubtitle: {
    fontSize: 12.5,
    color: '#94a3b8',
    fontWeight: '500',
  },
  
  listContent: { padding: 16, paddingBottom: 24 },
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
  itemIconContainer: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 229, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 15, fontWeight: '800', color: '#ffffff', marginBottom: 2 },
  itemBrand: { fontSize: 12.5, color: '#94a3b8', marginBottom: 4 },
  itemPriceRow: { flexDirection: 'row', alignItems: 'center' },
  itemMath: { fontSize: 12.5, color: '#94a3b8', fontWeight: '500' },
  itemSubtotal: { fontSize: 17, fontWeight: '900', color: '#00e5ff', marginLeft: 12 },
  
  footer: { 
    backgroundColor: '#0f172a', 
    padding: 20, 
    borderTopLeftRadius: 24, 
    borderTopRightRadius: 24, 
    borderTopWidth: 1, 
    borderTopColor: '#1e293b',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 16, color: '#94a3b8', fontWeight: '700' },
  totalSubtext: { fontSize: 11, color: '#64748b', marginTop: 2 },
  totalValue: { fontSize: 26, fontWeight: '900', color: '#00e5ff' },
});
