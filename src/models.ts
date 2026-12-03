// Small low-poly models for instanced vehicles and pedestrians.
// Vertex colours are multiplied with the instance colour: 1 = body colour, low values = glass, tyres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Part = [w: number, h: number, l: number, x: number, y: number, z: number, shade: number];

function build(parts: Part[]) {
  const geos = parts.map(([w, h, l, x, y, z, c]) => {
    const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y + h / 2, z);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(c), 3));
    return g;
  });
  return mergeGeometries(geos)!;
}

// Car, length along x (4.4 m), standing on y = -0.75 so it sits like the earlier 1.5 m box.
export function carGeometry() {
  const b = -0.75;
  return build([
    [4.0, 0.3, 1.7, 0, b, 0, 0.12],          // tyres
    [4.4, 0.62, 1.85, 0, b + 0.22, 0, 1],    // body
    [2.3, 0.46, 1.62, -0.2, b + 0.84, 0, 0.22], // glass
    [2.0, 0.1, 1.56, -0.25, b + 1.3, 0, 1]   // roof
  ]);
}

// Bus or tram in unit size (x width, y height, z length), scaled per instance.
export function transitGeometry() {
  return build([
    [0.9, 0.1, 0.96, 0, 0, 0, 0.14],         // skirt and wheels
    [1, 0.4, 1, 0, 0.1, 0, 1],               // lower body
    [0.98, 0.32, 0.99, 0, 0.5, 0, 0.25],     // window band
    [1, 0.18, 1, 0, 0.82, 0, 1]              // roof
  ]);
}

// Pedestrian: body and head, about 1.75 m tall.
export function pedGeometry() {
  return build([
    [0.42, 0.85, 0.3, 0, 0, 0, 0.55],        // legs
    [0.5, 0.62, 0.32, 0, 0.85, 0, 1],        // torso
    [0.24, 0.26, 0.24, 0, 1.49, 0, 0.9]      // head
  ]);
}
