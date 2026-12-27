// The tests build local dates for what a phone in Valencia shows; service time is Madrid time (#228), so pin the zone.
// madridTime.test.js sets other zones itself.
export default function setup() {
  process.env.TZ = 'Europe/Madrid';
}
