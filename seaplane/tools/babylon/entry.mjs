// What the game takes from Babylon.js (@babylonjs/core): tools/build-babylon.mjs packs exactly this, tree-shaken, into
// js/vendor/babylon-<version>.js as the global `BABYLON` (docs/ARCHITECTURE.md 2). Add a name here when the game needs
// one more, and run the tool again.
//
// Two kinds of import: names the game uses, and modules imported for what they switch on in the engine (their side
// effects), such as thin instances or render targets.

// what the engine needs switched on
import '@babylonjs/core/Engines/Extensions/engine.uniformBuffer.js';
import '@babylonjs/core/Engines/Extensions/engine.renderTarget.js';
import '@babylonjs/core/Engines/Extensions/engine.renderTargetTexture.js';
import '@babylonjs/core/Engines/Extensions/engine.renderTargetCube.js';
import '@babylonjs/core/Engines/Extensions/engine.multiRender.js';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture.js';
import '@babylonjs/core/Engines/Extensions/engine.dynamicTexture.js';
import '@babylonjs/core/Engines/Extensions/engine.dynamicBuffer.js';
import '@babylonjs/core/Engines/Extensions/engine.readTexture.js';
import '@babylonjs/core/Engines/Extensions/engine.alpha.js';
import '@babylonjs/core/Engines/Extensions/engine.alphaToCoverage.js';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import '@babylonjs/core/Meshes/instancedMesh.js';
import '@babylonjs/core/Rendering/boundingBoxRenderer.js';
// pieces of shader code that js/core/postfx.js includes
import '@babylonjs/core/Shaders/ShadersInclude/helperFunctions.js';
import '@babylonjs/core/Shaders/ShadersInclude/imageProcessingFunctions.js';
import '@babylonjs/core/Shaders/color.vertex.js';
import '@babylonjs/core/Shaders/color.fragment.js';

export { Engine } from '@babylonjs/core/Engines/engine.js';
export { Scene } from '@babylonjs/core/scene.js';
export { Camera } from '@babylonjs/core/Cameras/camera.js';

export { Vector2, Vector3, Vector4, Quaternion, Matrix } from '@babylonjs/core/Maths/math.vector.js';
export { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
export { Plane } from '@babylonjs/core/Maths/math.plane.js';
export { Frustum } from '@babylonjs/core/Maths/math.frustum.js';
export { Curve3 } from '@babylonjs/core/Maths/math.path.js';
export { SphericalHarmonics, SphericalPolynomial } from '@babylonjs/core/Maths/sphericalPolynomial.js';

export { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
export { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
export { Mesh } from '@babylonjs/core/Meshes/mesh.js';
export { Geometry } from '@babylonjs/core/Meshes/geometry.js';
export { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
export { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
export { VertexBuffer, Buffer } from '@babylonjs/core/Buffers/buffer.js';
export { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo.js';
export { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
export { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder.js';
export { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder.js';
export { CreateIcoSphereVertexData } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder.js';

export { Material } from '@babylonjs/core/Materials/material.js';
export { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
export { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
export { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
export { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
export { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager.js';
export { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
export { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
export { ColorCurves } from '@babylonjs/core/Materials/colorCurves.js';
export { ShaderStore } from '@babylonjs/core/Engines/shaderStore.js';
export { Effect } from '@babylonjs/core/Materials/effect.js';
export { EffectRenderer, EffectWrapper } from '@babylonjs/core/Materials/effectRenderer.js';
export { Constants } from '@babylonjs/core/Engines/constants.js';

export { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
export { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
export { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
export { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D.js';
export { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
export { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
export { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture.js';
export { ProceduralTexture } from '@babylonjs/core/Materials/Textures/Procedurals/proceduralTexture.js';

export { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
export { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
export { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator.js';

export { PostProcess } from '@babylonjs/core/PostProcesses/postProcess.js';
export { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation.js';
