# Service status: what each operator publishes

Checked 2026-12-23 from a home connection in Spain, with a browser `User-Agent`. Decisions are in [ADR-0026](../adr/0026-operator-notices-and-network-status.md).

| Network | Source | Texts | Structure | Seen that day |
|---|---|---|---|---|
| Metrovalencia (metro and tram) | `https://www.fgv.es/fgv/app/{es,ca,en}/api/v1/V/incidencias` (JSON) | three languages by URL (`va` is 404) | `{"incidencias":[],"incidencias_translations":[]}`: **the shape of a real incident is unknown** | empty |
| Metrovalencia (metro and tram) | `https://www.metrovalencia.es/es/avisos-e-incidencias/`, `/ca/avisos-i-incidencies/`, `/en/service-updates/` (HTML) | es, ca, en; the address of a lift stays in Spanish | one `section.linea--aviso-accesibilidad` per station: station id, lines (icon `alt`), fault text | one broken lift, Beniferri |
| EMT | `https://www.emtvalencia.es/wp/estado-del-servicio/`, `/wp/ca/estat-del-servei/` (HTML, 3.2 MB, 2.2 MB compressed: inline images) | es, ca; the English page (`/wp/en/breaking-news/`) has Spanish texts and month-first dates | one `section.estado-servicio` per active notice: type icon, title, link, start, optional end, short text, lines (icon `alt`) | 21: 5 `incidencia`, 15 `informacion`, 1 `normalizacion` |
| MetroBus (Met Go) | `https://metgovalencia.com/avisos-de-lineas/` (HTML) | es | a list of buttons: title and link to a PDF. No dates, type or lines apart from the title. One "Actualizado a fecha" for the page | 6 |
| Renfe Cercanías | `https://gtfsrt.renfe.com/alerts.json` (GTFS-RT, all Spain, 64 KB) | es and Valencian, **both labelled `es`**; Spanish comes first | `routeId` starting with `40` is Valencia and ends in the line (`40T0002C1`); start only; no title, cause or effect | 5 of 72 |

## Traps
- EMT also has a JSON list, `/wp/wp-json/wp/v2/estado-servicio`. It is **not usable alone**: it holds 407 notices, ended ones included, with no end date or type, and only 12 of the 21 active ones were in its newest 100.
- EMT marks a detour for road works as `incidencia`. Three of its active notices date from January 2020.
- Metrovalencia's news feed (`/es/feed/`) is press releases, not service status.
- Finding the 21 notices in EMT's page text took under 2 ms on a Mac (string search, no HTML parser). Time on Cloudflare is not measured.
- Not tested: whether EMT, metrovalencia.es and Met Go answer Cloudflare's servers. FGV refused Netlify's.
- `robots.txt`: Metrovalencia, FGV and Met Go allow everything; EMT has none.

## Official pages for the user (all answered 200)

| Network | es | ca | en |
|---|---|---|---|
| Metrovalencia | `/es/avisos-e-incidencias/` | `/ca/avisos-i-incidencies/` | `/en/service-updates/` |
| EMT | `/wp/estado-del-servicio/` | `/wp/ca/estat-del-servei/` | `/wp/en/breaking-news/` |
| MetroBus | `https://metgovalencia.com/avisos-de-lineas/` | same | same |
| Renfe | `https://www.renfe.com/es/es/cercanias/cercanias-valencia` | `.../es/va/...` | `.../es/en/...` |
