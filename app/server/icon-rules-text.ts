import {
  COVER_CANVAS,
  COVER_LIMITS,
  COVER_SYMBOL,
  ICON_BACKGROUNDS,
  ICON_LIMITS,
  ICON_PICTURES,
} from "~/config/course-icon";
import { PICTURE_LINE } from "~/config/course-icon-set";

/**
 * How Claude draws a course's icon and cover (docs/features/learner-design.md, sections 2 and 3), given by the
 * get_icon_rules tool. The limits come from the site's own checker, so the words and the checks always agree.
 */

const exampleIcon = () => {
  const box = ICON_PICTURES.find((p) => p.id === "box");
  const blue = ICON_BACKGROUNDS[0];
  return JSON.stringify({ from: blue?.from, to: blue?.to, art: box?.art });
};

export const ICON_RULES = () => `## The course's icon and cover

Every course has an icon: one precise white symbol on a single rich colour, in a rounded square, drawn at the same weight as the icons in the site's menus. Draw one for the course and send it with set_course_icon. The site checks it and says how to fix anything wrong: a problem stops it being saved, advice does not.

An icon is two background colours and a picture:

- \`from\` and \`to\`: the background's two colours, each written #rrggbb, running from the top to the bottom. Use a lighter and a darker shade of one rich colour.
- \`art\`: the picture, as SVG shapes on a canvas 512 wide and 512 tall, without the outer <svg>.

What the picture may contain, and nothing else:

- Elements: g, path, rect, circle, ellipse, polygon, polyline, line.
- Attributes: the shape's own measurements (d, points, x, y, width, height, rx, ry, cx, cy, r, x1, y1, x2, y2), and fill, fill-opacity, stroke, stroke-width, stroke-linecap, stroke-linejoin, opacity, transform.
- Colours written #rrggbb (six digits), or none.
- No text, images, links, styles, classes, ids, gradients, filters, comments or entities. At most ${ICON_LIMITS.chars.toLocaleString("en-GB")} characters.

The site draws the background, a soft light from the top left, the rounded corners with a fine edge, a faint shadow under the picture and the progress ring. Leave all of them out of the picture.

The rules:

1. One subject: a single symbol tied to the course's topic (a box for manual handling). Use ${ICON_LIMITS.shapesAdvice} shapes or fewer; more than ${ICON_LIMITS.shapesProblem} is a problem.
2. No letters, words or numbers, and nothing that looks like a photo, a screenshot, a scene or a cartoon.
3. The whole symbol sits in the middle: draw it between 106 and 406 across and down, so it fills a little under 60% of the icon, and make its longer side at least ${Math.ceil(512 * ICON_LIMITS.longSide)}. Nothing may reach outside 64 to 448. Write real coordinates rather than using transform: the site can only measure shapes that have no transform.
4. Either a solid shape, or lines ${ICON_LIMITS.strokeFrom} to ${ICON_LIMITS.strokeTo} wide with round ends and joins (stroke-linecap="round" stroke-linejoin="round"), the same width throughout. A line under ${ICON_LIMITS.strokeProblem} wide is a problem; under ${ICON_LIMITS.strokeAdvice} or over ${ICON_LIMITS.strokeHeavy} draws advice.
5. One colour: white (${ICON_LIMITS.colour}) for every fill and stroke. No second colours and no accents: any other colour draws advice, and more than ${ICON_LIMITS.coloursProblem} colours is a problem. To show a detail inside a solid shape, leave a gap or draw the symbol in lines instead.
6. White must contrast at least ${ICON_LIMITS.contrast} to 1 with both background colours, so neither may be pale.
7. The two background colours are a lighter and a darker shade of one colour (hues within ${ICON_LIMITS.familyDegrees} degrees). Neither is nearly white or nearly black (keep their lightness between 10% and 90%).
8. No gloss, glow, border or shadow: no see-through shapes (keep opacity at 0.5 or more) and nothing that covers the whole canvas.
9. Different from the site's other courses: a different symbol, and a clearly different background colour (hues more than ${ICON_LIMITS.alikeDegrees} degrees apart).

A worked example, for a course on manual handling: a white box in lines ${PICTURE_LINE} wide, on blue.

    ${exampleIcon()}

## The cover

The catalogue card and the course home share one large picture, the cover. It is optional, and most courses need none: without one, the site makes a cover from the icon (the two colours as a soft field, faint rings, and the course's symbol drawn large in fine lines). To draw one, send \`cover\` (with only \`art\`) alongside the icon.

- A canvas ${COVER_CANVAS.width} wide and ${COVER_CANVAS.height} tall, with the same allowed elements, attributes and colours as the icon. At most ${COVER_LIMITS.shapes} shapes and ${COVER_LIMITS.chars.toLocaleString("en-GB")} characters.
- It is drawn over the icon's two background colours, with a light top left corner and a darker bottom right corner, so don't draw a background.
- Abstract and calm: the course's symbol and simple geometry only (circles, rings, lines, plain shapes). No scenes, no people, no cartoons, no text.
- At most ${COVER_LIMITS.colours} colours as well as white. White and shades of the icon's own colour work best.
- Draw the symbol in lines about 16 wide, larger than on the icon, right of centre and above the middle (around ${COVER_SYMBOL.cx} across and ${COVER_SYMBOL.cy} down).
- Keep the lower left calm: the title and summary sit there on the card, and the category sits in the top left corner.
- Put nothing essential in the bottom 100: the card's strip covers it.`;
