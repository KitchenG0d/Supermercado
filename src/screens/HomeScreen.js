import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { signOut } from 'firebase/auth';
import { auth } from '../config/firebaseConfig';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { preloadInventoryCache, getCachedData, subscribeToCollection } from '../utils/inventoryCache';
import { COLORS, RADIUS, SHADOWS, TYPE } from '../theme/theme';

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

export default function HomeScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [casaItems, setCasaItems] = useState(getCachedData('inventory_casa') || []);
  const [campoItems, setCampoItems] = useState(getCachedData('inventory_campo') || []);

  useEffect(() => {
    preloadInventoryCache();
    const unsubCasa = subscribeToCollection('inventory_casa', setCasaItems);
    const unsubCampo = subscribeToCollection('inventory_campo', setCampoItems);
    return () => {
      unsubCasa();
      unsubCampo();
    };
  }, []);

  // Vencidos o por vencer en menos de 30 días, separados por ubicación
  const expiring = useMemo(() => {
    const now = Date.now();
    const count = (items) =>
      items.filter((it) => it._expTime && it._expTime !== Infinity && Math.round((it._expTime - now) / 86400000) <= 30).length;
    const casa = count(casaItems);
    const campo = count(campoItems);
    return { casa, campo, total: casa + campo };
  }, [casaItems, campoItems]);

  const today = new Date();
  const dateLabel = `${DAYS[today.getDay()]} ${today.getDate()} de ${MONTHS[today.getMonth()]}`;
  const email = auth.currentUser?.email || '';
  const initial = (email[0] || 'S').toUpperCase();

  const handleLogout = () => {
    Alert.alert('Cerrar sesión', `¿Quieres cerrar la sesión de ${email || 'este usuario'}?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: () => signOut(auth) },
    ]);
  };

  const go = (route, params) => () => navigation.navigate(route, params);
  const goCasa = go('LocationInventory', { location: 'casa', title: 'Inventario Casa' });
  const goCampo = go('LocationInventory', { location: 'campo', title: 'Inventario Campo' });

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: 32 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Encabezado */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.date}>{dateLabel}</Text>
            <Text style={styles.hello}>{greeting()}</Text>
          </View>
          <TouchableOpacity style={styles.avatar} onPress={handleLogout} activeOpacity={0.8} accessibilityLabel="Cerrar sesión">
            <Text style={styles.avatarText}>{initial}</Text>
          </TouchableOpacity>
        </View>

        {/* Acción principal: comparar precios */}
        <View style={styles.hero}>
          <View style={styles.heroDecor} />
          <View style={styles.heroDecor2} />
          <View style={styles.heroPill}>
            <Ionicons name="pricetags" size={12} color={COLORS.primary} />
            <Text style={styles.heroPillText}>Unimarc · Líder</Text>
          </View>
          <Text style={styles.heroTitle}>¿Dónde está{'\n'}más barato?</Text>
          <Text style={styles.heroText}>Escanea el código o escribe el producto y compara al instante, también por litro o kilo.</Text>
          <View style={styles.heroActions}>
            <TouchableOpacity style={styles.heroPrimary} onPress={go('PriceComparator')} activeOpacity={0.85}>
              <Ionicons name="scan" size={18} color={COLORS.primary} />
              <Text style={styles.heroPrimaryText}>Escanear producto</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.heroSecondary} onPress={go('PriceComparator', { focusSearch: true })} activeOpacity={0.85}>
              <Ionicons name="search" size={18} color={COLORS.onPrimary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Resumen */}
        <View style={styles.statsRow}>
          <StatTile icon="home" label="Casa" value={casaItems.length} tint={COLORS.casa} soft={COLORS.casaSoft} onPress={goCasa} />
          <StatTile icon="leaf" label="Campo" value={campoItems.length} tint={COLORS.campo} soft={COLORS.campoSoft} onPress={goCampo} />
          <StatTile
            icon={expiring.total > 0 ? 'alarm' : 'checkmark-done'}
            label="Por vencer"
            value={expiring.total}
            tint={expiring.total > 0 ? COLORS.danger : COLORS.success}
            soft={expiring.total > 0 ? COLORS.dangerSoft : COLORS.successSoft}
            onPress={expiring.campo > expiring.casa ? goCampo : goCasa}
          />
        </View>

        {expiring.total > 0 && (
          <TouchableOpacity style={styles.alert} onPress={expiring.campo > expiring.casa ? goCampo : goCasa} activeOpacity={0.85}>
            <View style={styles.alertIcon}>
              <Ionicons name="warning" size={18} color={COLORS.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.alertTitle}>
                {expiring.total} {expiring.total === 1 ? 'producto vence' : 'productos vencen'} pronto
              </Text>
              <Text style={styles.alertText}>
                {[expiring.casa ? `${expiring.casa} en Casa` : null, expiring.campo ? `${expiring.campo} en Campo` : null]
                  .filter(Boolean)
                  .join(' · ')}{' '}
                · menos de 30 días
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.danger} />
          </TouchableOpacity>
        )}

        {/* Accesos */}
        <Text style={styles.sectionLabel}>Tu despensa</Text>
        <View style={styles.grid}>
          <Tile icon="home-outline" title="Casa" subtitle="Despensa y refrigerador" tint={COLORS.casa} soft={COLORS.casaSoft} onPress={goCasa} />
          <Tile icon="leaf-outline" title="Campo" subtitle="Bodega e insumos" tint={COLORS.campo} soft={COLORS.campoSoft} onPress={goCampo} />
        </View>

        <Text style={styles.sectionLabel}>Compras</Text>
        <View style={styles.list}>
          <Row icon="cart-outline" title="Ir al súper" subtitle="Carrito, escaneo y total en vivo" onPress={go('ShoppingTabs', { screen: 'Comprando' })} />
          <Row icon="list-outline" title="Por comprar" subtitle="Tu lista pendiente" onPress={go('ShoppingTabs', { screen: 'Por Comprar' })} />
          <Row icon="cube-outline" title="Catálogo" subtitle="Productos guardados y precios" onPress={go('ShoppingTabs', { screen: 'Inventario' })} />
          <Row icon="receipt-outline" title="Historial" subtitle="Compras anteriores y boletas" onPress={go('ShoppingTabs', { screen: 'Historial' })} last />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatTile({ icon, label, value, tint, soft, onPress }) {
  return (
    <TouchableOpacity style={styles.stat} onPress={onPress} activeOpacity={0.85}>
      <View style={[styles.statIcon, { backgroundColor: soft }]}>
        <Ionicons name={icon} size={16} color={tint} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

function Tile({ icon, title, subtitle, tint, soft, onPress }) {
  return (
    <TouchableOpacity style={styles.tile} onPress={onPress} activeOpacity={0.85}>
      <View style={[styles.tileIcon, { backgroundColor: soft }]}>
        <Ionicons name={icon} size={24} color={tint} />
      </View>
      <Text style={styles.tileTitle}>{title}</Text>
      <Text style={styles.tileSubtitle}>{subtitle}</Text>
      <View style={[styles.tileArrow, { backgroundColor: soft }]}>
        <Ionicons name="arrow-forward" size={14} color={tint} />
      </View>
    </TouchableOpacity>
  );
}

function Row({ icon, title, subtitle, onPress, last }) {
  return (
    <TouchableOpacity style={[styles.row, !last && styles.rowDivider]} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={20} color={COLORS.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { paddingHorizontal: 20, paddingTop: 12 },

  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  date: { ...TYPE.overline, marginBottom: 2 },
  hello: { ...TYPE.display },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.surface,
    ...SHADOWS.card,
  },
  avatarText: { fontSize: 17, fontWeight: '800', color: COLORS.primary },

  hero: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.xxl,
    padding: 22,
    marginBottom: 14,
    overflow: 'hidden',
    ...SHADOWS.raised,
  },
  heroDecor: {
    position: 'absolute',
    right: -40,
    top: -50,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  heroDecor2: {
    position: 'absolute',
    right: 30,
    bottom: -70,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    marginBottom: 14,
  },
  heroPillText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  heroTitle: { fontSize: 28, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: COLORS.onPrimary },
  heroText: { fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.85)', marginTop: 8, marginBottom: 18 },
  heroActions: { flexDirection: 'row', gap: 10 },
  heroPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    paddingVertical: 14,
  },
  heroPrimaryText: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  heroSecondary: {
    width: 52,
    borderRadius: RADIUS.lg,
    backgroundColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  stat: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: 14,
    ...SHADOWS.card,
  },
  statIcon: { width: 30, height: 30, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  statValue: { fontSize: 24, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  statLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary, marginTop: 1 },

  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.dangerSoft,
    borderRadius: RADIUS.lg,
    padding: 14,
    marginBottom: 8,
  },
  alertIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  alertTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dangerDark },
  alertText: { fontSize: 12.5, color: COLORS.dangerDark, opacity: 0.8, marginTop: 1 },

  sectionLabel: { ...TYPE.overline, marginTop: 18, marginBottom: 10, marginLeft: 2 },

  grid: { flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    padding: 16,
    minHeight: 150,
    ...SHADOWS.card,
  },
  tileIcon: { width: 46, height: 46, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  tileTitle: { ...TYPE.heading },
  tileSubtitle: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2, lineHeight: 17 },
  tileArrow: {
    position: 'absolute',
    right: 14,
    top: 14,
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },

  list: { backgroundColor: COLORS.surface, borderRadius: RADIUS.xl, paddingHorizontal: 14, ...SHADOWS.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.borderStrong },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  rowSubtitle: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 1 },
});
