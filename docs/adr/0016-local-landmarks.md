# 16. Landmarks are searched from a local OpenStreetMap file

Date: 2026-11-29

## Status

Accepted. Extends [ADR-0015](0015-cartociudad-geocoder.md): addresses stay online, named places are local.

## Decision

Search and the journey To field list a **Places** group from `src/data/landmarks.json`, built by `npm run build:landmarks` (`scripts/build_landmarks.cjs`).

- **Source.** OpenStreetMap through Overpass, tiled over the `map_region.json` box. Raw answers are cached in `data/landmarks_raw/` (git-ignored). Entries are kept only within 1 km of a Metro station or EMT stop, the same rule as addresses.
- **Content.** Named places in 18 categories (town halls, museums, attractions, monuments, notable churches, sports venues, education, libraries, culture venues, bars, parks, markets, hospitals, courthouses, malls, beaches, rail and bus stations). Zoo exhibits, disused places and Metro stations are dropped. The same name within 150 m is one place. Search keys: `name`, `name:ca/es/en`, `alt_name`, `short_name`, `official_name`, `old_name`, and a short hand list of aliases attached to real OSM entries (the script prints any alias it cannot place).
- **Loading.** The file is imported dynamically when search or the To field opens, so it is not in the first bundle. If it fails to load, search works without Places. No network call is made while typing.
- **Matching.** Same fuzzy helpers as stations, from 2 characters. The fuzzy score matches a Spanish or English twin of a Valencian word (placa/plaza, aeroport/aeropuerto, carrer/calle, and so on) on the accent-free text, and its weak "letters in order" match counts only for a text at most 2 characters longer than the query (a typo with dropped letters, "benmaclet" for "Benimaclet"), so a long text cannot match nearly anything. A place needs a score of at least "all query words present". Ranking: score, then importance (wikidata or hand-listed), then the shorter name. At most 4 rows in search and 3 in the To field.
- **Order.** The main search lists one fixed order for text: Metro stations, Renfe stations, Places, Addresses, Metro lines, bus lines, bus stops. When the query is a line or stop number ("5", "l5", "linia 9", "bus 95", "99b") the order is lines, bus lines, bus stops, then the rest. Nothing is cut to the dropdown height: the list scrolls, and the keyboard follows the order as drawn. Enter with nothing highlighted picks the first row. An address with the same name as a shown place is dropped, and so is a place with the name of a shown Renfe station. With no row, once the addresses and data files have answered, the list says "Nothing found" (or "Addresses unavailable" when the lookup failed).
- **Popular suggestions.** `src/data/popular_places.json` holds the ten places and five streets of the empty search panel, with OSM coordinates (a street uses the vertex nearest to the middle of its OSM ways that lie within 1 km, or 2 km for Blasco Ibáñez, of an anchor Metro station or EMT stop, read from the cached walking-graph ways, so a namesake in another town is never picked). The script exits non-zero when one of them is missing. It is a separate small file, so the panel works offline and without the lazy file.
- **Attribution.** About & Legal credits OpenStreetMap contributors (ODbL) for landmark names and locations as well.

## Considered Options

- **Photon or Nominatim at typing time.** Rejected: sends every keystroke to a community server, with no offline use.
- **CartoCiudad only.** Rejected: it answers addresses, not "Mercat Central" or "Ayuntamiento".

## Consequences

- The data is a snapshot: rerun `npm run build:landmarks` to refresh it.
- Bars and schools make up most entries; they match only on words, and important places rank above them.
- Bus lines are no longer suggested before typing; they are found by typing a line number or name.
