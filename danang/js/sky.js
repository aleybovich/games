// Sky dome, sunlight with shadows that follow the player, and an environment map for shiny things (paint, chrome).
// DN.createSky(renderer, scene) -> { sun, hemi, env, follow(x, y, z), sunDir }
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  DN.createSky = function (renderer, scene, opts = {}) {
    const sunDir = new THREE.Vector3(-0.55, 0.62, 0.42).normalize();   // mid-afternoon, from the west-southwest
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: sunDir }, top: { value: new THREE.Color(0x3f86c9) }, horizon: { value: new THREE.Color(0xcfe3ee) }, ground: { value: new THREE.Color(0x9fb3bd) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform vec3 sunDir, top, horizon, ground; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); float h = d.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-h * 4.0, 0.0, 1.0));
          float s = max(dot(d, sunDir), 0.0);
          c += vec3(1.0, 0.9, 0.7) * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.25);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMat);
    sky.frustumCulled = false; sky.renderOrder = -1;
    sky.onBeforeRender = (r, s, cam) => sky.position.copy(cam.position);
    sky.scale.setScalar(1000);
    scene.add(sky);

    // environment map from the same sky (plus a warm street-coloured ground) for reflections
    const envScene = new THREE.Scene();
    // (vertex colours, not the sky shader: some renderers produce NaNs baking that shader into the map)
    const eg = new THREE.SphereGeometry(50, 64, 32), ep = eg.attributes.position, ec = new Float32Array(ep.count * 3);
    const top = skyMat.uniforms.top.value, hor = skyMat.uniforms.horizon.value, gnd = new THREE.Color(0x8b8478), col = new THREE.Color(), d = new THREE.Vector3();
    for (let i = 0; i < ep.count; i++) {
      d.fromBufferAttribute(ep, i).normalize(); const h = d.y;
      if (h > 0) col.copy(hor).lerp(top, Math.pow(h, 0.55)); else col.copy(hor).lerp(gnd, Math.min(1, -h * 4));
      const sd = Math.max(0, d.dot(sunDir)); col.r += 1.0 * (Math.pow(sd, 400) * 30 + Math.pow(sd, 16) * 0.3); col.g += 0.9 * (Math.pow(sd, 400) * 30 + Math.pow(sd, 16) * 0.3); col.b += 0.7 * (Math.pow(sd, 400) * 30 + Math.pow(sd, 16) * 0.3);
      col.multiplyScalar(0.6); ec[i * 3] = col.r; ec[i * 3 + 1] = col.g; ec[i * 3 + 2] = col.b;
    }
    eg.setAttribute('color', new THREE.BufferAttribute(ec, 3));
    envScene.add(new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(envScene, 0.02, 0.1, 500).texture; pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xdcecff, 0x7a705c, 0.7); scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0d6, 1.05);
    const R = opts.shadowRange || 45;
    sun.castShadow = true; sun.shadow.mapSize.set(opts.shadowSize || 2048, opts.shadowSize || 2048);
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 20, far: 600 });
    sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.04;
    sun.shadow.camera.layers.enable(1);   // layer 1: shadow-only casters (world.js building proxies)
    scene.add(sun, sun.target);
    const texel = 2 * R / sun.shadow.mapSize.x;
    function follow(x, y, z) {   // shadow box centred on the player, snapped to texels so edges do not crawl
      const sx = Math.round(x / texel) * texel, sz = Math.round(z / texel) * texel;
      sun.target.position.set(sx, y, sz); sun.position.set(sx, y, sz).addScaledVector(sunDir, 300);
    }
    follow(0, 0, 0);
    return { sky, sun, hemi, env, follow, sunDir };
  };
})(typeof window !== 'undefined' ? window : globalThis);
