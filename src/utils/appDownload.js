// Stable links: every release attaches `Xarxa-capacitor.apk`, and `latest` always resolves to the newest one,
// so neither the website nor the README needs editing when a new version ships.
export const APK_URL =
  'https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk';
export const RELEASE_URL = 'https://github.com/JieGH/vibe_VLCmetroMap/releases/latest';

export const isIosDevice = (userAgent = '', maxTouchPoints = 0) =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
