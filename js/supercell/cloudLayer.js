// cloudLayer.js - renders the supercell cloud meshes into a configurable-resolution target and composites
// them over the sky with one full-screen quad.
//
// Pipeline per frame:   cloudScene --(half-res, own depth)--> RT --(quad, drawn right after the sky)--> main scene
//
// - At half scale, the cloud shaders (5 fbm lookups per pixel per layer) run on 1/4 of the pixels.
// - The quad is drawn in the transparent queue at renderOrder -498, i.e. AFTER the stars (-900), sun/moon (-1000)
//   and sun glare (-1001), so those sit behind the clouds, and before rain, funnel and other effects.
// - It is placed exactly on the far plane with the depth test ON: it only lands on pixels where nothing opaque has
//   been drawn (the sky dome writes no depth), so terrain, buildings and props still cover the clouds.
// - The target stores premultiplied colour, so bilinear upscaling does not leave dark fringes. The dithered
//   cutout from cellcloudrig.js (opaque mode) is smoothed by the upscale.
// - Nothing is rendered (and the quad is hidden) while there are no cloud meshes.
import * as THREE from 'three';

export function createCloudLayer({ renderer, mainScene, camera, cloudScene, scale = 0.5 }) {
  let resolutionScale = scale;
  const size = new THREE.Vector2();
  const clearColor = new THREE.Color();

  const target = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false
  });

  const material = new THREE.ShaderMaterial({
    uniforms: { tClouds: { value: target.texture } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',   // z = w: far plane
    fragmentShader: 'uniform sampler2D tClouds; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tClouds, vUv); }',
    depthTest: true,                          // passes only where the depth buffer is still at the far plane
    depthWrite: false,
    transparent: true,                        // transparent queue: sorted after the stars, sun and moon
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,   // premultiplied "over"
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    fog: false
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  quad.renderOrder = -498;                    // sky -1000, sun/moon -1000, stars -900, sky puffs -600
  quad.visible = false;
  quad.userData.noAO = true;
  mainScene.add(quad);

  function resize() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.round(size.x * resolutionScale));
    const h = Math.max(2, Math.round(size.y * resolutionScale));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
  }

  // Call right before composer.render().
  function render() {
    if (cloudScene.children.length === 0) { quad.visible = false; return; }
    resize();
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.clear(true, true, false);
    renderer.render(cloudScene, camera);
    renderer.autoClear = prevAutoClear;
    renderer.setClearColor(clearColor, prevAlpha);
    renderer.setRenderTarget(prevTarget);
    quad.visible = true;
  }

  // Wrap anything that renders mainScene from another camera (rear-view mirror): the quad is screen-space for
  // the main camera only, so it must not be drawn there.
  function withoutQuad(fn) {
    const was = quad.visible;
    quad.visible = false;
    try { return fn(); } finally { quad.visible = was; }
  }

  function setScale(s) { resolutionScale = THREE.MathUtils.clamp(s, 0.25, 1); }

  return { render, withoutQuad, setScale, quad, target, getScale: () => resolutionScale };
}
