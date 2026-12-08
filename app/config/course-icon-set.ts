/**
 * The built-in course icons (docs/features/learner-design.md, section 2): pictures for common workplace training
 * topics and background colours to put them on. Every picture passes every rule on every background (test AU4):
 * one symbol in the middle, white only, either a solid shape or lines 24 units wide with round ends and joins,
 * drawn at the weight of the site's own interface icons. No second colours, no accents, no transforms.
 *
 * The pictures were drawn on a 24 by 24 grid and are stored on the 512 canvas (each grid unit is 12.5, starting
 * at 106), so a symbol sits within the middle 300 units.
 *
 * New backgrounds go at the END of their list: a course's automatic colour is chosen by position (`DEFAULT_SPREAD` in
 * course-icon.ts), so the order of the existing ones must not change. Pictures are found by their id; their order is
 * the order the picker shows, starting with topics every workplace has, and the last is the fallback for a picture
 * that is not in the set, so a new picture goes just before it.
 */

export type IconPicture = { id: string; label: string; art: string };
export type IconBackground = { id: string; label: string; from: string; to: string };

/** The one colour a picture uses. */
export const PICTURE_COLOUR = "#ffffff";
/** The width of a picture's lines, inside the 22 to 26 the rules ask for. */
export const PICTURE_LINE = 24;

const FILL = `fill="${PICTURE_COLOUR}"`;
const LINE = `fill="none" stroke="${PICTURE_COLOUR}" stroke-width="${PICTURE_LINE}" stroke-linecap="round" stroke-linejoin="round"`;

/** Each background runs from its first colour at the top to its second at the bottom. */
export const ICON_BACKGROUNDS: readonly IconBackground[] = [
  { id: "blue", label: "Blue", from: "#2f86ff", to: "#0a5ad8" },
  { id: "red", label: "Red", from: "#f2544b", to: "#d0261e" },
  { id: "teal", label: "Teal", from: "#0f9aa8", to: "#0a6f7c" },
  { id: "purple", label: "Purple", from: "#8e6bff", to: "#5b36d6" },
  { id: "green", label: "Green", from: "#1fa85e", to: "#0e7a3f" },
  { id: "slate", label: "Slate", from: "#4b5263", to: "#1f232b" },
  { id: "pink", label: "Pink", from: "#ee4c97", to: "#c01e6c" },
  { id: "orange", label: "Orange", from: "#ee6a30", to: "#c9410e" },
  { id: "mustard", label: "Mustard", from: "#b98a00", to: "#8f6400" },
  { id: "olive", label: "Olive", from: "#6f9f1d", to: "#4b7810" },
  { id: "violet", label: "Violet", from: "#c04ad6", to: "#9124ad" },
];

export const ICON_PICTURES: readonly IconPicture[] = [
  {
    id: "padlock",
    label: "Padlock (data protection)",
    art:
      `<path ${LINE} d="M209.8 238.5 V208.5 A46.3 46.3 0 0 1 302.3 208.5 V238.5"/>` +
      `<rect x="178.5" y="238.5" width="155" height="120" rx="32.5" ${FILL}/>`,
  },
  {
    id: "flame",
    label: "Flame (fire safety)",
    art: `<path ${FILL} d="M259.8 139.8 C266 176 296 196 313.5 224.8 C326 244.8 332.3 264.8 332.3 284.8 A76.3 76.3 0 0 1 179.8 284.8 C179.8 259.8 191 239.8 206 223.5 C209.8 243.5 219.8 256 233.5 259.8 C228.5 218.5 238.5 174.8 259.8 139.8 Z"/>`,
  },
  {
    id: "box",
    label: "Box (manual handling)",
    art: `<path ${LINE} d="M256 146 L353.5 201 V311 L256 366 L158.5 311 V201 Z M158.5 201 L256 256 L353.5 201 M256 256 V366"/>`,
  },
  {
    id: "cross",
    label: "Cross (first aid)",
    art: `<path ${FILL} d="M233.5 158.5 H278.5 A12.5 12.5 0 0 1 291 171 V219.8 H339.8 A12.5 12.5 0 0 1 352.3 232.3 V277.3 A12.5 12.5 0 0 1 339.8 289.8 H291 V338.5 A12.5 12.5 0 0 1 278.5 351 H233.5 A12.5 12.5 0 0 1 221 338.5 V289.8 H172.3 A12.5 12.5 0 0 1 159.8 277.3 V232.3 A12.5 12.5 0 0 1 172.3 219.8 H221 V171 A12.5 12.5 0 0 1 233.5 158.5 Z"/>`,
  },
  {
    id: "bolt",
    label: "Lightning bolt (electrical safety)",
    art: `<path ${FILL} d="M273.5 139.8 L176 268.5 A8.1 8.1 0 0 0 182.3 281.6 H242.3 L230.4 367.9 C229.1 376 239.8 379.8 244.1 373.5 L340.4 244.8 A8.1 8.1 0 0 0 334.1 231.6 H272.9 L286 145.4 C287.3 137.3 277.3 133.5 273.5 139.8 Z"/>`,
  },
  {
    id: "flag",
    label: "Flag (leadership)",
    art:
      `<path ${LINE} d="M183.5 368.5 V153.5"/>` +
      `<path ${FILL} d="M183.5 159.8 H316 A6.9 6.9 0 0 1 321.6 170.4 L292.3 213.5 L321.6 256.6 A6.9 6.9 0 0 1 316 267.3 H183.5 Z"/>`,
  },
  {
    id: "heart",
    label: "Heart (mental health)",
    art: `<path ${FILL} d="M256 361 A15 15 0 0 1 246 357.3 C193.5 313.5 148.5 277.3 148.5 228.5 C148.5 194.8 174.8 168.5 207.3 168.5 C226 168.5 243.5 177.3 256 192.3 C268.5 177.3 286 168.5 304.8 168.5 C337.3 168.5 363.5 194.8 363.5 228.5 C363.5 277.3 318.5 313.5 266 357.3 A15 15 0 0 1 256 361 Z"/>`,
  },
  {
    id: "shield",
    label: "Shield with a tick (safeguarding)",
    art: `<path ${LINE} d="M256 146 L343.5 178.5 V248.5 C343.5 306 307.3 347.3 256 366 C204.8 347.3 168.5 306 168.5 248.5 V178.5 Z M216 253.5 L246 283.5 L298.5 227.3"/>`,
  },
  {
    id: "hard-hat",
    label: "Hard hat (protective equipment)",
    art: `<path ${LINE} d="M171 313.5 V273.5 A85 85 0 0 1 341 273.5 V313.5 M146 313.5 H366 M229.8 198.5 V248.5 M282.3 198.5 V248.5"/>`,
  },
  {
    id: "ladder",
    label: "Ladder (working at height)",
    art: `<path ${LINE} d="M213.5 149.8 V362.3 M298.5 149.8 V362.3 M213.5 198.5 H298.5 M213.5 256 H298.5 M213.5 313.5 H298.5"/>`,
  },
  {
    id: "speaker",
    label: "Speaker with sound waves (noise)",
    art:
      `<path ${FILL} d="M151 224.8 H196 L251 179.8 A10 10 0 0 1 267.3 187.3 V324.8 A10 10 0 0 1 251 332.3 L196 287.3 H151 A11.3 11.3 0 0 1 139.8 276 V236 A11.3 11.3 0 0 1 151 224.8 Z"/>` +
      `<path ${LINE} d="M303.5 221 A50 50 0 0 1 303.5 291 M336 188.5 A95 95 0 0 1 336 323.5"/>`,
  },
  {
    id: "warning",
    label: "Warning triangle (slips and trips)",
    art:
      `<path ${LINE} d="M256 158.5 L363.5 343.5 H148.5 Z M256 228.5 V278.5"/>` +
      `<circle cx="256" cy="311" r="14.4" ${FILL}/>`,
  },
  {
    id: "scales",
    label: "Balance scales (equality and fairness)",
    art:
      `<path ${LINE} d="M256 163.5 V351 M208.5 351 H303.5 M168.5 193.5 H343.5 M168.5 193.5 L141 268.5 M168.5 193.5 L196 268.5 M343.5 193.5 L316 268.5 M343.5 193.5 L371 268.5"/>` +
      `<path ${FILL} d="M131 268.5 H206 A37.5 37.5 0 0 1 131 268.5 Z"/>` +
      `<path ${FILL} d="M306 268.5 H381 A37.5 37.5 0 0 1 306 268.5 Z"/>`,
  },
  {
    id: "cutlery",
    label: "Spoon and fork (food hygiene)",
    art:
      `<path ${LINE} d="M183.5 153.5 V208.5 A32.5 32.5 0 0 0 248.5 208.5 V153.5 M216 153.5 V361 M313.5 243.5 V361"/>` +
      `<ellipse cx="313.5" cy="199.8" rx="33.8" ry="47.5" ${FILL}/>`,
  },
  {
    id: "wheel",
    label: "Steering wheel (driving)",
    art:
      `<circle cx="256" cy="256" r="105" ${LINE}/>` +
      `<path ${LINE} d="M153.5 256 H228.5 M283.5 256 H358.5 M256 283.5 V358.5"/>` +
      `<circle cx="256" cy="256" r="27.5" ${FILL}/>`,
  },
  {
    id: "flask",
    label: "Flask (hazardous substances)",
    art: `<path ${LINE} d="M223.5 151 H288.5 M236 151 V223.5 L172.3 334.8 A17.5 17.5 0 0 0 187.3 361 H324.8 A17.5 17.5 0 0 0 339.8 334.8 L276 223.5 V151 M202.3 293.5 H309.8"/>`,
  },
  {
    id: "screen-lock",
    label: "Screen with a padlock (cyber security)",
    art:
      `<rect x="146" y="151" width="220" height="157.5" rx="25" ${LINE}/>` +
      `<path ${LINE} d="M211 361 H301 M256 308.5 V361 M233.5 226 V212.3 A22.5 22.5 0 0 1 278.5 212.3 V226"/>` +
      `<rect x="217.3" y="226" width="77.5" height="52.5" rx="12.5" ${FILL}/>`,
  },
  {
    id: "headset",
    label: "Headset (customer service)",
    art:
      `<path ${LINE} d="M171 268.5 V243.5 A85 85 0 0 1 341 243.5 V268.5 M341 326 V338.5 A27.5 27.5 0 0 1 313.5 366 H276"/>` +
      `<rect x="148.5" y="251" width="47.5" height="80" rx="20" ${FILL}/>` +
      `<rect x="316" y="251" width="47.5" height="80" rx="20" ${FILL}/>`,
  },
  {
    id: "leaf",
    label: "Leaf (environment)",
    art: `<path ${LINE} d="M161 351 C161 236 236 161 351 161 C351 276 276 351 161 351 Z M161 351 L273.5 238.5"/>`,
  },
  {
    id: "person",
    label: "One person (lone working)",
    art:
      `<circle cx="256" cy="198.5" r="46.3" ${FILL}/>` +
      `<path ${FILL} d="M166 361 V351 A90 90 0 0 1 346 351 V361 A10 10 0 0 1 336 371 H176 A10 10 0 0 1 166 361 Z"/>`,
  },
  {
    id: "laptop",
    label: "Laptop (working with computers)",
    art:
      `<rect x="166" y="166" width="180" height="127.5" rx="20" ${LINE}/>` +
      `<path ${LINE} d="M141 341 H371"/>`,
  },
  {
    id: "hatch",
    label: "Arrow into an opening (confined spaces)",
    art:
      `<circle cx="256" cy="256" r="107.5" ${LINE}/>` +
      `<path ${LINE} d="M256 196 V311 M211 267.3 L256 312.3 L301 267.3"/>`,
  },
  {
    id: "mask",
    label: "Dust mask (asbestos)",
    art: `<path ${LINE} d="M173.5 223.5 C213.5 188.5 298.5 188.5 338.5 223.5 V276 C338.5 318.5 303.5 343.5 256 343.5 C208.5 343.5 173.5 318.5 173.5 276 Z M173.5 238.5 H141 M338.5 238.5 H371 M226 253.5 H286 M226 293.5 H286"/>`,
  },
  {
    id: "signpost",
    label: "Signpost (induction)",
    art:
      `<path ${LINE} d="M256 148.5 V363.5"/>` +
      `<path ${FILL} d="M196 171 H313.5 L353.5 203.5 L313.5 236 H196 A10 10 0 0 1 186 226 V181 A10 10 0 0 1 196 171 Z"/>` +
      `<path ${FILL} d="M316 258.5 H198.5 L158.5 291 L198.5 323.5 H316 A10 10 0 0 0 326 313.5 V268.5 A10 10 0 0 0 316 258.5 Z"/>`,
  },
  {
    id: "clipboard",
    label: "Clipboard (policies and compliance)",
    art:
      `<rect x="173.5" y="168.5" width="165" height="195" rx="25" ${LINE}/>` +
      `<rect x="216" y="143.5" width="80" height="50" rx="15" ${FILL}/>` +
      `<path ${LINE} d="M216 251 H296 M216 298.5 H271"/>`,
  },
  {
    id: "magnifier",
    label: "Magnifying glass (risk assessment)",
    art: `<circle cx="238.5" cy="238.5" r="77.5" ${LINE}/>` + `<path ${LINE} d="M296 296 L358.5 358.5"/>`,
  },
  {
    id: "clock",
    label: "Clock (time and attendance)",
    art: `<circle cx="256" cy="256" r="107.5" ${LINE}/>` + `<path ${LINE} d="M256 196 V256 L296 281"/>`,
  },
  {
    id: "speech",
    label: "Speech bubble (communication)",
    art:
      `<path ${LINE} d="M176 163.5 H336 A27.5 27.5 0 0 1 363.5 191 V278.5 A27.5 27.5 0 0 1 336 306 H251 L201 351 V306 H176 A27.5 27.5 0 0 1 148.5 278.5 V191 A27.5 27.5 0 0 1 176 163.5 Z"/>` +
      `<circle cx="211" cy="234.8" r="13.8" ${FILL}/>` +
      `<circle cx="256" cy="234.8" r="13.8" ${FILL}/>` +
      `<circle cx="301" cy="234.8" r="13.8" ${FILL}/>`,
  },
  {
    id: "book",
    label: "Open book (general learning)",
    art: `<path ${LINE} d="M256 191 C231 171 193.5 166 151 173.5 V333.5 C193.5 326 231 331 256 351 C281 331 318.5 326 361 333.5 V173.5 C318.5 166 281 171 256 191 Z M256 191 V351"/>`,
  },
];
