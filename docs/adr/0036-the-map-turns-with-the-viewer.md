# 36. The map turns with the viewer, and stays flat

Date: 2027-01-01

## Status

Built (#544, #545, #546); the check of the turned map and the phone test (#543) are open.

Three things differ from the text below or add to it (#546):

- **"Centred" does not ask for running tracking.** The centre pin that a locate drops stops the tracker (ADR-0013), so decision 4 would never hold. "Centred" is: the camera still follows the dot, no Journey screen, and the dot is younger than the 10 minutes after which tracking rests. The pin publishing itself keeps following on. The tracker runs while Heading-up is on. Once the dot is 45 m from the pin, the pin's sheet is published again at the dot, as in normal tracking, without a pick or a camera move; bus arrivals follow the rules of ADR-0013. The pin itself is hidden while the map turns, because its ball would cover the cone.
- **Every pick ends following,** also a line, a Renfe Station or a quick button, which kept it before: a pick moves the camera elsewhere (#95).
- **Reduced motion** makes the turn to the Device Heading and the turn back north instant. The small steps while turning stay eased, because 3 degree jumps flicker more than a glide and the viewer asked for a turning map.

Accepted as a design. The owner asked for a toggle like the one in Google Maps, without the 3D effect, and for the recommended answers of the grilling to be taken as given. Builds on [ADR-0012](0012-battery-aware-live-location-tracking.md) (following) and [ADR-0013](0013-centre-pin-buffered-updates.md) (centre pin).

## Context

The map always opens north up. Two fingers can already turn and tilt it, because those are the defaults of the map library, and nothing on the screen puts it back.

Someone who walks out of a Station wants to know which way to go. That needs the direction the phone points in, which is available while standing still. The direction of travel from GPS is not: it is missing when standing and underground.

## Decisions

1. **The map is always flat.** No tilt by touch, mouse or keyboard. Turning with two fingers stays.
2. **Heading-up follows the Device Heading,** not the direction of travel.
3. **The locate button gets a third state.** Not centred: locate and centre, north up. Centred and north up: Heading-up. Heading-up: back to north up. Holding it still hides the dot.
4. **"Centred" means** the camera follows the dot, live tracking is running (not rested or stopped) and no Journey screen is open. In every other case a press does what it does today. After the launch-time Auto-locate the map is already centred, so the first press can turn it.
5. **A hand gesture on the map ends Heading-up and keeps the angle.** This is the same rule that ends following, pinch and zoom buttons included. Choosing a Station or stop, opening a Journey, or any fit by the app ends it too. Closing the sheet of the dot or its pin removes the dot, so it ends Heading-up too and keeps the angle.
6. **A north button shows only while the map is turned,** above the locate button. A press turns the map north up, moves nothing else and ends Heading-up.
7. **Journeys stay north up.** On trip the locate button keeps its job: frame the current step.
8. **The compass comes from the web page's orientation events,** on the website and in the Android app, without a new plugin. Only an absolute reading counts, never one relative to where the phone started. iPhone browsers ask for permission, so it is asked in the press itself.
9. **Without a compass the button works as it does today.** If no reading arrives within 1 second, the press locates again and the app does not try again until it is reopened. A refused permission gets a short notice.
10. **The sensor runs only during Heading-up** and while the app is visible. Heading-up continues on return and is not remembered for the next start.
11. **The dot shows a cone in the Device Heading while Heading-up is on.** Not at other times, because that would keep the sensor running and ask everyone on an iPhone for permission.
12. **The map turns smoothly but not at every reading:** small changes are ignored and the updates are limited. The starting values are 3 degrees and 10 a second; the phone test decides.
13. **Names, badges and markers stay upright.**
14. **The Device Heading never leaves the phone** and is not stored.
15. **`?headingUp=0` switches it off** on a device; it is on by default. No setting in the menu. It switches off only the turning with the compass: the flat map, the north button, and north up after a locate or when a Journey opens stay.

## Considered and not taken

- **Direction of travel, or a mix of both by speed:** steadier in a vehicle, but the map would jump when the source changes. To be looked at again if the phone test shows that trams and metros disturb the compass too much.
- **The heading from the location plugin:** it mixes compass and direction of travel in one field, arrives with a fix every few seconds, and is not the same on the website.
- **Turning during a trip:** the trip frames a whole step, which conflicts with a map that turns around the viewer.
- **Zooming in when it turns on:** the app keeps the zoom the viewer chose (#94).

## Consequences

- Every turn moves all visible markers, which already makes dragging late (#362). The smoothness has to be measured.
- The map library limits panning as if the map were north up, so at the edge of the region a turned map can show bare Map Ground in a corner.
- Near steel and motors the heading can be wrong, and the app cannot always tell.
