// Sistema de Diseño Global - SuperMerca2
// Estética: Dark Futuristic / Fintech / Glassmorphism

export const COLORS = {
  // Fondos y Superficies
  bgDark: '#070b15',        // Fondo base de la app
  bgSurface: '#0b1120',     // Superficie de nivel 1
  bgCard: '#0f172a',        // Superficie de tarjetas / modales
  bgCardElevated: '#131d35',// Tarjetas destacadas / hover
  bgInput: '#0d1527',       // Fondo de inputs

  // Bordes
  border: '#1e293b',
  borderLight: '#334155',
  borderHighlight: 'rgba(0, 229, 255, 0.25)',
  borderEmerald: 'rgba(16, 185, 129, 0.3)',
  borderAmber: 'rgba(245, 158, 11, 0.3)',

  // Acentos de Color
  cyan: '#00e5ff',          // Principal / Brand / Acción primaria
  cyanDark: '#06b6d4',      // Secundario cian
  cyanGlow: 'rgba(0, 229, 255, 0.15)',

  emerald: '#10b981',       // Inventario Casa / Ahorros / Confirmación
  emeraldGlow: 'rgba(16, 185, 129, 0.15)',

  amber: '#f59e0b',         // Inventario Campo / Ofertas
  amberLight: '#fbbf24',    // Texto ámbar brillante
  amberGlow: 'rgba(245, 158, 11, 0.15)',

  rose: '#f43f5e',          // Vencidos / Eliminar / Live
  roseDark: '#e11d48',
  roseGlow: 'rgba(244, 63, 94, 0.15)',

  sky: '#38bdf8',           // Vencimiento lejano / Info

  // Tipografía
  text: '#f8fafc',          // Texto principal de alto contraste
  textSecondary: '#94a3b8', // Subtítulos y metadatos
  textMuted: '#64748b',     // Placeholders y notas
  textDark: '#050811',      // Texto sobre botones muy brillantes

  // Estados
  success: '#10b981',
  warning: '#f59e0b',
  danger: '#f43f5e',
  info: '#00e5ff',
};

export const SHADOWS = {
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 4,
  },
  glowCyan: {
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 5,
  },
};

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
};
