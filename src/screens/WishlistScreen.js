import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { collection, onSnapshot, addDoc, doc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/theme';

export default function WishlistScreen({ navigation }) {
  const [wishlist, setWishlist] = useState([]);
  const [loading, setLoading] = useState(true);

  const [newItemName, setNewItemName] = useState('');
  const [newComment, setNewComment] = useState('');

  useEffect(() => {
    const q = collection(db, 'wishlist');
    const unsubscribe = onSnapshot(q, (querySnapshot) => {
      const items = [];
      querySnapshot.forEach((doc) => {
        items.push({ id: doc.id, ...doc.data() });
      });
      setWishlist(items);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const addWishlistItem = async () => {
    if (!newItemName.trim()) return;
    try {
      await addDoc(collection(db, 'wishlist'), {
        productName: newItemName.trim(),
        comment: newComment.trim(),
        addedAt: serverTimestamp()
      });
      setNewItemName('');
      setNewComment('');
    } catch (e) {
      console.error(e);
      Alert.alert('Error', 'No se pudo agregar a la lista');
    }
  };

  const removeItem = async (id) => {
    try {
      await deleteDoc(doc(db, 'wishlist', id));
    } catch (e) {
      console.error(e);
    }
  };

  const CustomButton = ({ title, onPress, color, icon, textColor }) => (
    <TouchableOpacity 
      style={[styles.customButton, { backgroundColor: color || COLORS.primary }]} 
      onPress={onPress} 
      activeOpacity={0.8}
    >
      {icon && <Ionicons name={icon} size={18} color={textColor || COLORS.onPrimary} style={{ marginRight: 8 }} />}
      <Text style={[styles.customButtonText, { color: textColor || COLORS.onPrimary }]}>{title}</Text>
    </TouchableOpacity>
  );

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      {/* Formulario Superior para Anotar Ítems */}
      <View style={styles.formCard}>
        <View style={styles.formHeader}>
          <View style={styles.badgePill}>
            <Ionicons name="checkbox" size={13} color={COLORS.primary} style={{ marginRight: 5 }} />
            <Text style={styles.badgePillText}>POR COMPRAR</Text>
          </View>
          <Text style={styles.countText}>{wishlist.length} {wishlist.length === 1 ? 'pendiente' : 'pendientes'}</Text>
        </View>

        <TextInput 
          style={styles.input} 
          placeholder="Nombre del producto o insumo..." 
          placeholderTextColor={COLORS.textMuted}
          value={newItemName} 
          onChangeText={setNewItemName} 
        />
        <TextInput 
          style={styles.input} 
          placeholder="Nota o cantidad (ej: 2 botellas, marca favorita...)" 
          placeholderTextColor={COLORS.textMuted}
          value={newComment} 
          onChangeText={setNewComment} 
        />
        <CustomButton title="Añadir a la Lista" onPress={addWishlistItem} icon="add-circle" color={COLORS.primary} textColor={COLORS.onPrimary} />
      </View>

      {loading ? (
        <View style={styles.center}><Text style={{ color: COLORS.textSecondary }}>Cargando lista...</Text></View>
      ) : (
        <FlatList
          data={wishlist}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <View style={styles.itemCard}>
              <TouchableOpacity 
                style={styles.checkboxBtn} 
                onPress={() => removeItem(item.id)}
                activeOpacity={0.7}
              >
                <Ionicons name="ellipse-outline" size={20} color={COLORS.primary} />
              </TouchableOpacity>
              
              <View style={styles.itemInfo}>
                <Text style={styles.itemName}>{item.productName}</Text>
                {item.comment ? <Text style={styles.comment}>{item.comment}</Text> : null}
              </View>
              
              <TouchableOpacity
                style={styles.compareBtn}
                onPress={() => navigation.navigate('PriceComparator', { query: item.productName })}
                accessibilityLabel="Comparar precios"
              >
                <Ionicons name="pricetags-outline" size={16} color={COLORS.info} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.deleteBtn} onPress={() => removeItem(item.id)}>
                <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
              </TouchableOpacity>
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <View style={styles.emptyIconBox}>
                <Ionicons name="checkmark-done-circle-outline" size={48} color={COLORS.success} />
              </View>
              <Text style={styles.emptyTitle}>¡Todo Comprado!</Text>
              <Text style={styles.emptyText}>No tienes productos pendientes en tu lista de compras.</Text>
            </View>
          }
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  
  // Form Card
  formCard: { 
    backgroundColor: COLORS.surface, 
    margin: 16, 
    marginBottom: 12,
    padding: 16, 
    borderRadius: 18, 
    borderWidth: 1, 
    borderColor: COLORS.border 
  },
  formHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 122, 79, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(30, 122, 79, 0.3)',
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
    letterSpacing: 0.5,
  },
  countText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  input: { 
    backgroundColor: COLORS.bg, 
    color: COLORS.text, 
    padding: 12, 
    marginBottom: 10, 
    borderRadius: 10, 
    fontSize: 14.5, 
    fontWeight: '500', 
    borderWidth: 1, 
    borderColor: COLORS.borderStrong 
  },
  
  // Custom Button
  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 13, 
    borderRadius: 12,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3
  },
  customButtonText: { fontSize: 15, fontWeight: '800' },
  
  // List
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
  itemCard: { 
    backgroundColor: COLORS.surface, 
    padding: 14, 
    borderRadius: 16, 
    marginBottom: 10, 
    flexDirection: 'row', 
    alignItems: 'center', 
    borderWidth: 1, 
    borderColor: COLORS.border,
  },
  checkboxBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(30, 122, 79, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  comment: { color: COLORS.textSecondary, marginTop: 3, fontSize: 12.5 },
  compareBtn: {
    padding: 8,
    backgroundColor: 'rgba(47, 111, 179, 0.12)',
    borderRadius: 10,
    marginLeft: 10
  },
  deleteBtn: { 
    padding: 8, 
    backgroundColor: 'rgba(214, 69, 50, 0.12)', 
    borderRadius: 10, 
    marginLeft: 10 
  },
  
  emptyState: { alignItems: 'center', marginTop: 50, paddingHorizontal: 20 },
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
