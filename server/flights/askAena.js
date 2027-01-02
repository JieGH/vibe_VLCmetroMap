// How Aena is asked and what a whole long list looks like, shared by our routes and by the app's Direct Read (#572, ADR-0040).

// The address is unique each time because Aena's cache serves the plain one up to 9 minutes old. Our server sends no User-Agent:
// Aena answers without.
export const askAena = async (fetch, type, t, days = '', init) => {
  const res = await fetch(`https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=${type}${days}&t=${t}`, init);
  if (!res.ok) throw new Error(`Aena answered ${res.status}`);
  return res;
};

// A list of flights, complete to its end: text or bytes. Only the first 2 KB and the last characters are read (the server has little processor time).
export const isWholeList = (body) => {
  const ends = (from, to) => (typeof body === 'string' ? body.slice(from, to) : new TextDecoder().decode(body.subarray(from, to))).replace(/\s/g, '');
  const head = ends(0, 2048);
  return head.startsWith('[{') && head.includes('"numVuelo"') && ends(-64).endsWith('}]');
};
