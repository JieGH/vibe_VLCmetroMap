// Opens this app's page in the system Settings so a viewer who refused location can turn it on.
// iPhone: Capacitor's WKWebView hands any window.open to UIApplication.open, and `app-settings:` is the URL of
// this app's page. Android needs a small native plugin, `AppSettings.open()`, that
// launches ACTION_APPLICATION_DETAILS_SETTINGS for the app's package; see
// docs/capacitor/permissions-rationale.md. Resolves false when the plugin is not
// there, so the snackbar can simply stay on screen.
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';

let plugin = null;
const get = () => {
  if (!plugin) plugin = registerPlugin('AppSettings');
  return plugin;
};

export const openAppSettings = async () => {
  if (Capacitor.getPlatform() === 'ios') { window.open('app-settings:'); return true; } // returns null there, whatever happens
  try {
    await get().open();
    return true;
  } catch {
    return false;
  }
};

// Light or Dark chosen in the app, not the phone's: the status bar icons must follow it or they vanish on the map.
// Android: AppSettings.setTheme (MainActivity.applyBars). iPhone: Capacitor's own SystemBars.
// `auto`: the next cold start on Android follows the phone, not the theme of today.
export const setBarsTheme = async (dark, auto) => {
  try {
    if (Capacitor.getPlatform() === 'android') await get().setTheme({ dark, auto });
    else await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  } catch {
    // No native shell (web) or an old build without the plugin method: the bars keep the phone's look.
  }
};
