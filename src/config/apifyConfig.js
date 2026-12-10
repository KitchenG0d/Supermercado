// Configuración de Apify para Supermercados Chilenos (Unimarc, Líder, Tottus)
// El token se lee desde la variable de entorno EXPO_PUBLIC_APIFY_TOKEN (archivo .env local, no subido a GitHub)
export const APIFY_TOKEN = process.env.EXPO_PUBLIC_APIFY_TOKEN || '';

// Actores de Scrapers Chile
export const APIFY_ACTOR_ID = 'scraperschile~unimarc';
export const APIFY_UNIMARC_ACTOR_ID = 'scraperschile~unimarc';
export const APIFY_LIDER_ACTOR_ID = 'scraperschile~lider-cl';
export const APIFY_TOTTUS_ACTOR_ID = 'scraperschile~tottus';

