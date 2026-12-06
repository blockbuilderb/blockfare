// ============================================================================
// SOLDIER MESH FACTORY BARREL (src/bots/SoldierMeshFactory.js)
// Re-exports createSoldierMesh from src/models/soldier-model.js
// ============================================================================

export {
  createSoldierMesh,
  updateSoldierEquippedWeapon,
  getDefaultWeaponIdForRole,
  applySoldierAccessories
} from '../models/soldier-model.js?v=160';
