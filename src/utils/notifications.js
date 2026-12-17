import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { isRunningInExpoGo } from 'expo';

// Detectar si la aplicación se está ejecutando dentro de Expo Go.
// isRunningInExpoGo() es la detección oficial (SDK 58); las otras quedan de respaldo.
export const isExpoGo =
  isRunningInExpoGo() ||
  Constants.appOwnership === 'expo' ||
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let NativeNotifications = null;

// En Expo Go en Android (SDK 53+), importar expo-notifications a nivel raíz dispara
// un error fatal no capturable de push notifications. Por ello, solo cargamos la librería
// nativa cuando la app corre como APK / Development Build independiente.
if (!isExpoGo) {
  try {
    NativeNotifications = require('expo-notifications');
  } catch (err) {
    console.warn('[notifications] No se pudo cargar expo-notifications nativo:', err);
  }
}

// Objeto seguro que delega en la librería nativa cuando está disponible (APK)
// o provee un fallback seguro sin caídas en Expo Go.
export const Notifications = NativeNotifications || {
  setNotificationHandler: (handler) => {
    // No-op seguro en Expo Go
  },
  getPermissionsAsync: async () => ({ status: 'granted' }),
  requestPermissionsAsync: async () => ({ status: 'granted' }),
  setNotificationChannelAsync: async (channelId, channelConfig) => {},
  scheduleNotificationAsync: async (request) => {
    console.log('[notifications] [Expo Go Simulación] Alarma programada:', request?.content?.title);
    return 'mock-notification-id-' + Math.random().toString(36).substr(2, 9);
  },
  cancelScheduledNotificationAsync: async (id) => {},
  cancelAllScheduledNotificationsAsync: async () => {},
  AndroidImportance: {
    DEFAULT: 3,
    HIGH: 4,
    MAX: 5,
  },
  SchedulableTriggerInputTypes: {
    DATE: 'date',
    TIME_INTERVAL: 'timeInterval',
    CALENDAR: 'calendar',
    DAILY: 'daily',
    WEEKLY: 'weekly',
    YEARLY: 'yearly',
  }
};

export default Notifications;
