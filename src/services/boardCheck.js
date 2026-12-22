// Board Check (#270, ADR-0024 decision 11): the differences between our Cercanías board and the Adif board. Pure.
// ours: { numbers, line, destination, scheduledMs, delayMin, platform }; adif: rows of adifBoardRows. Only Cercanías (line set) is compared.
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const DELAY_GAP_MIN = 2;

export function compareBoards({ ours, adif, windowEndMs = Infinity }) {
  const effective = (r) => r.scheduledMs + r.delayMin * 60000;
  const cAdif = adif.filter((r) => r.line && effective(r) <= windowEndMs);
  const cOurs = ours.filter((r) => effective(r) <= windowEndMs);
  // Technical numbers go in first so a commercial number that equals another train's technical one wins.
  const adifBy = new Map([...cAdif.map((r) => [r.technicalNumber, r]), ...cAdif.map((r) => [r.number, r])].filter(([n]) => n));
  const differences = [];
  const spelling = [];
  const seen = new Set();
  for (const o of cOurs) {
    const number = o.numbers.find((n) => adifBy.has(n));
    if (!number) { differences.push({ kind: 'extra-ours', number: o.numbers[0], at: o.scheduledMs, row: o }); continue; }
    const a = adifBy.get(number);
    seen.add(a);
    if (Math.abs(o.delayMin - a.delayMin) >= DELAY_GAP_MIN) differences.push({ kind: 'delay', number, at: a.scheduledMs, ours: o.delayMin, adif: a.delayMin });
    if ((o.platform ?? null) !== (a.platform ?? null)) differences.push({ kind: 'platform', number, at: a.scheduledMs, ours: o.platform ?? null, adif: a.platform ?? null });
    if (plain(o.destination) !== plain(a.destination)) differences.push({ kind: 'destination', number, at: a.scheduledMs, ours: o.destination, adif: a.destination });
    else if (o.destination !== a.destination && !spelling.some(([x, y]) => x === o.destination && y === a.destination)) spelling.push([o.destination, a.destination]);
  }
  for (const a of cAdif) if (!seen.has(a)) differences.push({ kind: 'missing-ours', number: a.number, at: a.scheduledMs, row: a });
  differences.sort((x, y) => x.at - y.at);
  return { differences, spelling };
}
