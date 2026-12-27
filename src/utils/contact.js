// Who made the app and how to reach them, shown at the bottom of the sidebar.
export const AUTHOR_NAME = 'Jie';

// Every mailto: link in the app is built from this.
export const CONTACT_EMAIL = 'contact@xarxa.net';

// The full policy page: only English has its own page; the other languages read the Spanish one first.
export const policyUrl = (language) => (language === 'en' ? 'https://xarxa.net/privacy/en' : 'https://xarxa.net/privacy');
