/** Text from an operator (a line, a stop, a destination) goes into markup only through this: it is data, never HTML (#436). */
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
