// Everything that is true right now outside the simulation: which screen is up, what the player's hands are doing,
// the settings. The simulation itself is `game.sim` (model/state.js) and never looks at any of this.
import { createLook } from '../model/look.js';

export const game = {
  mode: 'title',            // title | briefing | flight | replay | debrief
  paused: false,
  time: 0,                  // seconds of real play, for blinking and the title camera
  map: null,                // the baked map (model/mapdata.js)
  sim: null,                // the simulation state while a mission is loaded, else null
  history: null,            // the rewind history (model/rewind.js)
  missionId: null,
  settings: null,           // model/career.js: DEFAULT_SETTINGS
  world: false,             // whether an endless world is kept, to go on with (model/front-save.js)
  war: null,                // how the war of all fronts stands, as the title shows it (model/front-war.js: keptStatus), or null before the first
  campaign: null,           // model/campaign.js: the ten nights, as they stand, or null before the first
  night: null,              // the night to come as the simulation takes it (nightOf), while the campaign is up
  booked: null,             // the campaign as the night just flown leaves it, until Continue takes it or a rewind undoes it
  career: null,             // model/career.js: newCareer()
  picture: null,            // game/quality.js: { ladder, governor, preference, build, next, heavy, died, lasting }: the picture's levels, the one in use, the scenery
  fast: 0,                  // how many times as fast time runs (4 or 8), or 0: normal
  slowedAt: -9,             // when something other than the player last ended that (game.time)
  view: 'chase',            // chase | cockpit
  look: createLook(),       // model/look.js: how far the player has turned the view to look around
  nav: null,                // { x, z, name }: where the HUD's steering arrow points (a base or a contact picked on the map), or null
  // the controls as the simulation reads them every step (model/sim.js: stepSim)
  input: {
    sx: 0,                  // stick right (+1) / left (-1): turn
    sy: 0,                  // stick forward (+1: speed up) / back (-1: slow down, then back up)
    lift: 0,                // climb (+1) / descend (-1)
    fireGun: false,         // held
    cmd: [],                // one-shot commands since the last step: 'missile' 'rockets' 'flare' 'target' 'land'
    stick: false,           // a thumb or the mouse is on the stick (the HUD draws it)
    keys: {},
  },
  replay: { t: 0, from: 0, to: 0, playing: false, pose: null },   // replay: sim time shown now, and the stretch that can be shown
};
export const flying = () => game.mode === 'flight' && !game.paused;
