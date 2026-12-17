import React, { useEffect, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { View, LogBox, Platform, Alert, ActivityIndicator } from 'react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './src/config/firebaseConfig';
import { resetInventoryCache } from './src/utils/inventoryCache';
import { Notifications, isExpoGo } from './src/utils/notifications';

import { enableScreens } from 'react-native-screens';
enableScreens(true);

// Ignorar alertas de Expo Go sobre notificaciones Push
LogBox.ignoreLogs([
  'expo-notifications: Android Push notifications',
  '`expo-notifications` functionality is not fully supported in Expo Go'
]);

// Configure notifications handler de forma segura (una sola vez)
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true, // SDK antiguos
      shouldShowBanner: true, // SDK 53+
      shouldShowList: true,   // SDK 53+
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  console.log('Error configurando notification handler:', e);
}

// Import Screens
import HomeScreen from './src/screens/HomeScreen';
import ActiveShoppingScreen from './src/screens/ActiveShoppingScreen';
import LiveViewScreen from './src/screens/LiveViewScreen';
import WishlistScreen from './src/screens/WishlistScreen';
import HistoryScreen from './src/screens/HistoryScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import HistoryDetailScreen from './src/screens/HistoryDetailScreen';
import LocationInventoryScreen from './src/screens/LocationInventoryScreen';
import ProductComparatorScreen from './src/screens/ProductComparatorScreen';
import LoginScreen from './src/screens/LoginScreen';

import { COLORS } from './src/theme/theme';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

// History Stack to allow detail navigation
function HistoryStack() {
  return (
    <Stack.Navigator 
      screenOptions={{ 
        headerStyle: { backgroundColor: COLORS.bg },
            headerShadowVisible: false,
            headerTintColor: COLORS.text,
            headerTitleStyle: { fontWeight: '800', fontSize: 18, color: COLORS.text },
            contentStyle: { backgroundColor: COLORS.bg }
      }}>
      <Stack.Screen name="Historial " component={HistoryScreen} options={{ title: 'Historial de Compras' }} />
      <Stack.Screen name="HistoryDetail" component={HistoryDetailScreen} options={{ title: 'Detalle de Compra' }} />
    </Stack.Navigator>
  );
}

// Shopping Tabs (Current main app)
function ShoppingTabs() {
  const insets = useSafeAreaInsets();

  return (
    <Tab.Navigator
      detachInactiveScreens={true}
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName;

          if (route.name === 'Comprando') {
            iconName = focused ? 'cart' : 'cart-outline';
          } else if (route.name === 'En Vivo') {
            iconName = focused ? 'radio' : 'radio-outline';
          } else if (route.name === 'Inventario') {
            iconName = focused ? 'cube' : 'cube-outline';
          } else if (route.name === 'Historial') {
            iconName = focused ? 'receipt' : 'receipt-outline';
          } else if (route.name === 'Por Comprar') {
            iconName = focused ? 'checkbox' : 'checkbox-outline';
          }

          return (
            <View style={{
              alignItems: 'center',
              justifyContent: 'center',
              width: 52,
              height: 30,
              borderRadius: 15,
              backgroundColor: focused ? COLORS.primarySoft : 'transparent',
            }}>
              <Ionicons name={iconName} size={21} color={focused ? COLORS.primary : color} />
            </View>
          );
        },
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelStyle: {
          fontWeight: '700',
          fontSize: 11,
          marginTop: 2,
          marginBottom: Platform.OS === 'ios' ? 0 : 2
        },
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopWidth: 0,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 8,
          height: 68 + Math.max(insets.bottom - 8, 0),
          elevation: 12,
          shadowColor: '#3B2F1E',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.08,
          shadowRadius: 14,
        },
        headerStyle: {
          backgroundColor: COLORS.bg,
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 0,
        },
        headerTintColor: COLORS.text,
        headerTitleStyle: {
          fontWeight: '800',
          fontSize: 20,
          color: COLORS.text,
        },
        headerTitleAlign: 'left',
        sceneStyle: { backgroundColor: COLORS.bg },
        sceneContainerStyle: { backgroundColor: COLORS.bg }
      })}
    >
      <Tab.Screen name="Comprando" component={ActiveShoppingScreen} options={{ title: 'Carrito' }} />
      <Tab.Screen name="En Vivo" component={LiveViewScreen} options={{ title: 'En Vivo' }} />
      <Tab.Screen name="Por Comprar" component={WishlistScreen} options={{ title: 'Por Comprar' }} />
      <Tab.Screen name="Inventario" component={InventoryScreen} options={{ title: 'Catálogo' }} />
      <Tab.Screen name="Historial" component={HistoryStack} options={{ headerShown: false, title: 'Historial' }} />
    </Tab.Navigator>
  );
}

export default function App() {
  // undefined = verificando sesión guardada, null = sin sesión, objeto = usuario logueado
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (!u) resetInventoryCache(); // no dejar datos ni listeners del usuario anterior
      setUser(u);
    });
    return unsub;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        // En Expo Go (SDK 53+), las notificaciones push de Android lanzan error.
        // En la compilación final APK (EAS Build) funcionan de forma nativa completa.
        if (isExpoGo) {
          console.log('[App] Entorno Expo Go detectado. Las notificaciones nativas se activarán en el APK compilado.');
          return;
        }

        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== 'granted') {
          Alert.alert(
            "Notificaciones Bloqueadas",
            "Tu celular tiene bloqueadas las notificaciones de esta app. Para que funcionen las alertas de caducidad, debes ir a los Ajustes de Android -> Aplicaciones -> supermerca2 -> Permisos, y permitir las notificaciones."
          );
          return;
        }
        
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'default',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#FF231F7C',
          });
        }
      } catch (err) {
        console.log('[App] Manejo seguro de notificaciones:', err);
      }
    })();
  }, []);

  // Mientras se restaura la sesión guardada
  if (user === undefined) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgDark, justifyContent: 'center', alignItems: 'center' }}>
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  // Sin sesión: solo se muestra el login (las reglas de Firestore bloquean todo lo demás)
  if (!user) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <LoginScreen />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <NavigationContainer>
        <RootStack.Navigator 
          initialRouteName="Home"
          screenOptions={{
            animation: 'slide_from_right',
            animationDuration: 200,
            headerStyle: { backgroundColor: COLORS.bg },
            headerShadowVisible: false,
            headerTintColor: COLORS.text,
            headerTitleStyle: { fontWeight: '800', fontSize: 18, color: COLORS.text },
            contentStyle: { backgroundColor: COLORS.bg }
          }}
        >
          <RootStack.Screen 
            name="Home" 
            component={HomeScreen} 
            options={{ headerShown: false }} 
          />
          <RootStack.Screen 
            name="ShoppingTabs" 
            component={ShoppingTabs} 
            options={{ headerShown: false }} 
          />
          <RootStack.Screen 
            name="LocationInventory" 
            component={LocationInventoryScreen} 
            options={({ route }) => ({ title: route.params.title })} 
          />
          <RootStack.Screen 
            name="PriceComparator" 
            component={ProductComparatorScreen} 
            options={{ headerShown: false }} 
          />
        </RootStack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
