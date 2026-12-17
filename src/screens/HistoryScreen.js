import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator } from 'react-native';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/theme';

export default function HistoryScreen({ navigation }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = query(collection(db, 'shopping_history'), orderBy('date', 'desc'));
    const unsubscribe = onSnapshot(q, (querySnapshot) => {
      const items = [];
      querySnapshot.forEach((doc) => {
        items.push({ id: doc.id, ...doc.data() });
      });
      setHistory(items);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const formatDate = (timestamp) => {
    if (!timestamp) return 'Fecha no registrada';
    const date = timestamp.toDate();
    return date.toLocaleDateString('es-CL', { 
      weekday: 'short',
      day: 'numeric', 
      month: 'short',
      year: 'numeric',
      hour: '2-digit', 
      minute: '2-digit' 
    });
  };

  const totalSpent = history.reduce((acc, it) => acc + (it.totalAmount || 0), 0);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Cargando historial...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Banner Resumen de Gastos */}
      <View style={styles.summaryBanner}>
        <View>
          <View style={styles.badgePill}>
            <Ionicons name="receipt" size={13} color={COLORS.primary} style={{ marginRight: 5 }} />
            <Text style={styles.badgePillText}>RESUMEN DE COMPRAS</Text>
          </View>
          <Text style={styles.summarySubtitle}>
            {history.length} {history.length === 1 ? 'boleta registrada' : 'boletas registradas'}
          </Text>
        </View>
        <View style={styles.summaryRight}>
          <Text style={styles.summaryTotalLabel}>Gasto acumulado</Text>
          <Text style={styles.summaryTotalValue}>${totalSpent.toLocaleString('es-CL')}</Text>
        </View>
      </View>

      <FlatList
        data={history}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <View style={styles.emptyIconBox}>
              <Ionicons name="receipt-outline" size={48} color={COLORS.textMuted} />
            </View>
            <Text style={styles.emptyTitle}>Sin Compras Registradas</Text>
            <Text style={styles.emptyText}>Cuando finalices una compra en el carrito, se guardará automáticamente aquí.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity 
            style={styles.itemCard}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('HistoryDetail', { purchase: item })}
          >
            <View style={styles.iconContainer}>
              <Ionicons name="basket" size={22} color={COLORS.primary} />
            </View>
            
            <View style={styles.itemInfo}>
              <Text style={styles.dateText}>{formatDate(item.date)}</Text>
              <View style={styles.metaRow}>
                <Ionicons name="cube-outline" size={13} color={COLORS.textSecondary} style={{ marginRight: 4 }} />
                <Text style={styles.itemsCount}>
                  {item.items?.length || 0} {item.items?.length === 1 ? 'producto' : 'productos'}
                </Text>
                {item.receiptUrl ? (
                  <View style={styles.receiptTag}>
                    <Ionicons name="image" size={11} color={COLORS.success} style={{ marginRight: 3 }} />
                    <Text style={styles.receiptTagText}>Boleta</Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.rightSection}>
              <Text style={styles.totalText}>${item.totalAmount?.toLocaleString('es-CL')}</Text>
              <View style={styles.chevronBox}>
                <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} />
              </View>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  loadingText: { marginTop: 12, color: COLORS.textSecondary, fontSize: 14 },

  // Summary Banner
  summaryBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 4,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(30, 122, 79, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(30, 122, 79, 0.3)',
    marginBottom: 4,
  },
  badgePillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.primary,
    letterSpacing: 0.5,
  },
  summarySubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  summaryRight: {
    alignItems: 'flex-end',
  },
  summaryTotalLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: '600',
    marginBottom: 1,
  },
  summaryTotalValue: {
    fontSize: 19,
    fontWeight: '900',
    color: COLORS.primary,
  },
  
  listContent: { padding: 16, paddingBottom: 28 },
  
  itemCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    padding: 14, 
    backgroundColor: COLORS.surface, 
    borderRadius: 16, 
    marginBottom: 10, 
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
  dateText: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 3, textTransform: 'capitalize' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemsCount: { fontSize: 12.5, color: COLORS.textSecondary, fontWeight: '500' },
  receiptTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(46, 158, 98, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  receiptTagText: { fontSize: 10, fontWeight: '700', color: COLORS.success },
  
  rightSection: { flexDirection: 'row', alignItems: 'center' },
  totalText: { fontSize: 17, fontWeight: '900', color: COLORS.primary, marginRight: 8 },
  chevronBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: 'rgba(27, 26, 23, 0.04)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  
  emptyState: { alignItems: 'center', marginTop: 60, paddingHorizontal: 20 },
  emptyIconBox: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginBottom: 4 },
  emptyText: { color: COLORS.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 }
});
