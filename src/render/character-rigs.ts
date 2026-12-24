import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { DriverCastProfile } from '../sim/types.ts';
import { REMIX } from '../remix.config.ts';
import { findBone, findObj } from './ik-utils.ts';
import { poseCrouchedStowawayRig } from './monster-poses.ts';
import { prepSkinnedMeshes } from './vehicle-specs.ts';

export interface CharacterRigAssets {
  civiliansGltf: GLTF;
  characterGltf: GLTF;
  animsGltf: GLTF;
  hollowGltf: GLTF;
  doctorGltf: GLTF;
}

export interface CharacterRigFactory {
  readonly drivingClip: THREE.AnimationClip | null;
  readonly sittingClip: THREE.AnimationClip | null;
  readonly hollowClips: Map<string, THREE.AnimationClip>;
  buildMakeHumanRig: (
    profile: DriverCastProfile,
    clip: THREE.AnimationClip | null,
  ) => {
    rig: THREE.Object3D;
    mixer: THREE.AnimationMixer | null;
    headBone: THREE.Bone | null;
    neckBone: THREE.Bone | null;
    spineBone: THREE.Bone | null;
  };
  buildDoctorSeatedRig: (profile: DriverCastProfile) => {
    rig: THREE.Object3D;
    mixer: THREE.AnimationMixer | null;
    headBone: THREE.Bone | null;
    neckBone: THREE.Bone | null;
    crownRef: THREE.Object3D | null;
  };
  buildHollowWalkerRig: (
    clipName: 'Walking' | 'Running' | 'Skill_01',
    speed?: number,
  ) => {
    rig: THREE.Object3D;
    mixer: THREE.AnimationMixer;
    action: THREE.AnimationAction | null;
    headBone: THREE.Bone | null;
    neckBone: THREE.Bone | null;
    crownRef: THREE.Object3D | null;
  };
  buildCrouchedHollowStowaway: () => {
    rig: THREE.Object3D;
    headBone: THREE.Bone | null;
    crownRef: THREE.Object3D | null;
  };
  buildJumpscareRig: () => THREE.Object3D;
}

export function createCharacterRigFactory(assets: CharacterRigAssets): CharacterRigFactory {
  const { civiliansGltf, characterGltf, animsGltf, hollowGltf, doctorGltf } = assets;

  const extractCivilianTemplate = (frame: 'man' | 'woman'): THREE.Object3D => {
    const found = civiliansGltf.scene.getObjectByName(frame) ?? civiliansGltf.scene;
    const tpl = cloneSkinned(found);
    tpl.traverse((part) => {
      part.name = part.name.replace(/^(man|woman)_/, '');
    });
    return tpl;
  };
  const manTemplate = extractCivilianTemplate('man');
  const womanTemplate = extractCivilianTemplate('woman');
  const suitTemplate = cloneSkinned(characterGltf.scene);

  const ualClips = new Map<string, THREE.AnimationClip>();
  for (const clip of animsGltf.animations) {
    ualClips.set(clip.name, clip);
  }
  const drivingClip = ualClips.get('Driving_Loop') ?? ualClips.get('Sitting_Idle_Loop') ?? null;
  const sittingClip = ualClips.get('Sitting_Idle_Loop') ?? drivingClip;

  const hollowClips = new Map<string, THREE.AnimationClip>();
  for (const clip of hollowGltf.animations) {
    hollowClips.set(clip.name, clip);
  }

  function buildMakeHumanRig(profile: DriverCastProfile, clip: THREE.AnimationClip | null) {
    const base =
      profile.cast === 'woman'
        ? womanTemplate
        : profile.cast === 'suit'
          ? suitTemplate
          : manTemplate;
    const rig = cloneSkinned(base);
    prepSkinnedMeshes(rig, true);

    rig.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
      const mat = o.material.clone();
      o.material = mat;

      if (o.name.startsWith('Hair_')) {
        o.visible = profile.hair !== 'none' && o.name === `Hair_${profile.hair}`;
        mat.color.setHex(profile.hairHex);
        mat.roughness = 0.72;
      } else if (mat.name === 'Complexion' || mat.name === 'Skin' || o.name === 'Head' || o.name === 'Hands') {
        mat.color.setHex(profile.skinHex);
        mat.roughness = 0.62;
      } else if (mat.name === 'Brows' || o.name === 'Eyebrows') {
        mat.color.setHex(profile.hairHex);
      } else if (mat.name === 'Iris' || o.name === 'Eyes') {
        if (profile.corruptedEyes) {
          mat.color.setHex(0x030305);
          mat.emissive = new THREE.Color(0x050202);
          mat.roughness = 0.08;
        }
      } else if (mat.name === 'Shirting' || o.name === 'Shirt') {
        mat.color.setHex(profile.shirtHex);
        mat.roughness = 0.78;
      } else if (mat.name === 'Denim' || o.name === 'Trousers') {
        mat.color.setHex(0x262c34);
      }
    });

    let mixer: THREE.AnimationMixer | null = null;
    if (clip) {
      mixer = new THREE.AnimationMixer(rig);
      const act = mixer.clipAction(clip);
      act.play();
      mixer.update(0.25);
    }

    const headBone = findBone(rig, /^DEF-head$/i);
    const neckBone = findBone(rig, /^DEF-neck$/i);
    const spineBone = findBone(rig, /^DEF-spine\.?002$/i);
    return { rig, mixer, headBone, neckBone, spineBone };
  }

  function buildDoctorSeatedRig(profile: DriverCastProfile) {
    const rig = cloneSkinned(doctorGltf.scene);
    prepSkinnedMeshes(rig, true);

    rig.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (m instanceof THREE.MeshStandardMaterial) {
          const c = m.clone();
          if (profile.corruptedEyes && c.name === 'Body') {
            c.color.multiply(new THREE.Color(0x9ca4a8));
          }
          c.roughness = Math.min(0.92, Math.max(0.32, c.roughness));
          if (Array.isArray(o.material)) o.material[i] = c;
          else o.material = c;
        }
      }
    });

    const headBone = findBone(rig, /Head_/i) ?? findBone(rig, /Head$/i);
    const neckBone = findBone(rig, /Neck/i);
    const crownRef = findObj(rig, /HeadTop_End/i);
    return { rig, mixer: null, headBone, neckBone, crownRef };
  }

  function buildHollowWalkerRig(clipName: 'Walking' | 'Running' | 'Skill_01', speed = 1.0) {
    const rig = cloneSkinned(hollowGltf.scene);
    prepSkinnedMeshes(rig, true);
    rig.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const m = o.material.clone();
        m.roughnessMap = null;
        m.metalnessMap = null;
        m.roughness = 0.84;
        m.metalness = 0.0;
        m.envMapIntensity = 0.26;
        m.color.setHex(REMIX.monsters.color);
        o.material = m;
      }
    });
    const mixer = new THREE.AnimationMixer(rig);
    const clip = hollowClips.get(clipName) ?? hollowGltf.animations[0] ?? null;
    let action: THREE.AnimationAction | null = null;
    if (clip) {
      action = mixer.clipAction(clip);
      action.timeScale = speed;
      action.play();
      mixer.update(0.1);
    }
    const headBone = findBone(rig, /mixamorig:Head$/i) ?? findBone(rig, /Head/i);
    const neckBone = findBone(rig, /Neck/i);
    const crownRef = findObj(rig, /HeadTop_End/i);
    return { rig, mixer, action, headBone, neckBone, crownRef };
  }

  function buildCrouchedHollowStowaway() {
    const rig = cloneSkinned(hollowGltf.scene);
    prepSkinnedMeshes(rig, true);
    rig.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const m = o.material.clone();
        m.roughnessMap = null;
        m.metalnessMap = null;
        m.roughness = 0.94;
        m.metalness = 0.0;
        m.envMapIntensity = 0.14;
        m.color.setHex(0x282524);
        o.material = m;
      }
    });
    poseCrouchedStowawayRig(rig);

    const headBone = findBone(rig, /mixamorig:?Head$/i) ?? findBone(rig, /Head/i);
    const crownRef = findObj(rig, /HeadTop_End/i);
    return { rig, headBone, crownRef };
  }

  function buildJumpscareRig(): THREE.Object3D {
    const scareRig = cloneSkinned(hollowGltf.scene);
    prepSkinnedMeshes(scareRig, true);
    scareRig.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const m = o.material.clone();
        m.roughnessMap = null;
        m.metalnessMap = null;
        m.roughness = 0.82;
        m.metalness = 0.0;
        m.envMapIntensity = 0.24;
        m.color.setHex(REMIX.monsters.jumpscareColor);
        o.material = m;
      }
    });
    const sLArm = findBone(scareRig, /LeftArm/i);
    const sRArm = findBone(scareRig, /RightArm/i);
    const sLFore = findBone(scareRig, /LeftForeArm/i);
    const sRFore = findBone(scareRig, /RightForeArm/i);
    if (sLArm) { sLArm.rotation.x = 0.78; sLArm.rotation.z = -0.62; }
    if (sRArm) { sRArm.rotation.x = 0.78; sRArm.rotation.z = 0.62; }
    if (sLFore) sLFore.rotation.x = 0.42;
    if (sRFore) sRFore.rotation.x = 0.42;
    scareRig.scale.setScalar(1.0);
    scareRig.position.set(0.0, -1.46, 0.02);
    scareRig.rotation.y = 0;
    return scareRig;
  }

  return {
    drivingClip,
    sittingClip,
    hollowClips,
    buildMakeHumanRig,
    buildDoctorSeatedRig,
    buildHollowWalkerRig,
    buildCrouchedHollowStowaway,
    buildJumpscareRig,
  };
}
