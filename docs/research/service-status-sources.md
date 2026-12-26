# Service status: what each operator publishes

Checked 2026-12-23 from a home connection in Spain, with a browser `User-Agent`. Decisions are in [ADR-0026](../adr/0026-operator-notices-and-network-status.md).

| Network | Source | Texts | Structure | Seen that day |
|---|---|---|---|---|
| Metrovalencia (metro and tram) | `https://www.fgv.es/fgv/app/{es,ca,en}/api/v1/V/incidencias` (JSON) | three languages by URL (`va` is 404) | `{"incidencias":[],"incidencias_translations":[]}`; the real shape is below (2026-12-26) | empty |
| Metrovalencia (metro and tram) | `https://www.metrovalencia.es/es/avisos-e-incidencias/`, `/ca/avisos-i-incidencies/`, `/en/service-updates/` (HTML) | es, ca, en; the address of a lift stays in Spanish | one `section.linea--aviso-accesibilidad` per station: station id, lines (icon `alt`), fault text | one broken lift, Beniferri |
| Metrovalencia (metro and tram) | `POST https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php` (JSON with two HTML parts), the list of the home page, added 2026-12-26 | es, ca, en | see below | 1 incident, 1 special service |
| EMT | `https://www.emtvalencia.es/wp/estado-del-servicio/`, `/wp/ca/estat-del-servei/` (HTML, 3.2 MB, 2.2 MB compressed: inline images) | es, ca; the English page (`/wp/en/breaking-news/`) has Spanish texts and month-first dates | one `section.estado-servicio` per active notice: type icon, title, link, start, optional end, short text, lines (icon `alt`) | 21: 5 `incidencia`, 15 `informacion`, 1 `normalizacion` |
| MetroBus (Met Go) | `https://metgovalencia.com/avisos-de-lineas/` (HTML) | es | a list of buttons: title and link to a PDF. No dates, type or lines apart from the title. One "Actualizado a fecha" for the page | 6 |
| Renfe Cercanías | `https://gtfsrt.renfe.com/alerts.json` (GTFS-RT, all Spain, 64 KB) | es and Valencian, **both labelled `es`**; Spanish comes first | `routeId` starting with `40` is Valencia and ends in the line (`40T0002C1`); start only; no title, cause or effect | 5 of 72 |

## Traps
- EMT also has a JSON list, `/wp/wp-json/wp/v2/estado-servicio`. It is **not usable alone**: it holds 407 notices, ended ones included, with no end date or type, and only 12 of the 21 active ones were in its newest 100.
- EMT marks a detour for road works as `incidencia`. Three of its active notices date from January 2020.
- Metrovalencia's news feed (`/es/feed/`) is press releases, not service status.
- Finding the 21 notices in EMT's page text took under 2 ms on a Mac (string search, no HTML parser). Cloudflare: see below.
- FGV refused Netlify's servers in the past. Cloudflare's are answered, see below.
- `robots.txt`: Metrovalencia, FGV and Met Go allow everything; EMT has none.

## From archived pages (Internet Archive, read 2026-12-23)
- **Metrovalencia** (17 Spanish pages, 2022 to 2025): with no broken lift the page says "Todos los ascensores en funcionamiento." ("Tots els ascensors en funcionament."); the English words are unknown. One station can have several faults on one day. Only lift and ramp faults were ever seen there, no service cut.
- **EMT** (4 pages): the list is paginated above 24 notices (`?paged=2`, seen in October 2025). We read the first page and say that a part could not be checked.
- **Met Go** (3 pages): the same intro sentence, date and buttons each time.

## From Cloudflare (#292)
Measured 2026-12-23 09:50 CET with a temporary Worker (deleted since), Madrid location, three reads each, browser `User-Agent`. Every read answered 200 with the expected marks.

| Source | Answer time | CPU per request |
|---|---|---|
| EMT, one page (3.2 million characters) | 1.5 to 1.9 s | 6 to 26 ms |
| EMT, es and ca in one request | 1.9 and 2.2 s | 11 and 16 ms |
| Metrovalencia notices page | 0.3 to 0.8 s | 0 to 3 ms |
| FGV `incidencias` | 0.03 to 0.5 s | 0 to 1 ms |
| Met Go | 1.5 to 1.7 s | 1 to 3 ms |
| Renfe `alerts.json` | 0.01 to 0.07 s | 0 to 1 ms |

CPU covers reading the page as text and counting a word in it, not our parsing.

- **CPU limit:** our account behaves like Cloudflare's Free plan (10 ms per request; the plan itself was not looked up). A test loop was let through up to about 2 s at first, and after a few such requests was stopped at 20 to 50 ms (error 1102). So a rare EMT read passes, a frequent one would not: the reduced result must be cached and shared, never the page read per visitor.
- **Memory:** both EMT pages in one request stayed inside the limit (128 MB).
- **Cache:** `caches.default` works between isolates of the location: stored by one, found by another. Module memory does not: ten requests in a row reached four isolates. `fetch` with `cf.cacheTtl` also works (HIT), but each hit still costs the CPU of reading the page.
- **Never share a promise between requests there.** If the request that started a read ends early (the user closes the app), every other request waiting for it fails with error 1101 (seen twice in three tries).
- The cache was tested on `workers.dev`, not on `xarxa.net`.

## Official pages for the user (all answered 200)

| Network | es | ca | en |
|---|---|---|---|
| EMT | `/wp/estado-del-servicio/` | `/wp/ca/estat-del-servei/` | `/wp/en/breaking-news/` |
| MetroBus | `https://metgovalencia.com/avisos-de-lineas/` | same | same |
| Metrovalencia (changed 2026-12-26) | `/es/` | `/ca/` | `/en/` (the home page: only it shows service incidents) |
| Renfe (changed 2026-12-26) | `https://grupo.renfe.com/es/es/sala-de-prensa/avisos` | same (the `va` and `en` versions are 404) | same |
| Airport (added 2026-12-26) | `https://www.aena.es/es/valencia.html` | `https://www.aena.es/va/valencia.html` | `https://www.aena.es/en/valencia.html` |

## Found on 2026-12-26

**FGV `incidencias`, a real incident.** `{"incidencias":[{"id":11913507,"linea_id":57,"fecha":null,"sede":"V","created_at":…}],"incidencias_translations":[{"incidencia_id":11913507,"titulo":"","descripcion":"Los tranvías pueden circular con retraso. Disculpen las molestias.","locale":"ES"},…CA, EN]}`. All three translations come in every language address, so one answer is enough. The `titulo` was empty; the text is in `descripcion`. FGV deletes and recreates the entry with a new id about every 5 minutes, and `created_at` is renewed with it, so it is not the start of the incident; an answer can also be caught empty between the delete and the create. `linea_id` is FGV's own id: its `lineas` endpoint (`/fgv/app/es/api/v1/V/lineas`) gives 42 to 50 for lines 1 to 9 (`linea_id_FGV` 1 to 9) and 57 for line 10.

**Where the site shows incidents.** The notices page (`avisos-e-incidencias`) lists lifts only. Service incidents are on the **home page**, in a list that its script fills from an AJAX call: `POST …/functions/ajax-no-wp.php`, form body `action=formularios_ajax` and `data=action=comprobar-usuario&lang={es|ca|en}` (the inner string is one encoded value), header `X-Requested-With: XMLHttpRequest`, browser `User-Agent`. The answer is JSON with `htmlAlertasPrioritarias` (incidents) and `htmlAlertas` (other notices of interest, with a header that holds the count `js-avisos-count` "(N)"). Each notice is `li.lista-avisos__item` with `data-categoria` (`incidencia`, `servicio_especial`, …); an empty list has an item with class `lista-avisos__item--empty`. The text is `h2.aviso-title`, the lines are icons `icono--linea-N`, and an optional link is `a.lista-avisos__link-text`.

**Renfe notice pages.** An alert of Valencia often says only "Plan alternativo…. Más información: <url>". The pages under `www.renfe.com/…/avisos/…` and `grupo.renfe.com/…/noticias/…` hold the reason in `<wrg-richtext>` blocks: the first has the `<h1>` (and at most a date line), the next ones the paragraphs, which are what we use. A missing page answers a page saying "Esta página no existe".

**Aena's page of the airport** (`aena.es/{es,va,en}/valencia.html`, `ca` is 404; the page has `aeropuerto-home`). Notices are in `<section id="avisos">`, one `<article class="nivel-… aviso">` each: title in `div.titulo`, text in `span.texto-aviso`, and often a `div.lightbox` with a nested `<article>` (a leaflet or PDF), which is not part of the text. No section means no notices. 22 archived pages (2021 to 2025) show the levels `nivel-info`, `nivel-leve` and `nivel-urgente`: Aena marks travel advice (Brexit, mpox, the UK entry permit, Covid rules) as `nivel-urgente`, and the one operational text seen ("Hay terminales inoperativas", Covid, 2021) is also urgent. So the level says nothing about operations, and the kind comes from the words. Cancelled and diverted flights come from the Flight Board (status `cancelled` and `diverted`).
