// MapLibre draws with WebGL2; without it the map cannot start, so the app says so instead of showing an empty map (#417).
export function webgl2Supported(doc = globalThis.document) {
  try {
    const gl = doc.createElement('canvas').getContext('webgl2');
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext(); // a phone allows only a few; give this one back before the map asks
    return Boolean(gl);
  } catch {
    return false;
  }
}
