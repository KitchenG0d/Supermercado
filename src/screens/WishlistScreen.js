import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { collection, onSnapshot, addDoc, doc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebaseConfig';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/theme';

export default function WishlistScreen() {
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
      style={[styles.customButton, { backgroundColor: color || '#00e5ff' }]} 
      onPress={onPress} 
      activeOpacity={0.8}
    >
      {icon && <Ionicons name={icon} size={18} color={textColor || '#000'} style={{ marginRight: 8 }} />}
      <Text style={[styles.customButtonText, { color: textColor || '#000' }]}>{title}</Text>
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
            <Ionicons name="checkbox" size={13} color="#00e5ff" style={{ marginRight: 5 }} />
            <Text style={styles.badgePillText}>POR COMPRAR</Text>
          </View>
          <Text style={styles.countText}>{wishlist.length} {wishlist.length === 1 ? 'pendiente' : 'pendientes'}</Text>
        </View>

        <TextInput 
          style={styles.input} 
          placeholder="Nombre del producto o insumo..." 
          placeholderTextColor="#64748b"
          value={newItemName} 
          onChangeText={setNewItemName} 
        />
        <TextInput 
          style={styles.input} 
          placeholder="Nota o cantidad (ej: 2 botellas, marca favorita...)" 
          placeholderTextColor="#64748b"
          value={newComment} 
          onChangeText={setNewComment} 
        />
        <CustomButton title="Añadir a la Lista" onPress={addWishlistItem} icon="add-circle" color="#00e5ff" textColor="#000" />
      </View>

      {loading ? (
        <View style={styles.center}><Text style={{ color: '#94a3b8' }}>Cargando lista...</Text></View>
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
                <Ionicons name="ellipse-outline" size={20} color="#00e5ff" />
              </TouchableOpacity>
              
              <View style={styles.itemInfo}>
                <Text style={styles.itemName}>{item.productName}</Text>
                {item.comment ? <Text style={styles.comment}>{item.comment}</Text> : null}
              </View>
              
              <TouchableOpacity style={styles.deleteBtn} onPress={() => removeItem(item.id)}>
                <Ionicons name="trash-outline" size={16} color="#f43f5e" />
              </TouchableOpacity>
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <View style={styles.emptyIconBox}>
                <Ionicons name="checkmark-done-circle-outline" size={48} color="#10b981" />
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
  container: { flex: 1, backgroundColor: '#070b15' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#070b15' },
  
  // Form Card
  formCard: { 
    backgroundColor: '#0f172a', 
    margin: 16, 
    marginBottom: 12,
    padding: 16, 
    borderRadius: 18, 
    borderWidth: 1, 
    borderColor: '#1e293b' 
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
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#00e5ff',
    letterSpacing: 0.5,
  },
  countText: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '600',
  },
  input: { 
    backgroundColor: '#070b15', 
    color: '#ffffff', 
    padding: 12, 
    marginBottom: 10, 
    borderRadius: 10, 
    fontSize: 14.5, 
    fontWeight: '500', 
    borderWidth: 1, 
    borderColor: '#334155' 
  },
  
  // Custom Button
  customButton: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'center', 
    paddingVertical: 13, 
    borderRadius: 12,
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3
  },
  customButtonText: { fontSize: 15, fontWeight: '800' },
  
  // List
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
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
  checkboxBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 229, 255, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 15, fontWeight: '800', color: '#ffffff' },
  comment: { color: '#94a3b8', marginTop: 3, fontSize: 12.5 },
  deleteBtn: { 
    padding: 8, 
    backgroundColor: 'rgba(244, 63, 94, 0.12)', 
    borderRadius: 10, 
    marginLeft: 10 
  },
  
  emptyState: { alignItems: 'center', marginTop: 50, paddingHorizontal: 20 },
  emptyIconBox: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: '#ffffff', marginBottom: 4 },
  emptyText: { color: '#64748b', fontSize: 14, textAlign: 'center', lineHeight: 20 }
});
