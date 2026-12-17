// Configuración de Metro (empaquetador de Expo).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Firebase JS SDK + Expo SDK 53 o superior:
// con "package exports", Metro carga DOS copias de @firebase/app
// (ESM para `import` y CJS para `require`). Auth se registra en una y la app
// la busca en la otra -> "Component auth has not been registered yet".
//
// Solo para los paquetes de Firebase se resuelve sin "exports", así todos usan
// la misma copia. El resto (React Native 0.88 sí necesita "exports") queda igual.
const isFirebase = (name) => name === 'firebase' || name.startsWith('firebase/') || name.startsWith('@firebase/');

const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstreamResolve || context.resolveRequest;
  if (isFirebase(moduleName)) {
    return resolve({ ...context, unstable_enablePackageExports: false }, moduleName, platform);
  }
  return resolve(context, moduleName, platform);
};

if (!config.resolver.sourceExts.includes('cjs')) {
  config.resolver.sourceExts.push('cjs');
}

module.exports = config;
