/**
 * Easy-to-edit scoring rules for the Cool Parents "worth it" concerts strip.
 * Raise a weight to make that signal matter more. Add names to the lists
 * without changing the scoring code.
 */

export const WORTH_IT_STRIP_SIZE = 10;
export const WORTH_IT_MAX_PER_VENUE = 3;
export const WORTH_IT_RESERVED_BIG_SHOW_SLOTS = 3;
export const WORTH_IT_SALE_WINDOW_DAYS = 30;

export const WORTH_IT_WEIGHTS = {
  genreMatch: 50,
  smallRoom: 28,
  featuredArtist: 48,
  featuredAtSmallRoom: 36,
  arenaOrStadium: 8,
  soonerPerWeek: 6,
  closerPerTenMiles: 5,
  presaleOrOnSale: 80,
};

export const WORTH_IT_HOME_ZIP = "30115";

export const WORTH_IT_GENRE_PATTERNS: Array<{ tag: string; pattern: RegExp }> = [
  { tag: "80s rock", pattern: /\b(80s|80's|eighties)\b/i },
  { tag: "90s rock", pattern: /\b(90s|90's|nineties)\b/i },
  { tag: "Cover / tribute", pattern: /\b(tribute|cover band|covers)\b/i },
  { tag: "Country", pattern: /\b(country|honky[- ]tonk|bluegrass|americana)\b/i },
  { tag: "Rock", pattern: /\b(rock|classic rock|hard rock|indie rock)\b/i },
];

export const WORTH_IT_NOISE_PATTERNS: RegExp[] = [
  /\bdrag\b/i,
  /\btrivia\b/i,
  /\bkaraoke\b/i,
  /\bopen mic\b/i,
  /\bdj\b/i,
  /\bbrunch\b/i,
  /\bfood special/i,
  /\bspecials\b/i,
  /\bclass(?:es)?\b/i,
  /\bworkshop\b/i,
  /\btoddler\b/i,
  /\bstory\s*time\b/i,
  /\bkids music\b/i,
  /\bfor kids\b/i,
  /\byoga\b/i,
  /\bpilates\b/i,
];

export const WORTH_IT_SMALL_ROOMS = [
  "eddie's attic",
  "eddies attic",
  "city winery atlanta",
  "city winery",
  "red clay music foundry",
  "the velvet note",
  "velvet note",
  "madlife stage",
  "madlife",
  "variety playhouse",
  "the buckhead theatre",
  "buckhead theatre",
  "strand theatre",
  "vinyl at center stage",
  "vinyl",
  "smith's olde bar",
  "smiths olde bar",
  "terminal west",
  "aisle 5",
  "blind willie's",
  "blind willies",
  "reformation brewery",
  "truck & tap",
  "truck and tap",
  "from the earth brewing",
  "the stout brothers",
];

export const WORTH_IT_HEADLINE_ARTISTS = [
  "bon jovi",
  "morgan wallen",
  "zach bryan",
  "def leppard",
  "kenny chesney",
  "matchbox twenty",
  "matchbox 20",
  "kings of leon",
  "foo fighters",
];

export const WORTH_IT_FEATURED_ARTISTS = [
  ...WORTH_IT_HEADLINE_ARTISTS,
  "corey smith",
  "jason aldean",
  "luke combs",
  "chris stapleton",
  "tyler childers",
  "greta van fleet",
  "billy strings",
  "widespread panic",
  "dave matthews",
  "red hot chili peppers",
  "green day",
  "blink-182",
  "foo fighters",
];

export const WORTH_IT_ARENA_PATTERNS = [
  /\barena\b/i,
  /\bstadium\b/i,
  /\bamphitheatre\b/i,
  /\bamphitheater\b/i,
  /\bfox theatre\b/i,
  /\bgas south\b/i,
  /\bstate farm arena\b/i,
  /\bmercedes-benz\b/i,
  /\btruist park\b/i,
  /\bsanford stadium\b/i,
];

/**
 * Optional sale dates when the listing text does not include them.
 * Keys can be an event id, or "name|venue".
 */
export const WORTH_IT_SALE_DATES: Record<string, { presale?: string; onSale?: string }> = {
  "bon jovi|truist park": { onSale: "2027-01-29" },
};

export const WORTH_IT_PRESALE_PATTERNS = [
  /\bpresale\b/i,
  /\bpre-sale\b/i,
  /\bon[- ]sale\b/i,
  /\btickets on sale\b/i,
];
