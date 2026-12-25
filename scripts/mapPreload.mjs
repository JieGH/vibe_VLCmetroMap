// The map code is a lazy chunk with a hashed name, so index.html cannot name it: vite.config.js inserts a preload for it
// at build time. A build with no such chunk, or with two, must fail instead of shipping without the preload.
export function mapViewChunk(bundle) {
  const files = Object.keys(bundle).filter((f) => /^assets\/MapView-[^/]*\.js$/.test(f));
  if (files.length !== 1) throw new Error(`Expected one assets/MapView-*.js chunk to preload, found ${files.length}.`);
  return files[0];
}
