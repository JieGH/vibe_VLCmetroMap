// The pure part of `npm run check:status`: turns the result of each read into report lines and an exit code.
// A row is { source, lang?, count } when the source has the expected structure, or { source, lang?, error } when it has not.
export function summarize(rows) {
  const lines = rows.map(({ source, lang, count, error }) => {
    const name = `${source}${lang ? ` (${lang})` : ''}`.padEnd(28);
    return error === undefined ? `ok      ${name} ${count} notice${count === 1 ? '' : 's'}` : `BROKEN  ${name} ${error}`;
  });
  const broken = [...new Set(rows.filter((r) => r.error !== undefined).map((r) => r.source))];
  lines.push(broken.length ? `\n${broken.length} source${broken.length === 1 ? '' : 's'} without the expected structure: ${broken.join(', ')}` : '\nEvery source has the expected structure.');
  return { lines, code: broken.length ? 1 : 0 };
}
