# 34. A Region Picture under the map, instead of faster tiles

Date: 2026-12-30

## Status

Accepted and built (#509, #510, #511), released with 1.42.0. The owner said to publish it on 2026-12-30, with the test version ready but no phone result recorded, so the phone part of decision 8 stays open in #512. Measured on a slowed-down Mac, the empty time on a zoom-out fell from about 0.7 s to 0, also on the first one after opening. Grilled 2026-12-30; the owner asked for the recommended answers to be taken as given.

## Context

When someone zooms out, the area around the tiles already on screen is an Empty Map until new tiles are prepared. The Android app has all map data on the phone, so this is not a download there; on the website the first visit to an area is also a download.

Measured on v1.41.2 with the browser held on a Mac's slow cores, zoom 15.5 to 11 in 0.6 s: part of the screen is empty for 0.39 to 0.49 s, up to about 90 % of it. With the wide view already prepared it is 0 s. Files in memory, a second worker, both together, no names and keeping pending tiles gave 0.41 to 0.46 s, which is inside the noise; a lower resolution gave 0.50 s. These are not phone numbers. The bench task of #510 downloads the map parts at 4G speed, so its times are longer (0.68 to 0.80 s).

In the dark theme the empty area (`#34373d`) is lighter than the land (`#1f1f1f`), so it flashes.

## Decisions

1. **One solution for the website and the app.** They share the map code and look the same.
2. **The empty area has the colour of the land,** in both themes.
3. **A Region Picture lies under the tiles:** the whole region without names, lines or stops, one per theme, 1536 px wide. Trial pictures were 138 kB (light) and 102 kB (dark), and take about 24 MB of memory, because the map library keeps the decoded picture (11.8 MB) beside the copy on the graphics chip. 2048 px would take about 42 MB for a sharpness that is seen for less than a second.
4. **It is made from our own map style and map data by a script, and committed,** because the website's build has no browser. A test fails when style or data change and the picture was not made again.
5. **It loads after the map in view has finished drawing,** only for the current theme, and not with data saving on. Someone who zooms out before that sees the land colour. A failed load changes nothing for the user. It is put on the map at the first movement after that: added at once, its arrival drew the standing map again and the bench measured Map Complete 0.9 s later on a slow connection.
6. **It shows below zoom 14 only.** Closer in, its few pixels would be large blurred patches.
7. **It can be switched off with `?mapPicture=0`,** and is on by default.
8. **It ships only if the measured empty time falls clearly beyond the noise and the owner sees it on a phone.** Otherwise only decision 2 ships.

## Considered and not taken

- A second worker, keeping pending tiles, reading files ahead, a lower resolution: no measurable gain.
- A second set of coarse tiles under the map: tried, it did not help; the map library prepares those again at each zoom level too.
- Less detail in the wide views: a plainer map for everyone.
- Remembering more prepared tiles: waits for a memory measurement on a phone (#514).

## Consequences

- New map data or map colours need new pictures.
- The rough map is blurred for a moment before the sharp one appears.
- Stutter while moving is not solved by this. It was the same with every tile ready; it comes from the markers (#362).
