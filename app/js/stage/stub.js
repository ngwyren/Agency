/* A stage without the 3D office: the same calls as stage/api.js, doing nothing, plus the reason the office is missing. */
import { MECH0 } from '../team/mechanics.js';

function makeStub(reason = '') {
  return {
    ok: false,
    reason,
    busy: false,
    onPick: null,
    onFrame: null,
    hud: null,
    agent() {},
    say() {},
    life: () => null,
    gather: async () => {},
    disperse: async () => {},
    callHome() {},
    handoff: async () => {},
    fly: async () => {},
    deliver: async () => true,
    release() {},
    tv() {},
    boards() {},
    inbox() {},
    cheer() {},
    levelUp() {},
    select() {},
    focus() {},
    rotate() {},
    zoomBy() {},
    reset() {},
    layout() {},
    screenApp() {},
    screenText() {},
    screenPos: () => null,
    wake() {},
    setShadows() {},
    setGfx() {},
    setAmbient() {},
    mech: () => ({ ...MECH0 }),
    setMech: () => ({ ...MECH0 }),
    resetMech: () => ({ ...MECH0 }),
    loadOffice: async () => {
      throw new Error('Máy này chưa hiển thị được 3D.');
    },
    loadCharacter: async () => {
      throw new Error('Máy này chưa hiển thị được 3D.');
    },
    useDefault() {},
    resetCharacters() {},
    holdPeople() {},
    info: () => null,
  };
}

export { makeStub };
