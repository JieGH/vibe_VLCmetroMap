import { Capacitor } from '@capacitor/core';

/**
 * True only inside the native Capacitor app (Capacitor's Android shell). The web
 * build, including a phone's Chrome, and the iOS app answer false, so the
 * Material 3 design stays exclusive to the Capacitor app.
 */
export const isAndroid = () => {
  try {
    return Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
};

/** The Google Play build (scripts/build-play-aab.sh), not the GitHub APK. */
export const isPlayBuild = () => import.meta.env.VITE_PLAY === '1';

/** The GitHub APK offers its own updates. The Google Play build must not: Play updates it. */
export const updatesFromGitHub = () => isAndroid() && !isPlayBuild();

/** The name a native app reports to the Usage Log and to feedback; the Play build and the GitHub APK differ. */
export const nativePlatformName = () => (isAndroid() ? (isPlayBuild() ? 'Android Play' : 'Android Native') : 'iOS Native');
