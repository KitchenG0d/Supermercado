import React, { useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { View, LogBox, Platform, Alert } from 'react-native';
import { Notifications } from './src/utils/notifications';
import Constants, { ExecutionEnvironment } from 'expo-constants';

import { enableScreens } from 'react-native-screens';
enableScreens(true);

// Ignorar alertas de Expo Go sobre notificaciones Push
LogBox.ignoreLogs([
  'expo-notifications: Android Push notifications',
  '`expo-notifications` functionality is not fully supported in Expo Go'
]);

// Configure notifications handler de forma segura
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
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

// Configure notifications handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

import { COLORS } from './src/theme/theme';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

// History Stack to allow detail navigation
function HistoryStack() {
  return (
    <Stack.Navigator 
      screenOptions={{ 
        headerStyle: { 
          backgroundColor: COLORS.bgDark,
          borderBottomWidth: 1,
          borderBottomColor: COLORS.border
        },
        headerTintColor: COLORS.text,
        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: COLORS.text }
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
              width: 38,
              height: 38,
              borderRadius: 12,
              backgroundColor: focused ? 'rgba(0, 229, 255, 0.12)' : 'transparent',
            }}>
              <Ionicons name={iconName} size={focused ? size + 1 : size} color={focused ? COLORS.cyan : color} />
            </View>
          );
        },
        tabBarActiveTintColor: COLORS.cyan,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelStyle: {
          fontWeight: '700',
          fontSize: 10.5,
          marginTop: -2,
          marginBottom: Platform.OS === 'ios' ? 0 : 2
        },
        tabBarStyle: {
          backgroundColor: COLORS.bgDark,
          borderTopWidth: 1,
          borderTopColor: COLORS.border,
          paddingBottom: Math.max(insets.bottom, 6),
          paddingTop: 6,
          height: 64 + Math.max(insets.bottom - 10, 0),
          elevation: 15,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.4,
          shadowRadius: 12,
        },
        headerStyle: {
          backgroundColor: COLORS.bgDark,
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 1,
          borderBottomColor: COLORS.border,
        },
        headerTintColor: COLORS.text,
        headerTitleStyle: {
          fontWeight: '800',
          fontSize: 18,
          color: COLORS.text,
        },
        sceneContainerStyle: {
          backgroundColor: COLORS.bgDark
        }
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
  useEffect(() => {
    (async () => {
      try {
        // En Expo Go (SDK 53+), las notificaciones push de Android lanzan error.
        // En la compilación final APK (EAS Build) funcionan de forma nativa completa.
        const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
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

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <NavigationContainer>
        <RootStack.Navigator 
          initialRouteName="Home"
          screenOptions={{
            animation: 'slide_from_right',
            animationDuration: 200,
            headerStyle: { 
              backgroundColor: COLORS.bgDark,
              borderBottomWidth: 1,
              borderBottomColor: COLORS.border
            },
            headerTintColor: COLORS.text,
            headerTitleStyle: { fontWeight: '800', fontSize: 18, color: COLORS.text }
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
