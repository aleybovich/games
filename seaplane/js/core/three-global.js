/* js/core/three-global.js: three.js and its add-ons, as the global `THREE` the classic scripts use.
   three.js ships as ES modules only. This module imports the library and the add-ons the game uses (the import map
   in index.html says from where, and which version) and puts them into one plain object, `window.THREE`. It is the
   first script of the page; the classic scripts after it are deferred, so they run after it and in their order
   (ARCHITECTURE section 2). The object is a copy of the module's exports: add-ons can be entered into it, which a
   module's own namespace does not allow. */
import * as three from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { CSM } from 'three/addons/csm/CSM.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

window.THREE = { ...three, EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, FXAAShader, CSM, BufferGeometryUtils };
