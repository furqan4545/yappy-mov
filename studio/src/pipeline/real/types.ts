// Real things for every style: the pages, logos, people, photos and clips a video talks about.
// The planner asks for them (Want), the finder brings them (Real), the scenes show them (window.REAL in lib/real-assets.js).

export type WantKind = 'page' | 'google' | 'logo' | 'person' | 'photo' | 'clip'

/** One thing that is done on a page. After each one a new picture is taken. */
export interface PageStep {
  /** Typed into the main field, or into the field that `into` describes by its label or placeholder. */
  type?: string
  into?: string
  /** The text of a button or link that is pressed. */
  press?: string
  /** Scrolls until this text is in view. */
  scrollTo?: string
}

export interface Want {
  /** Short, a-z, 0-9 and "-": also the name of its files. */
  id: string
  kind: WantKind
  /** page: the site or page by name. google: what is searched. logo: the brand. person: name and why they are known. photo, clip: what is seen in it. */
  what: string
  /** page: its address, when the planner is sure of it. */
  url: string | null
  steps: PageStep[]
  /** page: words the camera wants to go to. Their places must be in `spots`. */
  show: string[]
}

export interface Spot {
  text: string
  /** In CSS pixels of the page, from the top left of the picture. */
  x: number
  y: number
  w: number
  h: number
  tag: string
}

export interface RealState {
  /** From the project's root: assets/real/<id>-<n>.png, .jpg, .svg or .mp4 */
  file: string
  /** CSS pixels. The picture itself is `scale` times as sharp. */
  w: number
  h: number
  spots: Spot[]
  /** The same picture in the look of a drawn style, made once before the scenes are drawn: see dress.ts. */
  look?: string
}

export interface Real {
  id: string
  kind: WantKind
  what: string
  /** Page title, the person's name, the brand. */
  title: string
  /** The address it was taken from. Kept for every picture. */
  source: string
  /** What must be named under the video, or null. */
  credit: string | null
  scale: number
  /** Pages: as it opened, then one after every step. Everything else has one. */
  states: RealState[]
  /** Clips only. */
  seconds?: number
  /** Logos: the main colour of the brand. */
  colour?: string
}

export interface Gathered {
  reals: Real[]
  missing: { id: string; why: string }[]
}
