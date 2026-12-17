// Sistema de Diseño Global - SuperMerca2
// Estética "Mercado fresco": tema claro, cálido y legible bajo la luz fuerte de un supermercado.
// Verde hoja = acción principal / Casa · Mostaza = Campo · Tomate = vencido / eliminar.

const PALETTE = {
  paper: '#F5F2EC',      // fondo de la app (papel cálido)
  paperDeep: '#EDE8DF',  // fondos secundarios, chips, filas alternas
  white: '#FFFFFF',
  input: '#FAF8F4',

  ink: '#1B1A17',        // texto principal
  ink2: '#5C574F',       // texto secundario
  ink3: '#8E877B',       // texto tenue / placeholders

  line: '#E6E0D6',       // bordes
  lineStrong: '#D2C9BA',

  leaf: '#1E7A4F',       // principal
  leafDark: '#155C3A',
  leafSoft: '#E2F0E7',

  sprout: '#2E9E62',     // éxito / Casa
  sproutSoft: '#E3F4EA',

  mustard: '#C7861B',    // Campo / advertencias
  mustardText: '#9A6610',
  mustardSoft: '#FBEFD6',

  tomato: '#D64532',     // vencido / eliminar / en vivo
  tomatoDark: '#B33424',
  tomatoSoft: '#FBE4DF',

  sea: '#2F6FB3',        // información / vencimiento lejano
  seaSoft: '#E2ECF7',
};

export const COLORS = {
  // ---- Tokens semánticos (usar estos en código nuevo) ----
  bg: PALETTE.paper,
  bgAlt: PALETTE.paperDeep,
  surface: PALETTE.white,
  input: PALETTE.input,

  text: PALETTE.ink,
  textSecondary: PALETTE.ink2,
  textMuted: PALETTE.ink3,
  onPrimary: PALETTE.white, // texto/íconos sobre botones de color

  border: PALETTE.line,
  borderStrong: PALETTE.lineStrong,

  primary: PALETTE.leaf,
  primaryDark: PALETTE.leafDark,
  primarySoft: PALETTE.leafSoft,

  success: PALETTE.sprout,
  successSoft: PALETTE.sproutSoft,
  warning: PALETTE.mustard,
  warningText: PALETTE.mustardText,
  warningSoft: PALETTE.mustardSoft,
  danger: PALETTE.tomato,
  dangerDark: PALETTE.tomatoDark,
  dangerSoft: PALETTE.tomatoSoft,
  info: PALETTE.sea,
  infoSoft: PALETTE.seaSoft,

  casa: PALETTE.sprout,
  casaSoft: PALETTE.sproutSoft,
  campo: PALETTE.mustard,
  campoSoft: PALETTE.mustardSoft,

  overlay: 'rgba(27, 26, 23, 0.45)',

  // ---- Nombres anteriores (compatibilidad con pantallas existentes) ----
  bgDark: PALETTE.paper,
  bgSurface: PALETTE.paperDeep,
  bgCard: PALETTE.white,
  bgCardElevated: PALETTE.white,
  bgInput: PALETTE.input,
  borderLight: PALETTE.lineStrong,
  borderHighlight: 'rgba(30, 122, 79, 0.35)',
  borderEmerald: 'rgba(46, 158, 98, 0.35)',
  borderAmber: 'rgba(199, 134, 27, 0.35)',
  cyan: PALETTE.leaf,
  cyanDark: PALETTE.leafDark,
  cyanGlow: PALETTE.leafSoft,
  emerald: PALETTE.sprout,
  emeraldGlow: PALETTE.sproutSoft,
  amber: PALETTE.mustard,
  amberLight: PALETTE.mustardText,
  amberGlow: PALETTE.mustardSoft,
  rose: PALETTE.tomato,
  roseDark: PALETTE.tomatoDark,
  roseGlow: PALETTE.tomatoSoft,
  sky: PALETTE.sea,
  textDark: PALETTE.white, // antes: texto oscuro sobre botones cian -> ahora blanco sobre verde
};

export const SHADOWS = {
  card: {
    shadowColor: '#3B2F1E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  raised: {
    shadowColor: '#3B2F1E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
  // compatibilidad
  glowCyan: {
    shadowColor: '#1E7A4F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 4,
  },
};

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  full: 9999,
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
};

export const TYPE = {
  display: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, color: PALETTE.ink },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3, color: PALETTE.ink },
  heading: { fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: PALETTE.ink },
  body: { fontSize: 15, fontWeight: '500', color: PALETTE.ink },
  caption: { fontSize: 13, fontWeight: '500', color: PALETTE.ink2 },
  overline: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase', color: PALETTE.ink3 },
};
