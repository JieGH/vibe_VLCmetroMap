// MapLibre draws with WebGL2; without it the map cannot start, so the app says so instead of showing an empty map (#417).
export function webgl2Supported(doc = globalThis.document) {
  try {
    return Boolean(doc.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}
