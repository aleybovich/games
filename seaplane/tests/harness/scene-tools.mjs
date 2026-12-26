// What the tests ask about the world as drawn, on the page as `window.sceneTools` (Babylon.js nodes; the game's own
// globals `scene`, `engine` and `camera`). Installed before the game loads; its functions are for after.

/** Page side. */
export function installSceneTools() {
  /* global BABYLON, scene, engine, camera, Vec3 */
  const isSprite = node => node.billboardMode !== 0;
  const isMesh = node => node instanceof BABYLON.Mesh && !!node.geometry && !isSprite(node);
  const under = node => [node, ...node.getDescendants(false)];
  const all = () => [...scene.transformNodes, ...scene.meshes];
  const world = node => node.computeWorldMatrix(true);

  /** The world height of the highest thing under `node` at (x, z), or null. */
  function heightAt(node, x, z) {
    let best = null;
    for (const mesh of under(node).filter(isMesh)) {
      const m = world(mesh).m, p = mesh.getVerticesData('position'), index = mesh.getIndices();
      const at = i => [0, 1, 2].map(k => p[i * 3] * m[k] + p[i * 3 + 1] * m[4 + k] + p[i * 3 + 2] * m[8 + k] + m[12 + k]);
      for (let t = 0; t < index.length; t += 3) {
        const a = at(index[t]), b = at(index[t + 1]), c = at(index[t + 2]);
        const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(d) < 1e-12) continue;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
        const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = u * a[1] + v * b[1] + (1 - u - v) * c[1];
        if (best === null || y > best) best = y;
      }
    }
    return best;
  }

  /** The box round the meshes under `node` (no sprites), in world metres: { min: [x, y, z], max }. */
  function box(node) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of under(node).filter(isMesh)) {
      const m = world(mesh).m, p = mesh.getVerticesData('position');
      for (let i = 0; i < p.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const at = p[i] * m[k] + p[i + 1] * m[4 + k] + p[i + 2] * m[8 + k] + m[12 + k];
          min[k] = Math.min(min[k], at);
          max[k] = Math.max(max[k], at);
        }
      }
    }
    return { min, max };
  }

  /** Where a world point is on the picture: x and y -1..1 from the middle, z above 1 when it is behind the eye. */
  function project(x, y, z) {
    return camera.project({ x, y, z }, new Vec3());
  }

  let vertexBuffers = 0;
  const countUploads = () => {
    const make = engine.createVertexBuffer;
    engine.createVertexBuffer = function (...args) {
      vertexBuffers++;
      return make.apply(this, args);
    };
  };
  window.addEventListener('load', () => typeof engine === 'object' && countUploads(), { once: true });

  window.sceneTools = {
    isMesh, isSprite, under, heightAt, box, project,
    /** The nodes of that name in the scene, shown or not. */
    named: name => all().filter(node => node.name === name),
    shown: node => !node.isDisposed() && node.isEnabled(),
    points: mesh => mesh.getTotalVertices(),
    /** The model (a cabin, a settlement, a landmark) on a chunk's record, or null. */
    modelOn: rec => (rec && rec.group.getChildren().find(child => child.metadata && 'far' in child.metadata)) || null,
    /** Shader programs, textures and geometries there are now. */
    programs: () => Object.keys(engine._compiledEffects).length,
    textures: () => engine.getLoadedTexturesCache().length,
    /** Points' buffers made on the GPU so far. */
    uploads: () => vertexBuffers,
  };
}
