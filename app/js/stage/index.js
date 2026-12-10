/* Entry of the 3D office: makes the renderer, installs the public calls, starts the loop. main.js loads it only when
   three.js is there. */
import { installApi } from './api.js';
import { G, api, createRenderer } from './core.js';
import { installDebugHooks } from './debug.js';
import { initGraphics } from './graphics.js';
import { wake } from './loop.js';

export function makeStage() {
  createRenderer(); // throws when the browser has neither WebGPU nor WebGL 2
  initGraphics();
  installApi();
  installDebugHooks();
  // the office's signs are drawn on canvases: draw them again once the web font has arrived
  if (document.fonts && document.fonts.ready)
    document.fonts.ready.then(() => {
      if (!G.custom && G.signTex) {
        G.signTex.paint();
        api.boards(api.lastBoards || []);
        api.tv(api.lastTv || null);
      }
    });
  wake();
  return api;
}
