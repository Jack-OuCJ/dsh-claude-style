import knitGirlFrames from './knit-girl-frames.json'

/**
 * The mascot sheet tables: which frames each animation holds, the box each
 * frame is cropped to, the frame shown under reduced motion, and — for a set
 * that paces itself — each frame's duration and the frames per sheet row.
 * `scripts/build/build.mjs` reads them to cut and serve each character's sheets (the
 * crab's inlined, Deepy's rebuilt as vectors, Whalegirl's routed as PNG), so a
 * face and its animation cannot drift apart.
 */

/**
 * Deepy's animations (features/mascot/whale.ts), one sheet each under
 * packages/assets/src/mascot/deepy/. The browser loads a sheet the first time
 * its animation plays and never while another brand is on.
 *
 * The whale is drawn on a 52×52 grid of logical pixels, five device pixels
 * to one in the sheets. A sheet holds its animation's frames eight to a
 * row, each cropped to `box` — `[x, y, width, height]` in logical pixels,
 * the smallest box that holds every frame — and every frame lasts
 * DEEPY_FRAME_MS. `still` is the frame shown for the animation when the
 * reader asks for reduced motion.
 */
export const DEEPY_FRAME_MS = 50
/** Deepy's sheets' resolution: device pixels to a logical pixel (packages/assets/assets.mjs rebuilds them). */
export const DEEPY_SCALE = 5
/**
 * The transparent margin, in logical pixels, that every frame keeps on all
 * four sides in the vector the build produces (packages/assets/assets.mjs).
 *
 * The sheets stack their frames edge to edge, and the browser draws the
 * rebuilt vector scaled down — from five pixels a logical pixel in the
 * sheet to two on the sprite. That downscale samples a little way past a
 * frame's edge, and the pixel it finds there is the bottom row of the
 * frame above: the soft tail of the whale's shadow. On the page it reads
 * as a one-device-pixel grey line across the top of the frame. A margin
 * wide enough for that reach leaves the sampling nothing but transparency,
 * and a whole logical pixel keeps every strip offset a whole CSS pixel.
 */
export const DEEPY_GUTTER = 1
export const DEEPY_SHEETS: Record<string, { frames: number, box: number[], still: number }> = {
  'idle': { frames: 48, box: [12, 26, 36, 24], still: 0 },
  'idle-look': { frames: 68, box: [11, 11, 37, 39], still: 0 },
  'idle-spout': { frames: 64, box: [8, 17, 39, 33], still: 0 },
  'thinking': { frames: 48, box: [0, 6, 47, 44], still: 20 },
  'typing': { frames: 48, box: [0, 17, 52, 33], still: 16 },
  'music': { frames: 32, box: [2, 10, 48, 40], still: 0 },
  'conducting': { frames: 48, box: [1, 0, 51, 50], still: 6 },
  'building': { frames: 48, box: [2, 0, 50, 50], still: 0 },
  'error': { frames: 48, box: [4, 17, 45, 33], still: 24 },
  'happy': { frames: 52, box: [0, 5, 52, 45], still: 44 },
  'notification': { frames: 32, box: [3, 7, 47, 43], still: 12 },
  'compacting': { frames: 56, box: [2, 14, 46, 36], still: 20 },
  'sleeping': { frames: 64, box: [2, 2, 44, 48], still: 10 },
  'waking': { frames: 30, box: [8, 4, 44, 46], still: 29 },
  'poke-left': { frames: 40, box: [1, 16, 50, 34], still: 0 },
  'poke-right': { frames: 40, box: [8, 16, 44, 34], still: 0 },
  'tickle': { frames: 48, box: [9, 17, 43, 33], still: 0 },
  'drag': { frames: 24, box: [10, 4, 41, 46], still: 0 },
}

/**
 * The composer crab's animations (features/mascot/crab.ts), drawn by
 * scripts/art/draw-crab.py into packages/assets/src/mascot/crab/: one sheet in the
 * crab's colours and one ink mask per animation, inlined by the build as
 * CRAB_SHEET_URLS.
 *
 * The crab is drawn on a 52×36 grid of cells at 2px a cell, feet on the
 * bottom row, the right claw four cells in from the right edge. A sheet
 * holds its animation's frames eight to a row, each cropped to `box` —
 * `[x, y, width, height]` in cells — and every frame lasts CRAB_FRAME_MS,
 * the pace of Claude Code's own crab. `still` is the frame shown for the
 * animation when the reader asks for reduced motion. The keys are Deepy's,
 * so the two share one state machine; `idle-wave` and `idle-laptop` (Claude
 * Code's laptop routine, whole) are the crab's own idle extras.
 */
export const CRAB_FRAME_MS = 80
/**
 * The transparent margin, in cells, the build lays around every frame of the
 * crab's sheets (gutterCrabSheets in scripts/build/build.mjs). The art is drawn
 * edge to edge, and at a fractional device scale the window around a frame
 * takes in a sliver of the cell beside it: the neighbouring frame's claw, read
 * on the page as a one-device-pixel line down the crab's left side.
 */
export const CRAB_GUTTER = 1
export const CRAB_SHEETS: Record<string, { frames: number, box: number[], still: number }> = {
  'idle': { frames: 24, box: [24, 20, 24, 16], still: 0 },
  'idle-look': { frames: 31, box: [24, 20, 24, 16], still: 0 },
  'idle-wave': { frames: 12, box: [24, 15, 24, 21], still: 0 },
  'idle-laptop': { frames: 43, box: [14, 13, 34, 23], still: 0 },
  'thinking': { frames: 48, box: [20, 0, 30, 36], still: 24 },
  'typing': { frames: 6, box: [15, 22, 28, 14], still: 0 },
  'music': { frames: 16, box: [19, 9, 31, 27], still: 0 },
  'conducting': { frames: 24, box: [20, 12, 29, 24], still: 0 },
  'building': { frames: 6, box: [15, 19, 28, 17], still: 0 },
  'error': { frames: 24, box: [23, 11, 26, 25], still: 4 },
  'happy': { frames: 32, box: [18, 6, 34, 30], still: 3 },
  'notification': { frames: 16, box: [24, 8, 24, 28], still: 0 },
  'compacting': { frames: 20, box: [21, 20, 30, 16], still: 3 },
  'sleeping': { frames: 32, box: [18, 1, 31, 35], still: 0 },
  'waking': { frames: 12, box: [24, 4, 24, 32], still: 11 },
  'poke-left': { frames: 10, box: [24, 20, 27, 16], still: 0 },
  'poke-right': { frames: 10, box: [21, 20, 27, 16], still: 0 },
  'tickle': { frames: 16, box: [23, 18, 26, 18], still: 0 },
  'drag': { frames: 8, box: [23, 12, 26, 22], still: 0 },
}

/**
 * Whalegirl's animations (features/mascot/whale-girl.ts): 22 pixel-art strips,
 * one per animation, each a single row of 69×66 frames under
 * packages/assets/src/mascot/whalegirl/. Every frame carries its own duration
 * (the set's own pacing: a held breath lasts longer than a blink), played frame
 * by frame instead of the uniform `frameMs` the other two characters use;
 * `columns` is the sheet's frames per row, which is one here because the strips
 * are already a single row. The keys are Deepy's and the crab's, so the same
 * state machine drives all three; the four only this set draws (carrying, swim,
 * smile-hearts, thumbs-up) ride along for the art's sake.
 */
export const WHALE_GIRL_FRAME_MS = 100
export const WHALE_GIRL_SHEETS: Record<string, { frames: number, box: number[], still: number, columns: number, durs: number[] }> = {
  'idle': { frames: 21, box: [0, 0, 69, 66], still: 0, columns: 21, durs: [700, 280, 280, 240, 360, 60, 90, 60, 650, 280, 280, 240, 420, 60, 80, 60, 140, 60, 80, 60, 800] },
  'idle-look': { frames: 13, box: [0, 0, 69, 66], still: 0, columns: 13, durs: [500, 420, 70, 80, 70, 380, 420, 110, 420, 140, 140, 140, 400] },
  'idle-spout': { frames: 11, box: [0, 0, 69, 66], still: 0, columns: 11, durs: [450, 260, 110, 110, 130, 150, 170, 170, 170, 350, 400] },
  'thinking': { frames: 17, box: [0, 0, 69, 66], still: 0, columns: 17, durs: [220, 220, 260, 260, 260, 300, 170, 170, 170, 170, 170, 170, 90, 110, 200, 200, 260] },
  'typing': { frames: 14, box: [0, 0, 69, 66], still: 0, columns: 14, durs: [150, 170, 150, 170, 150, 170, 210, 150, 170, 150, 170, 150, 170, 210] },
  'music': { frames: 8, box: [0, 0, 69, 66], still: 0, columns: 8, durs: [150, 150, 150, 150, 150, 150, 150, 150] },
  'conducting': { frames: 12, box: [0, 0, 69, 66], still: 0, columns: 12, durs: [150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150] },
  'building': { frames: 24, box: [0, 0, 69, 66], still: 0, columns: 24, durs: [130, 100, 80, 90, 100, 120, 90, 130, 130, 100, 80, 90, 100, 120, 90, 130, 130, 100, 80, 90, 100, 120, 90, 130] },
  'error': { frames: 10, box: [0, 0, 69, 66], still: 0, columns: 10, durs: [90, 80, 80, 80, 90, 200, 200, 160, 200, 300] },
  'happy': { frames: 11, box: [0, 0, 69, 66], still: 0, columns: 11, durs: [200, 90, 90, 100, 100, 100, 100, 110, 110, 120, 400] },
  'notification': { frames: 8, box: [0, 0, 69, 66], still: 0, columns: 8, durs: [110, 110, 110, 110, 110, 110, 110, 110] },
  'compacting': { frames: 10, box: [0, 0, 69, 66], still: 0, columns: 10, durs: [300, 130, 130, 130, 130, 200, 100, 160, 220, 240] },
  'carrying': { frames: 8, box: [0, 0, 69, 66], still: 0, columns: 8, durs: [140, 140, 140, 140, 140, 140, 140, 140] },
  'sleeping': { frames: 6, box: [0, 0, 69, 66], still: 0, columns: 6, durs: [330, 330, 330, 330, 330, 330] },
  'waking': { frames: 11, box: [0, 0, 69, 66], still: 0, columns: 11, durs: [420, 110, 120, 100, 100, 110, 200, 70, 80, 70, 500] },
  'poke-left': { frames: 11, box: [0, 0, 69, 66], still: 0, columns: 11, durs: [300, 110, 90, 90, 200, 140, 140, 240, 200, 200, 400] },
  'poke-right': { frames: 11, box: [0, 0, 69, 66], still: 0, columns: 11, durs: [300, 110, 90, 90, 200, 140, 140, 240, 200, 200, 400] },
  'tickle': { frames: 14, box: [0, 0, 69, 66], still: 0, columns: 14, durs: [90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 200, 400] },
  'drag': { frames: 10, box: [0, 0, 69, 66], still: 0, columns: 10, durs: [90, 90, 90, 90, 90, 90, 90, 90, 90, 90] },
  'swim': { frames: 8, box: [0, 0, 69, 66], still: 0, columns: 8, durs: [150, 150, 150, 150, 150, 150, 150, 150] },
  'smile-hearts': { frames: 16, box: [0, 0, 69, 66], still: 0, columns: 16, durs: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100] },
  'thumbs-up': { frames: 14, box: [0, 0, 69, 66], still: 0, columns: 14, durs: [160, 120, 90, 80, 80, 100, 110, 110, 90, 110, 320, 100, 100, 400] },
}

/**
 * The Claude girl's animations (features/mascot/claude-girl.ts): pixel-art
 * strips drawn on Whalegirl's 69×66 grid, one row of frames each, under
 * packages/assets/src/mascot/claudegirl/. She paces each frame like Whalegirl
 * does (`durs`). Every key the state machine asks for has its own strip, so
 * CLAUDE_GIRL_SOURCES maps each key to itself; the build still routes through
 * it, so a key can borrow another's strip again without touching the build.
 * Idle extras play now and then while she waits: a sip of tea, an "ohoho"
 * behind her folding fan, a lock of hair tucked back with a wink, a butterfly
 * on her hair flower, a macaron snuck and hidden, a curtsy, and a monocle
 * that slips while she reads. `idle-yawn` is her doze, a yawn behind the fan
 * on the way to sleep.
 *
 * Sustained actions and gestures share idle's opening and closing pose.
 * Their release paths live in action-cycle.ts. `still` selects
 * the expressive pose for reduced motion independently of the exit.
 */
export const CLAUDE_GIRL_FRAME_MS = 100
const CLAUDE_GIRL_DRAWN = {
  'idle': { frames: 13, box: [0, 0, 69, 66], still: 0, columns: 13, durs: [400, 80, 320, 80, 380, 80, 160, 60, 70, 60, 160, 80, 400] },
  'thinking': { frames: 16, box: [0, 0, 69, 66], still: 6, columns: 16, durs: [78, 76, 72, 70, 78, 280, 360, 540, 76, 80, 74, 380, 72, 72, 78, 80] },
  'happy': { frames: 16, box: [0, 0, 69, 66], still: 7, columns: 16, durs: [80, 78, 72, 70, 68, 70, 74, 220, 78, 72, 70, 68, 70, 74, 78, 80] },
  'sleeping': { frames: 12, box: [0, 0, 69, 66], still: 0, columns: 12, durs: [150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150] },
  'error': { frames: 17, box: [0, 0, 69, 66], still: 6, columns: 17, durs: [80, 74, 70, 68, 68, 72, 220, 70, 70, 70, 80, 76, 72, 72, 76, 80, 82] },
  'typing': { frames: 24, box: [0, 0, 69, 66], still: 7, columns: 24, durs: [80, 78, 74, 72, 82, 76, 74, 80, 76, 74, 80, 200, 72, 74, 78, 360, 78, 74, 72, 80, 72, 74, 78, 80] },
  'music': { frames: 15, box: [0, 0, 69, 66], still: 5, columns: 15, durs: [82, 78, 74, 70, 68, 80, 76, 70, 68, 80, 76, 70, 72, 78, 82] },
  'conducting': { frames: 18, box: [0, 0, 69, 66], still: 7, columns: 18, durs: [82, 80, 76, 72, 70, 68, 74, 82, 74, 68, 68, 72, 80, 74, 70, 74, 78, 82] },
  'building': { frames: 22, box: [0, 0, 69, 66], still: 4, columns: 22, durs: [80, 78, 74, 72, 280, 80, 220, 76, 74, 78, 80, 76, 74, 80, 260, 74, 76, 80, 72, 74, 78, 80] },
  'compacting': { frames: 26, box: [0, 0, 69, 66], still: 14, columns: 26, durs: [80, 78, 74, 72, 220, 74, 76, 80, 220, 70, 72, 76, 80, 74, 72, 76, 80, 300, 76, 72, 70, 78, 72, 74, 78, 80] },
  'notification': { frames: 22, box: [0, 0, 69, 66], still: 6, columns: 22, durs: [80, 78, 74, 72, 82, 70, 78, 70, 82, 70, 78, 70, 82, 70, 78, 220, 76, 210, 72, 74, 78, 80] },
  'waking': { frames: 11, box: [0, 0, 69, 66], still: 10, columns: 11, durs: [420, 110, 120, 520, 160, 420, 300, 90, 240, 80, 500] },
  'poke-left': { frames: 18, box: [0, 0, 69, 66], still: 9, columns: 18, durs: [80, 66, 66, 68, 72, 76, 70, 68, 70, 220, 76, 200, 76, 80, 420, 78, 80, 82] },
  'poke-right': { frames: 18, box: [0, 0, 69, 66], still: 9, columns: 18, durs: [80, 66, 66, 68, 72, 76, 70, 68, 70, 220, 76, 200, 76, 80, 420, 78, 80, 82] },
  'tickle': { frames: 25, box: [0, 0, 69, 66], still: 20, columns: 25, durs: [80, 68, 66, 66, 68, 70, 68, 68, 70, 68, 70, 68, 66, 68, 68, 70, 68, 70, 68, 72, 200, 72, 76, 80, 82] },
  'drag-lift': { frames: 9, box: [0, 0, 69, 66], still: 4, columns: 9, durs: [72, 70, 68, 68, 76, 68, 68, 70, 72] },
  'drag': { frames: 16, box: [0, 0, 69, 66], still: 7, columns: 16, durs: [80, 76, 72, 70, 68, 74, 80, 72, 70, 78, 72, 68, 70, 74, 78, 80] },
  'drag-land': { frames: 9, box: [0, 0, 69, 66], still: 4, columns: 9, durs: [68, 68, 68, 72, 80, 72, 70, 74, 80] },
  'idle-tea': { frames: 29, box: [0, 0, 69, 66], still: 0, columns: 29, durs: [240, 80, 200, 80, 80, 80, 120, 110, 110, 110, 110, 110, 110, 80, 80, 140, 100, 110, 110, 110, 200, 80, 160, 80, 160, 60, 70, 60, 300] },
  'idle-fan': { frames: 32, box: [0, 0, 69, 66], still: 0, columns: 32, durs: [240, 80, 200, 70, 70, 120, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 160, 200, 70, 260, 70, 70, 90, 220, 80, 200, 60, 70, 60, 300] },
  'idle-hair': { frames: 22, box: [0, 0, 69, 66], still: 0, columns: 22, durs: [240, 80, 80, 80, 80, 160, 90, 100, 100, 100, 200, 80, 80, 80, 200, 60, 120, 120, 120, 200, 60, 300] },
  'idle-yawn': { frames: 17, box: [0, 0, 69, 66], still: 0, columns: 17, durs: [240, 90, 80, 120, 140, 360, 200, 80, 160, 300, 200, 200, 160, 160, 300, 160, 300] },
  'idle-monocle': { frames: 24, box: [0, 0, 69, 66], still: 0, columns: 24, durs: [240, 80, 300, 200, 200, 200, 300, 90, 90, 200, 200, 120, 90, 110, 110, 260, 300, 80, 80, 200, 60, 70, 60, 300] },
  'idle-curtsy': { frames: 20, box: [0, 0, 69, 66], still: 0, columns: 20, durs: [240, 80, 120, 80, 80, 360, 80, 80, 120, 100, 110, 110, 110, 200, 80, 200, 60, 70, 60, 300] },
  'idle-macaron': { frames: 28, box: [0, 0, 69, 66], still: 0, columns: 28, durs: [240, 80, 160, 100, 100, 100, 100, 100, 100, 90, 120, 120, 200, 200, 160, 80, 160, 100, 110, 110, 110, 300, 80, 200, 60, 70, 60, 300] },
  'idle-butterfly': { frames: 23, box: [0, 0, 69, 66], still: 0, columns: 23, durs: [80, 80, 80, 80, 80, 80, 160, 60, 260, 160, 260, 120, 90, 90, 90, 110, 110, 110, 300, 80, 70, 60, 300] },
}
export type ClaudeGirlAction = keyof typeof CLAUDE_GIRL_DRAWN
export const CLAUDE_GIRL_ACTIONS = Object.keys(CLAUDE_GIRL_DRAWN) as ClaudeGirlAction[]
/** Animation key → the drawn strip it plays from. */
export const CLAUDE_GIRL_SOURCES: Record<string, ClaudeGirlAction> = Object.fromEntries(
  CLAUDE_GIRL_ACTIONS.map((key) => [key, key]),
)
export const actionCycles: Partial<Record<ClaudeGirlAction, [number, number]>> = {
  thinking: [5, 11],
  happy: [4, 12],
  error: [4, 11],
  music: [4, 11],
  conducting: [4, 13],
  drag: [4, 10],
  typing: [4, 19],
  building: [4, 17],
  compacting: [4, 21],
  notification: [4, 17],
}

interface GirlFrames {
  frames: number
  still: number
  /** Inclusive endpoints. Only this part repeats between entry and release. */
  loop?: number[]
}
type GirlSheet = GirlFrames & { box: number[], columns: number }
export const CLAUDE_GIRL_SHEETS: Record<string, GirlSheet & { durs: number[] }> = Object.fromEntries(
  Object.entries(CLAUDE_GIRL_SOURCES).map(([key, source]) => [key, { ...CLAUDE_GIRL_DRAWN[source], loop: actionCycles[source] }]),
)

// The exported atlas has one 276×264 drawing per 69×66 logical cell. The
// last row can contain padding, which must never become a playable frame.
export const KNIT_GIRL_FRAME_MS = 1000 / 24
const knitDrawings: Record<ClaudeGirlAction, GirlFrames> = knitGirlFrames
export const KNIT_GIRL_SHEETS: Record<string, GirlSheet> = Object.fromEntries(
  CLAUDE_GIRL_ACTIONS.map(key => {
    const drawing = knitDrawings[key]
    return [key, { ...drawing, columns: Math.min(8, drawing.frames), box: [0, 0, 69, 66] }]
  }),
)
