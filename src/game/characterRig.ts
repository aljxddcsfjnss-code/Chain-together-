import * as THREE from 'three';

export interface PlayerRigRefs {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  pelvis: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  anchorRing: THREE.Mesh;
  groundAnchorDisc: THREE.Mesh;
  contactShadow: THREE.Mesh;
  jacketMaterial: THREE.MeshStandardMaterial;
}

export interface HumanRigOptions {
  jacketHex: string;
  pantsHex: string;
  skinHex: string;
  hairHex: string;
  bandanaHex: string;
  shadowMap: THREE.Texture;
}

/**
 * Builds a sculpted, articulated 3D human climber rig (non-robotic anatomy):
 * rounded head with face/eyes/brows/nose/ears/hair/headband, neck, athletic
 * torso jacket with zipper & backpack/rope coil, climbing harness, two-segment
 * articulated arms with hands, two-segment articulated legs with knees & hiking
 * boots, plus soft radial contact shadow & anchor brace ground ring.
 * Pivot sits at bottom-center (y = 0) so boots rest flush on platforms.
 */
export function buildPlayerRig(
  accentHexOrOptions: string | HumanRigOptions,
  shadowMapArg?: THREE.Texture,
): PlayerRigRefs {
  const opts: HumanRigOptions =
    typeof accentHexOrOptions === 'string'
      ? {
          jacketHex: accentHexOrOptions,
          pantsHex: accentHexOrOptions === '#e5a93c' ? '#2c3a4c' : '#253240',
          skinHex: accentHexOrOptions === '#e5a93c' ? '#e5b48e' : '#d59c76',
          hairHex: accentHexOrOptions === '#e5a93c' ? '#2c1e16' : '#4a2f1d',
          bandanaHex: accentHexOrOptions === '#e5a93c' ? '#f59e0b' : '#0ea5e9',
          shadowMap: shadowMapArg!,
        }
      : accentHexOrOptions;

  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Materials with clear roughness/metalness contrast
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.skinHex),
    roughness: 0.68,
    metalness: 0.02,
  });
  const jacketMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.jacketHex),
    roughness: 0.72,
    metalness: 0.06,
  });
  const jacketTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.78,
    metalness: 0.12,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.pantsHex),
    roughness: 0.85,
    metalness: 0.02,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x453121,
    roughness: 0.82,
    metalness: 0.06,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1d,
    roughness: 0.94,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.hairHex),
    roughness: 0.88,
    metalness: 0.04,
  });
  const bandanaMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.bandanaHex),
    roughness: 0.7,
    metalness: 0.05,
  });
  const packMat = new THREE.MeshStandardMaterial({
    color: 0x524638,
    roughness: 0.86,
    metalness: 0.04,
  });
  const ropeCoilMat = new THREE.MeshStandardMaterial({
    color: 0xd9c29c,
    roughness: 0.9,
    metalness: 0.0,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe3b464,
    roughness: 0.25,
    metalness: 0.9,
  });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.2,
    metalness: 0.0,
  });
  const eyeDarkMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.15,
    metalness: 0.1,
  });

  // ---- Pelvis / Hips (root of lower & upper body) ----
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.86;
  bodyTilt.add(pelvis);

  const hipMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.16, 6, 12), pantsMat);
  hipMesh.rotation.z = Math.PI / 2;
  hipMesh.scale.set(0.86, 1.0, 0.82);
  hipMesh.castShadow = true;
  pelvis.add(hipMesh);

  // Climbing harness waist belt & leg loops
  const harnessBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.085, 16), jacketTrimMat);
  harnessBelt.scale.set(1.06, 1, 0.82);
  harnessBelt.position.y = 0.06;
  pelvis.add(harnessBelt);

  // Golden chain anchor ring at back waist
  const anchorRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.11, 0.028, 8, 18),
    brassMat.clone(),
  );
  anchorRing.position.set(0, 0.07, 0.21);
  anchorRing.rotation.y = Math.PI / 2;
  pelvis.add(anchorRing);

  // ---- Upper Body / Athletic Torso Jacket ----
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.08;
  pelvis.add(torsoGroup);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.54, 14), jacketMaterial);
  chest.scale.set(1.08, 1.0, 0.78);
  chest.position.y = 0.29;
  chest.castShadow = true;
  chest.receiveShadow = true;
  torsoGroup.add(chest);

  // Jacket zipper placket front (-Z facing forward)
  const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), jacketTrimMat);
  zipper.position.set(0, 0.29, -0.18);
  torsoGroup.add(zipper);

  // Collar scarf / neck gaiter
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.05, 8, 16), bandanaMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.56, 0);
  torsoGroup.add(collar);

  // Climbing shoulder straps
  for (const side of [-1, 1] as const) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.04), jacketTrimMat);
    strap.position.set(side * 0.11, 0.3, -0.165);
    strap.rotation.z = side * 0.08;
    torsoGroup.add(strap);
  }

  // Expedition backpack on back (+Z)
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.18), packMat);
  pack.position.set(0, 0.3, 0.24);
  pack.castShadow = true;
  torsoGroup.add(pack);

  const packTopRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.34, 10), ropeCoilMat);
  packTopRoll.rotation.z = Math.PI / 2;
  packTopRoll.position.set(0, 0.55, 0.23);
  torsoGroup.add(packTopRoll);

  // Neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 10), skinMat);
  neck.position.y = 0.6;
  torsoGroup.add(neck);

  // ---- Sculpted Human Head ----
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.78;
  torsoGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.195, 20, 16), skinMat);
  head.scale.set(0.94, 1.08, 0.96);
  head.castShadow = true;
  headGroup.add(head);

  // Ears
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), skinMat);
    ear.scale.set(0.55, 1.0, 0.85);
    ear.position.set(side * 0.18, -0.01, 0.01);
    headGroup.add(ear);
  }

  // Nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), skinMat);
  nose.scale.set(0.85, 1.0, 1.25);
  nose.position.set(0, -0.015, -0.185);
  headGroup.add(nose);

  // Eyes & eyebrows (facing -Z)
  for (const side of [-1, 1] as const) {
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), eyeWhiteMat);
    eyeWhite.position.set(side * 0.068, 0.03, -0.16);
    headGroup.add(eyeWhite);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), eyeDarkMat);
    pupil.position.set(side * 0.068, 0.03, -0.184);
    headGroup.add(pupil);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.016, 0.018), hairMat);
    brow.position.set(side * 0.068, 0.072, -0.168);
    brow.rotation.z = side * -0.08;
    headGroup.add(brow);
  }

  // Natural mouth / subtle smile bar
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.012, 0.012), new THREE.MeshStandardMaterial({ color: 0x9b5a4a, roughness: 0.7 }));
  mouth.position.set(0, -0.085, -0.168);
  headGroup.add(mouth);

  // Sculpted hair cap + athletic back sweep
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.205, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.scale.set(0.97, 1.08, 1.0);
  hairCap.rotation.x = 0.22;
  hairCap.position.y = 0.02;
  headGroup.add(hairCap);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), hairMat);
  hairBack.scale.set(1.05, 1.15, 0.78);
  hairBack.position.set(0, 0.02, 0.14);
  headGroup.add(hairBack);

  // Team-color expedition headband
  const headband = new THREE.Mesh(new THREE.TorusGeometry(0.194, 0.026, 8, 22), bandanaMat);
  headband.rotation.x = Math.PI / 2 + 0.12;
  headband.position.set(0, 0.088, 0);
  headGroup.add(headband);

  // ---- Articulated 2-Segment Arms ----
  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.29, 0.48, 0);
    torsoGroup.add(shoulder);

    const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), jacketMaterial);
    shoulderBall.castShadow = true;
    shoulder.add(shoulderBall);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.2, 5, 10), jacketMaterial);
    upperArm.position.y = -0.14;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.27, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.19, 5, 10), jacketMaterial);
    forearm.position.y = -0.13;
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), skinMat);
    hand.scale.set(0.9, 1.1, 0.85);
    hand.position.y = -0.26;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // ---- Articulated 2-Segment Legs + Hiking Boots ----
  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.115, -0.04, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.26, 6, 10), pantsMat);
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.39, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.25, 6, 10), pantsMat);
    shin.position.y = -0.18;
    shin.castShadow = true;
    knee.add(shin);

    // Hiking boot
    const bootUpper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.24), bootMat);
    bootUpper.position.set(0, -0.35, -0.045);
    bootUpper.castShadow = true;
    knee.add(bootUpper);

    const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.148, 0.035, 0.26), soleMat);
    bootSole.position.set(0, -0.415, -0.045);
    knee.add(bootSole);

    return { hip, knee };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Soft radial contact shadow disc grounded slightly above platform
  const contactShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.65, 22),
    new THREE.MeshBasicMaterial({
      map: opts.shadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Cyan Anchor-Brace ground ring (visible only while anchored)
  const groundAnchorDisc = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.78, 28),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  groundAnchorDisc.rotation.x = -Math.PI / 2;
  groundAnchorDisc.position.y = 0.04;
  groundAnchorDisc.visible = false;
  root.add(groundAnchorDisc);

  return {
    root,
    bodyTilt,
    pelvis,
    torsoGroup,
    headGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    anchorRing,
    groundAnchorDisc,
    contactShadow,
    jacketMaterial,
  };
}

export function updateRigAnimation(
  rig: PlayerRigRefs,
  speed: number,
  grounded: boolean,
  anchored: boolean,
  phaseTime: number,
  squashX: number,
  squashY: number,
  hitFlash: number,
  verticalVel = 0,
  mantling = false,
): void {
  rig.bodyTilt.scale.set(squashX, squashY, squashX);

  const runRatio = grounded ? Math.min(1, speed / 9.0) : 0;
  const idleTime = performance.now() * 0.0022;
  const breathe = Math.sin(idleTime) * 0.018;

  if (mantling) {
    // Vaulting / ledge-pull pose
    rig.torsoGroup.rotation.x = 0.42;
    rig.leftShoulder.rotation.x = -2.2;
    rig.rightShoulder.rotation.x = -2.2;
    rig.leftElbow.rotation.x = -0.7;
    rig.rightElbow.rotation.x = -0.7;
    rig.leftHip.rotation.x = 0.6;
    rig.rightHip.rotation.x = 0.15;
    rig.leftKnee.rotation.x = 0.85;
    rig.rightKnee.rotation.x = 0.35;
  } else if (anchored && grounded) {
    // Wide low-center anchor brace stance
    rig.pelvis.position.y = 0.72;
    rig.torsoGroup.rotation.x = 0.32;
    rig.leftHip.rotation.x = -0.45;
    rig.rightHip.rotation.x = 0.35;
    rig.leftKnee.rotation.x = 0.62;
    rig.rightKnee.rotation.x = 0.42;
    rig.leftShoulder.rotation.x = -0.78;
    rig.rightShoulder.rotation.x = -0.78;
    rig.leftElbow.rotation.x = -0.55;
    rig.rightElbow.rotation.x = -0.55;
  } else if (!grounded) {
    // Natural athletic airborne / jump arc pose
    const rising = verticalVel > 0.5;
    rig.pelvis.position.y = 0.88;
    rig.torsoGroup.rotation.x = rising ? 0.16 : -0.06;
    rig.leftHip.rotation.x = rising ? -0.55 : -0.25;
    rig.rightHip.rotation.x = rising ? 0.25 : 0.12;
    rig.leftKnee.rotation.x = rising ? 0.78 : 0.42;
    rig.rightKnee.rotation.x = rising ? 0.3 : 0.2;
    rig.leftShoulder.rotation.x = rising ? -1.45 : -2.25;
    rig.rightShoulder.rotation.x = rising ? -0.75 : -2.1;
    rig.leftElbow.rotation.x = -0.45;
    rig.rightElbow.rotation.x = -0.45;
  } else if (runRatio > 0.08) {
    // Realistic human running/walking stride
    const stride = Math.sin(phaseTime);
    const bounce = Math.abs(Math.cos(phaseTime)) * 0.065 * runRatio;
    rig.pelvis.position.y = 0.84 + bounce;
    rig.torsoGroup.rotation.x = 0.18 * runRatio;
    rig.torsoGroup.rotation.y = -stride * 0.11 * runRatio;

    rig.leftHip.rotation.x = stride * 0.78 * runRatio;
    rig.rightHip.rotation.x = -stride * 0.78 * runRatio;
    rig.leftKnee.rotation.x = Math.max(0.05, -stride * 0.88 * runRatio + 0.18);
    rig.rightKnee.rotation.x = Math.max(0.05, stride * 0.88 * runRatio + 0.18);

    rig.leftShoulder.rotation.x = -stride * 0.82 * runRatio;
    rig.rightShoulder.rotation.x = stride * 0.82 * runRatio;
    rig.leftElbow.rotation.x = -0.45 - Math.max(0, stride) * 0.55 * runRatio;
    rig.rightElbow.rotation.x = -0.45 - Math.max(0, -stride) * 0.55 * runRatio;
  } else {
    // Relaxed natural idle breathing stance
    rig.pelvis.position.y = 0.86 + breathe * 0.35;
    rig.torsoGroup.rotation.x = 0.03 + breathe * 0.5;
    rig.torsoGroup.rotation.y = 0;
    rig.leftHip.rotation.x = 0.02;
    rig.rightHip.rotation.x = -0.02;
    rig.leftKnee.rotation.x = 0.06;
    rig.rightKnee.rotation.x = 0.06;
    rig.leftShoulder.rotation.x = Math.sin(idleTime * 0.8) * 0.04;
    rig.rightShoulder.rotation.x = -Math.sin(idleTime * 0.8) * 0.04;
    rig.leftElbow.rotation.x = -0.22;
    rig.rightElbow.rotation.x = -0.22;
    rig.headGroup.rotation.y = Math.sin(idleTime * 0.5) * 0.09;
  }

  // Anchor visual indicator
  rig.groundAnchorDisc.visible = anchored && grounded;
  const ringMat = rig.anchorRing.material as THREE.MeshStandardMaterial;
  if (anchored) {
    ringMat.emissive.setHex(0x38bdf8);
    ringMat.emissiveIntensity = 1.6;
  } else {
    ringMat.emissive.setHex(0x000000);
    ringMat.emissiveIntensity = 0;
  }

  // Impact flash
  if (hitFlash > 0) {
    rig.jacketMaterial.emissive.setHex(0xffffff);
    rig.jacketMaterial.emissiveIntensity = hitFlash * 1.4;
  } else {
    rig.jacketMaterial.emissive.setHex(0x000000);
    rig.jacketMaterial.emissiveIntensity = 0;
  }
}
