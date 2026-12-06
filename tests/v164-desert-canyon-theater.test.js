import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { MAPS, DESERT_CANYON_MAP, getMapDefinition } from '../src/maps/index.js?v=177';
import { VoxelWorld } from '../src/world/VoxelWorld.js?v=177';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${name}\n    ${err.stack || err.message}`);
  }
}

console.log('Running v164 Redstone Canyon & Oil Refinery (4.2) Theater Tests...');

test('4.2 DESERT_CANYON_MAP is registered with modern era, desert biome, and 5 refinery objectives', () => {
  assert.equal(MAPS.desert_canyon, DESERT_CANYON_MAP);
  const def = getMapDefinition('desert_canyon');
  assert.equal(def.id, 'desert_canyon');
  assert.equal(def.era, 'modern');
  assert.equal(def.biome, 'desert');
  assert.equal(def.flags.length, 5);
  assert.ok(def.flags.some((f) => f.name.includes('OIL REFINERY')));
  assert.ok(def.flags.some((f) => f.name.includes('REDSTONE MESA')));
});

test('4.2 VoxelWorld initializes Redstone Canyon desert theater cleanly with 3 destructible bridges', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'desert_canyon');
  assert.equal(world.mapId, 'desert_canyon');
  assert.equal(world.era, 'modern');
  assert.equal(world.mapDef.biome, 'desert');
  assert.equal(world.flags.length, 5);
  assert.equal(world.riverBridges.length, 3);
  world.dispose?.();
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
