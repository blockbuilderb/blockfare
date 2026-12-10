import * as THREE from '../../vendor/three.module.js';

const _glbCache = new Map();
const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

const TYPE_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16
};

function readAccessorArray(gltf, binBuffer, accessorIdx) {
  const acc = gltf.accessors?.[accessorIdx];
  if (!acc) return null;
  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const numComp = TYPE_COMPONENTS[acc.type] || 1;
  const totalCount = acc.count * numComp;
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  switch (acc.componentType) {
    case 5126: // FLOAT
      return new Float32Array(binBuffer, byteOffset, totalCount);
    case 5123: // UNSIGNED_SHORT
      return new Uint16Array(binBuffer, byteOffset, totalCount);
    case 5125: // UNSIGNED_INT
      return new Uint32Array(binBuffer, byteOffset, totalCount);
    case 5121: // UNSIGNED_BYTE
      return new Uint8Array(binBuffer, byteOffset, totalCount);
    default:
      return null;
  }
}

/**
 * Lightweight, zero-dependency Binary glTF 2.0 (`.glb`) parser for CC0 low-poly weapon/character packs
 * (Quaternius, Kenney, Polyfork) that works directly in Blockfare's pure Three.js ESM setup.
 */
export function parseGlbBuffer(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 20) {
    throw new Error('Invalid GLB buffer');
  }
  const dv = new DataView(arrayBuffer);
  if (dv.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('Not a valid binary glTF (.glb) file');
  }
  let offset = 12;
  let gltf = null;
  let binBuffer = null;

  while (offset + 8 <= arrayBuffer.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    offset += 8;
    if (chunkType === CHUNK_JSON) {
      const jsonBytes = new Uint8Array(arrayBuffer, offset, chunkLen);
      const jsonStr = new TextDecoder('utf-8').decode(jsonBytes);
      gltf = JSON.parse(jsonStr);
    } else if (chunkType === CHUNK_BIN) {
      binBuffer = arrayBuffer.slice(offset, offset + chunkLen);
    }
    offset += chunkLen;
  }

  if (!gltf || !binBuffer) {
    throw new Error('GLB missing JSON or BIN chunk');
  }

  const root = new THREE.Group();
  root.name = 'glbAssetRoot';
  const materials = (gltf.materials || []).map((m) => {
    const pbr = m.pbrMetallicRoughness || {};
    const base = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [0.75, 0.77, 0.8, 1];
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(base[0], base[1], base[2]),
      roughness: typeof pbr.roughnessFactor === 'number' ? pbr.roughnessFactor : 0.65,
      metalness: typeof pbr.metallicFactor === 'number' ? pbr.metallicFactor : 0.35,
      flatShading: true
    });
  });
  const defaultMat = new THREE.MeshStandardMaterial({
    color: 0x3a4048,
    roughness: 0.58,
    metalness: 0.42,
    flatShading: true
  });

  const meshes = gltf.meshes || [];
  for (let mi = 0; mi < meshes.length; mi++) {
    const meshDef = meshes[mi];
    const prims = meshDef.primitives || [];
    for (let pi = 0; pi < prims.length; pi++) {
      const prim = prims[pi];
      const posArr = readAccessorArray(gltf, binBuffer, prim.attributes?.POSITION);
      if (!posArr) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(posArr), 3));
      const normArr = readAccessorArray(gltf, binBuffer, prim.attributes?.NORMAL);
      if (normArr) {
        geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normArr), 3));
      } else {
        geo.computeVertexNormals();
      }
      if (typeof prim.indices === 'number') {
        const idxArr = readAccessorArray(gltf, binBuffer, prim.indices);
        if (idxArr) geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
      }
      const mat = typeof prim.material === 'number' && materials[prim.material] ? materials[prim.material] : defaultMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  }
  return root;
}

/**
 * Fetches, parses, and caches a `.glb` asset by URL, returning a fresh cloned `THREE.Group`
 * (or `null` if the optional asset is not present on disk, allowing seamless procedural fallback).
 */
export async function loadOptionalGlbAsset(url) {
  if (!url || typeof fetch !== 'function') return null;
  if (_glbCache.has(url)) {
    const cached = _glbCache.get(url);
    return cached ? cached.clone(true) : null;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) {
      _glbCache.set(url, null);
      return null;
    }
    const buf = await res.arrayBuffer();
    const parsed = parseGlbBuffer(buf);
    _glbCache.set(url, parsed);
    return parsed.clone(true);
  } catch (_) {
    _glbCache.set(url, null);
    return null;
  }
}
