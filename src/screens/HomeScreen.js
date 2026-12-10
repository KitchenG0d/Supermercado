import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ScrollView,
  Platform
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { preloadInventoryCache, getCachedData, subscribeToCollection } from '../utils/inventoryCache';
import { COLORS } from '../theme/theme';

const { width } = Dimensions.get('window');

export default function HomeScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [casaItems, setCasaItems] = useState(getCachedData('inventory_casa') || []);
  const [campoItems, setCampoItems] = useState(getCachedData('inventory_campo') || []);

  useEffect(() => {
    preloadInventoryCache();

    // Suscribirse a las despensas para actualizar contadores en tiempo real
    const unsubCasa = subscribeToCollection('inventory_casa', (data) => {
      setCasaItems(data);
    });
    const unsubCampo = subscribeToCollection('inventory_campo', (data) => {
      setCampoItems(data);
    });

    return () => {
      unsubCasa();
      unsubCampo();
    };
  }, []);

  // Calcular alertas de vencimiento próximas (< 30 días o vencidas)
  const expiringCount = React.useMemo(() => {
    const now = Date.now();
    let count = 0;
    const all = [...casaItems, ...campoItems];
    for (const item of all) {
      if (item._expTime && item._expTime !== Infinity) {
        const diffDays = Math.round((item._expTime - now) / 86400000);
        if (diffDays <= 30) {
          count++;
        }
      }
    }
    return count;
  }, [casaItems, campoItems]);

  const NavCard = ({ title, icon, color, subtitle, badgeText, route, params }) => (
    <TouchableOpacity
      style={[styles.card, { borderLeftColor: color }]}
      activeOpacity={0.82}
      onPress={() => navigation.navigate(route, params)}
    >
      <View style={[styles.iconContainer, { backgroundColor: color + '1a', borderColor: color + '33' }]}>
        <Ionicons name={icon} size={28} color={color} />
      </View>
      <View style={styles.cardInfo}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardTitle}>{title}</Text>
          {badgeText ? (
            <View style={[styles.cardBadge, { backgroundColor: color + '15', borderColor: color + '40' }]}>
              <Text style={[styles.cardBadgeText, { color: color }]}>{badgeText}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.cardSubtitle}>{subtitle}</Text>
      </View>
      <View style={[styles.chevronBox, { backgroundColor: 'rgba(255,255,255,0.03)' }]}>
        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 30 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Header de Marca y Saludo */}
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <View style={styles.logoBadge}>
              <Ionicons name="cart" size={18} color="#00e5ff" />
            </View>
            <View>
              <Text style={styles.brandTitle}>SUPERMERCA2</Text>
              <Text style={styles.brandSubtitle}>Control Inteligente de Despensa</Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.scanQuickBtn}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('PriceComparator')}
          >
            <Ionicons name="scan-outline" size={20} color="#00e5ff" />
          </TouchableOpacity>
        </View>

        {/* 2. Banner de Comparador en Góndola */}
        <TouchableOpacity
          style={styles.heroBanner}
          activeOpacity={0.88}
          onPress={() => navigation.navigate('PriceComparator')}
        >
          <View style={styles.heroBannerGlow} />
          <View style={styles.heroLeft}>
            <View style={styles.heroLiveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveBadgeText}>PRECIOS EN VIVO</Text>
            </View>
            <Text style={styles.heroTitle}>Comparador de Góndola</Text>
            <Text style={styles.heroDesc}>
              Escanea el código de barras y compara precios reales en Unimarc, Líder y Tottus.
            </Text>
          </View>
          <View style={styles.heroRightIcon}>
            <Ionicons name="barcode" size={42} color="#00e5ff" />
          </View>
        </TouchableOpacity>

        {/* 3. Métricas Rápidas del Sistema */}
        <View style={styles.metricsContainer}>
          <View style={styles.metricItem}>
            <View style={styles.metricHeader}>
              <Ionicons name="home" size={16} color="#10b981" />
              <Text style={styles.metricTitle}>Despensa Casa</Text>
            </View>
            <Text style={styles.metricValue}>{casaItems.length}</Text>
            <Text style={styles.metricNote}>productos</Text>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <View style={styles.metricHeader}>
              <Ionicons name="leaf" size={16} color="#f59e0b" />
              <Text style={styles.metricTitle}>Bodega Campo</Text>
            </View>
            <Text style={styles.metricValue}>{campoItems.length}</Text>
            <Text style={styles.metricNote}>productos</Text>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <View style={styles.metricHeader}>
              <Ionicons
                name={expiringCount > 0 ? "alert-circle" : "checkmark-circle"}
                size={16}
                color={expiringCount > 0 ? "#f43f5e" : "#10b981"}
              />
              <Text style={styles.metricTitle}>Por Vencer</Text>
            </View>
            <Text style={[styles.metricValue, expiringCount > 0 && { color: '#f43f5e' }]}>
              {expiringCount}
            </Text>
            <Text style={styles.metricNote}>{expiringCount > 0 ? 'atención' : 'al día'}</Text>
          </View>
        </View>

        {/* 4. Alerta de Vencimientos si hay artículos críticos */}
        {expiringCount > 0 && (
          <TouchableOpacity
            style={styles.alertNotice}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('LocationInventory', { location: 'casa', title: 'Inventario Casa' })}
          >
            <Ionicons name="warning-outline" size={20} color="#fbbf24" style={{ marginRight: 10 }} />
            <Text style={styles.alertNoticeText}>
              Tienes <Text style={{ fontWeight: '800', color: '#fbbf24' }}>{expiringCount} productos</Text> vencidos o por vencer en menos de 30 días.
            </Text>
            <Ionicons name="chevron-forward" size={16} color="#fbbf24" />
          </TouchableOpacity>
        )}

        {/* 5. Título de Secciones */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Módulos de Gestión</Text>
          <Text style={styles.sectionSubtitle}>Selecciona un área para comenzar</Text>
        </View>

        {/* 6. Tarjetas Principales de Navegación */}
        <View style={styles.cardsContainer}>
          <NavCard
            title="Súper y Compras"
            subtitle="Inventario global, carrito y lista activa"
            icon="cart-outline"
            color="#00e5ff"
            badgeText="En vivo"
            route="ShoppingTabs"
          />

          <NavCard
            title="Inventario Casa"
            subtitle="Despensa doméstica, refrigerador y alertas"
            icon="home-outline"
            color="#10b981"
            badgeText={`${casaItems.length} ítems`}
            route="LocationInventory"
            params={{ location: 'casa', title: 'Inventario Casa' }}
          />

          <NavCard
            title="Inventario Campo"
            subtitle="Insumos, herramientas y almacenamiento"
            icon="leaf-outline"
            color="#f59e0b"
            badgeText={`${campoItems.length} ítems`}
            route="LocationInventory"
            params={{ location: 'campo', title: 'Inventario Campo' }}
          />

          <NavCard
            title="Comparador de Precios"
            subtitle="Escanea y verifica precios de góndola"
            icon="barcode-outline"
            color="#38bdf8"
            badgeText="Unimarc · Líder · Tottus"
            route="PriceComparator"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#070b15',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },

  // Top Bar & Branding
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  brandTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#f8fafc',
    letterSpacing: 0.8,
  },
  brandSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '500',
  },
  scanQuickBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Hero Banner
  heroBanner: {
    position: 'relative',
    backgroundColor: '#0f172a',
    borderRadius: 20,
    padding: 18,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  heroBannerGlow: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(0, 229, 255, 0.05)',
  },
  heroLeft: {
    flex: 1,
    paddingRight: 10,
  },
  heroLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 8,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00e5ff',
    marginRight: 6,
  },
  liveBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#00e5ff',
    letterSpacing: 0.5,
  },
  heroTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#ffffff',
    marginBottom: 4,
  },
  heroDesc: {
    fontSize: 12.5,
    color: '#94a3b8',
    lineHeight: 17,
  },
  heroRightIcon: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 229, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Métricas
  metricsContainer: {
    flexDirection: 'row',
    backgroundColor: '#0f172a',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
    marginBottom: 16,
    alignItems: 'center',
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  metricTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94a3b8',
  },
  metricValue: {
    fontSize: 20,
    fontWeight: '900',
    color: '#ffffff',
  },
  metricNote: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 1,
  },
  metricDivider: {
    width: 1,
    height: 36,
    backgroundColor: '#1e293b',
  },

  // Alerta de Vencimientos
  alertNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 18,
  },
  alertNoticeText: {
    flex: 1,
    fontSize: 12.5,
    color: '#cbd5e1',
    lineHeight: 18,
  },

  // Header de Sección
  sectionHeader: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#f8fafc',
  },
  sectionSubtitle: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },

  // Tarjetas de Navegación
  cardsContainer: {
    gap: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#1e293b',
    borderLeftWidth: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  cardInfo: {
    flex: 1,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
  },
  cardBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  cardBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  cardSubtitle: {
    fontSize: 12.5,
    color: '#94a3b8',
    lineHeight: 16,
  },
  chevronBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
});
