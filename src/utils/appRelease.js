// The version people see, for example 1.34.0: vite.config.js reads it from android/version.properties.
export const APP_RELEASE = typeof __APP_RELEASE__ !== 'undefined' ? __APP_RELEASE__ : 'dev';
