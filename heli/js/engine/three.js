// three.js and the post-processing add-ons the game uses, as one object: every module reaches the library through
// here. three.js ships as ES modules; the import map in index.html says where 'three' and 'three/addons/' come
// from, and which version (r188). The object is a copy of the library's exports, so the add-ons can sit beside them.
import * as three from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

// Colours: the game does its own conversions. Every colour handed to three.js is linear light already (a hex number
// too), and the grade pass makes sRGB for the screen. three.js would otherwise convert each hex colour itself, so
// its colour management is off, here, before any module can make a colour.
three.ColorManagement.enabled = false;

export const THREE = { ...three, EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, FXAAShader };
