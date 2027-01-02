import { Capacitor } from '@capacitor/core';

/**
 * True only inside the Android app (Capacitor's Android shell). The website,
 * also in a phone's Chrome, and the iOS app answer false.
 */
export const isAndroid = () => {
  try {
    return Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
};

/** The website in an Android browser that reports Back through CloseWatcher. */
export const isAndroidWebWithBack = () => !Capacitor.isNativePlatform() && /Android/i.test(navigator.userAgent) && 'CloseWatcher' in window;

/** The Google Play build (scripts/build-play-aab.sh), not the GitHub APK. */
export const isPlayBuild = () => import.meta.env.VITE_PLAY === '1';

/** The GitHub APK offers its own updates. The Google Play build must not: Play updates it. */
export const updatesFromGitHub = () => isAndroid() && !isPlayBuild();

/** The name a native app reports to the Usage Log and to feedback; the Play build and the GitHub APK differ. */
export const nativePlatformName = () => (isAndroid() ? (isPlayBuild() ? 'Android Play' : 'Android Native') : 'iOS Native');
