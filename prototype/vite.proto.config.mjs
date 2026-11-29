import base from '../vite.config.js';
export default { ...base, cacheDir: 'node_modules/.vite-proto', server: { ...base.server, port: 5199, host: '127.0.0.1' } };
