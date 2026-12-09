// Aerial photo (Göteborgs Stad ortofoto 2021, CC0) on the ground and on the roofs.
// The texture covers the study square, north up; it is mapped from the model's x/z coordinates, so the
// meshes need no UVs. Up-facing surfaces take the photo, walls keep their vertex colours.
import * as THREE from 'three';

export function loadOrtho(url: string): Promise<THREE.Texture> {
  return new THREE.TextureLoader().loadAsync(url).then(t => {
    t.colorSpace = THREE.SRGBColorSpace; t.flipY = false;
    t.anisotropy = 4; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// Patches a Lambert material so that surfaces facing up (normal.y above ~0.5) show the photo.
// `gain` brightens or darkens the photo against the scene lighting.
export function withOrtho(mat: THREE.MeshLambertMaterial, tex: THREE.Texture, half: number, gain = 1) {
  withOrthoRect(mat, tex, -half, -half, 2 * half, gain);
}

// Same, for a photo that covers the square [x0, x0 + size] × [z0, z0 + size] (a detail tile).
export function withOrthoRect(mat: THREE.MeshLambertMaterial, tex: THREE.Texture, x0: number, z0: number, size: number, gain = 1) {
  // Already patched: swap the photo in place (the compiled program is cached and reused).
  const u = mat.userData.ortho as { tOrtho: THREE.IUniform; uOrtho: THREE.IUniform<THREE.Vector4> } | undefined;
  if (u) { u.tOrtho.value = tex; u.uOrtho.value.set(x0, z0, size, gain); return; }
  const uni = { tOrtho: { value: tex }, uOrtho: { value: new THREE.Vector4(x0, z0, size, gain) } };
  mat.userData.ortho = uni;
  mat.onBeforeCompile = sh => {
    sh.uniforms.tOrtho = uni.tOrtho;
    sh.uniforms.uOrtho = uni.uOrtho;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uOrtho;\nvarying vec2 vOrthoUv;\nvarying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOrthoUv = (position.xz - uOrtho.xy) / uOrtho.z;\nvUp = smoothstep(0.35, 0.6, normal.y);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tOrtho;\nuniform vec4 uOrtho;\nvarying vec2 vOrthoUv;\nvarying float vUp;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ float inside = step(0.0, vOrthoUv.x) * step(vOrthoUv.x, 1.0) * step(0.0, vOrthoUv.y) * step(vOrthoUv.y, 1.0);\n' +
        '  vec3 ph = texture2D(tOrtho, vOrthoUv).rgb; float l = dot(ph, vec3(0.299, 0.587, 0.114));\n' +
        '  ph = clamp((mix(vec3(l), ph, 1.5) - 0.5) * 1.1 + 0.5, 0.0, 1.0) * uOrtho.w;\n' + // the photo is a hazy spring day: a little more colour
        '  diffuseColor.rgb = mix(diffuseColor.rgb, ph, vUp * inside); }');
  };
  mat.customProgramCacheKey = () => 'ortho';
  mat.needsUpdate = true;
}
