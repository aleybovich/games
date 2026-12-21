// Moving the progress to another device with an animated QR code: every number and word of the feature
// (docs/ARCHITECTURE.md 4.27, PLAN row 61).

/**
 * The save level of this game, sent with every export as `app`. A device refuses an export of a higher level ("Update
 * the game on this device first"). Raise it when the game starts to save something that an older game would lose
 * without its own checks seeing it (the versions `v` of the saved records are checked anyway, and what a restore
 * would drop is named in the question: the services' saveSummary(raw).newer and .lost).
 */
export const APP_LEVEL = 1;
/** The format of the payload object { f, app, at, keys }. */
export const PAYLOAD_FORMAT = 1;
/** The first byte of the payload bytes: how the JSON after it is packed. */
export const PACKING = Object.freeze({ PLAIN: 0, DEFLATE_RAW: 1 });

/**
 * The frames. A frame is a 15-byte header and one block of the payload; its QR text is 'FF1:' and the frame in base45,
 * in the QR code's alphanumeric mode, at error level M (15 % of the code can be damaged; L, 7 %, is too little for a
 * screen filmed by a webcam with glare, moire and blur).
 * SIZES: the choices of "Code size" on the export. blockBytes is the largest block whose frame still fits that QR
 * version at level M (measured with the library: tests/e2e/device-move.test.js): a bigger code carries more a frame
 * but wants a sharper camera. SPEEDS: the choices of "Speed", in frames a second: a laptop webcam needs a frame to
 * stand still for some of its own frames (the owner: 6 a second was too fast, 2 it is).
 * The receiver needs no setting: the header of every frame says how the payload is cut.
 * The two choices are kept on the device under SIZE_KEY and SPEED_KEY (device settings: never exported, put back by
 * Reset settings).
 */
export const FRAME = Object.freeze({
  FORMAT: 1,
  QR_LEVEL: 'M',
  QUIET_MODULES: 4,
  SIZES: Object.freeze([
    Object.freeze({ id: 'small', label: 'Small', blockBytes: 189, qrVersion: 10 }),
    Object.freeze({ id: 'medium', label: 'Medium', blockBytes: 382, qrVersion: 15 }),
    Object.freeze({ id: 'large', label: 'Large', blockBytes: 629, qrVersion: 20 }),
  ]),
  SIZE_DEFAULT: 'medium',
  SIZE_KEY: 'set.moveCode',
  SPEEDS: Object.freeze([1, 2, 4]),
  SPEED_DEFAULT: 2,
  SPEED_KEY: 'set.moveSpeed',
});

/** What a receiver accepts: payload bytes, blocks, decompressed bytes; frames of another export in a row before it follows that one. */
export const LIMITS = Object.freeze({ MAX_PACKED_BYTES: 65536, MAX_BLOCKS: 400, MAX_UNPACKED_BYTES: 1 << 20, SWITCH_AFTER: 3 });

/** The logbook: all entries while the packed payload stays within BUDGET_BYTES, else the newest KEEP_ENTRIES (totals stay exact). */
export const LOGBOOK = Object.freeze({ BUDGET_BYTES: 6144, KEEP_ENTRIES: 50 });

/** The store keys of the progress that moves (the owners: 4.18, 4.14, 4.24, 4.19, the ridge run). */
export const PROGRESS_KEYS = Object.freeze(['career', 'flightlog', 'landmarks', 'atmosphere', 'best.rings']);
/**
 * The settings that move: the rules of play (Work level, events, fuel, wind, sea, time of day, weather, traffic,
 * wildlife, trim, Turbo, drop replay, school tips, landmarks). The settings of the device never move: controls,
 * graphics, sound, resolution, text size and colour (ctl, q, snd, res, set.textSize, set.tone), nor the view (session,
 * map) or caches (traffic).
 */
export const RULE_SETTING_KEYS = Object.freeze([
  'set.workLevel', 'set.events', 'set.fuel', 'set.engineStart', 'set.wind', 'set.waves', 'set.time', 'set.daylength',
  'set.weather', 'set.traffic', 'set.wildlife', 'set.trim', 'set.turbo', 'set.dropReplay', 'set.school-coaching',
  'set.landmarkRange', 'set.landmarkMap',
]);
/**
 * The settings of the device, which an export never carries (listed so that a test can tell when a new setting has
 * not been put on either list): controls, graphics, sound, resolution, text size, colour, and this feature's own two.
 */
export const DEVICE_SETTING_KEYS = Object.freeze(['ctl', 'q', 'snd', 'res', 'set.textSize', 'set.tone', FRAME.SIZE_KEY, FRAME.SPEED_KEY]);
/** Where the progress of before the last import is kept, for Undo. */
export const BACKUP_KEY = 'backup';
export const BACKUP_VERSION = 1;

/** The services that own a part of the progress, and the store key each one's saveSummary(raw) reads. */
export const SUMMARY_SERVICES = Object.freeze({ career: 'career', flightlog: 'flightlog', landmarks: 'landmarks' });

/** The QR libraries (cdnjs, exact versions; also in LIBS of sw.js and ../sw.js for offline play). */
export const LIBS = Object.freeze({
  QR_MAKER: 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/2.0.4/qrcode.min.js',
  QR_READER: 'https://cdnjs.cloudflare.com/ajax/libs/jsqr/1.4.0/jsQR.min.js',
});

/**
 * Reading the camera. The middle square of the video (where the code is held) is read, scaled down to at most
 * MAX_SIDE_PX, as often as the device keeps up with: the next read waits at least MIN_GAP_MS and at least as long as
 * the last read took (a slow device reads less often instead of stalling).
 */
export const SCAN = Object.freeze({ MAX_SIDE_PX: 720, MIN_GAP_MS: 50, IDEAL_WIDTH: 1280, IDEAL_HEIGHT: 720 });

/** A note of a moment ('Not a Fjord Floatplane code') stays this long. */
export const NOTE_MS = 1600;

/**
 * The code on the export, a square of CSS pixels as large as the window lets it be, between MIN_SIDE_PX and
 * MAX_SIDE_PX. In a wide window it stands beside the words (which want TEXT_WIDTH_PX) and has the window's height
 * less ROW_CHROME_PX (the dialog's edge, title and button); in a tall window it stands above them and has the
 * window's width less COLUMN_CHROME_PX, and the height less COLUMN_TEXT_PX for the words under it.
 */
export const CODE = Object.freeze({
  MAX_SIDE_PX: 560, MIN_SIDE_PX: 160, TEXT_WIDTH_PX: 300, ROW_CHROME_PX: 112, ROW_SIDE_CHROME_PX: 70, COLUMN_CHROME_PX: 38, COLUMN_TEXT_PX: 400,
});

/** The camera picture on the import: a square as wide as the dialog, never taller than the window less CHROME_PX. */
export const VIEWFINDER = Object.freeze({ MAX_SIDE_PX: 420, MIN_SIDE_PX: 140, CHROME_PX: 250 });

export const WORDS = Object.freeze({
  exportButton: 'Export to another device…',
  importButton: 'Import from another device…',
  exportTitle: 'Export to another device',
  exportSteps: [
    'On the other device: open Fjord Floatplane → Menu → Settings → Import from another device.',
    'Hold this screen in front of its camera.',
  ],
  exportKeepOpen: 'Keep this open until the other device says it has everything. Nothing changes on this device.',
  exportSends: 'This sends:',
  exportLogbookCut: count => 'The logbook goes with its newest ' + count + ' entries; its totals stay exact.',
  exportPreparing: 'Making the code…',
  exportTooBig: 'This save is too large to send as a code.',
  exportNothing: 'There is no progress on this device to send yet.',
  speedLabel: 'Speed',
  speedOption: fps => fps + ' / s',
  sizeLabel: 'Code size',
  tuneHint: 'Speed is in codes a second. If the other device does not read them: try slower, or a smaller code.',
  importTitle: 'Import from another device',
  importSteps: [
    'On the other device: open Fjord Floatplane → Menu → Settings → Export to another device.',
    'A moving code shows there. Press Start camera here, then hold that code in front of this device\'s camera.',
  ],
  importWarn: 'The progress on this device is replaced only after you say so: you are asked first.',
  startCamera: 'Start camera',
  switchCamera: 'Switch camera',
  close: 'Close',
  cancel: 'Cancel',
  replace: 'Replace',
  reload: 'Reload',
  tryAgain: 'Try again',
  scanHint: 'Hold the code steady, in the middle, filling about half of the view.',
  cameraStarting: 'Starting the camera…',
  noCode: 'Looking for the code…',
  reading: (have, need) => 'Reading: ' + have + ' of ' + need,
  foreign: 'This is not a Fjord Floatplane code.',
  newer: 'This code is from a newer version of the game. Update the game on this device first.',
  corrupt: 'The code was not read correctly. Keep holding it: the reading starts again.',
  cameraDenied: 'The camera is blocked. Allow the camera for this site in the browser, then try again.',
  cameraMissing: 'No camera was found on this device.',
  cameraBusy: 'The camera is in use by another app. Close that app, then try again.',
  cameraUnsupported: 'This browser cannot use the camera here.',
  libraryFailed: 'The QR code part of the game did not load. Go online once, then try again.',
  unpackFailed: 'The code was read, but it cannot be opened on this device. Update the browser, then try again.',
  badSave: 'The code was read, but it holds no Fjord Floatplane progress.',
  updateFirst: 'Update the game on this device first.',
  confirmTitle: 'Replace the progress on this device?',
  confirmHere: 'This device',
  confirmThere: 'Other device',
  confirmWarn: 'The progress on this device is overwritten by the other device\'s, with its rules of play (Work level, wind, weather and the like). Controls, graphics and sound on this device do not change.',
  confirmBackup: 'A backup of this device is kept: Settings → Undo the last import.',
  aheadLoss: 'If you replace it, that is lost.',
  never: 'never',
  rowMoney: 'Money',
  rowAircraft: 'Aircraft',
  rowUpgrades: 'Upgrades',
  rowCaptains: 'Captains',
  rowDocks: 'Docks found',
  rowJobs: 'Jobs done',
  rowHours: 'Hours flown',
  rowLast: 'Last played',
  backupFailed: 'This browser did not let the game save a backup. Nothing was changed.',
  writeFailed: 'This browser did not let the game save. Nothing was changed.',
  undoButton: when => 'Undo the last import (backup of ' + when + ')',
  undoTitle: 'Undo the last import?',
  undoText: when => 'The progress this device had before the import (the backup of ' + when + ') comes back. The imported progress is removed from this device.',
  undoYes: 'Undo the import',
});
