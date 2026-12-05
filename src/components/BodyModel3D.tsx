import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  RotateCcw,
  Save,
  Trash2,
  Eye,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import {
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  BodyModelId,
  BodyViewOrientation,
} from '../types/clinic';
import {
  ANATOMICAL_REGION_MAP,
  ANATOMICAL_REGIONS,
  BODY_MODEL_OPTIONS,
  getRegionLabel,
} from '../data/bodyModels';
import { useI18n } from '../i18n/I18nContext';

interface BodyModel3DProps {
  modelId: BodyModelId;
  patientId: string;
  sessionId?: string;
  annotationType?: 'initial' | 'session';
  painScore?: number;
  existingAnnotations: BodyAnnotationRecord[];
  onSaveAnnotation: (input: {
    patientId: string;
    sessionId?: string;
    annotationType?: 'initial' | 'session';
    painScore?: number;
    modelId: BodyModelId;
    viewOrientation: BodyViewOrientation;
    selectedAreas: BodyAnatomicalRegionId[];
    note: string;
  }) => Promise<void> | void;
  readOnly?: boolean;
  hideSaveButton?: boolean;
  controlledSelectedAreas?: BodyAnatomicalRegionId[];
  onChangeSelectedAreas?: (areas: BodyAnatomicalRegionId[]) => void;
  controlledViewOrientation?: BodyViewOrientation;
  onChangeViewOrientation?: (view: BodyViewOrientation) => void;
  controlledNote?: string;
  onChangeNote?: (note: string) => void;
}

interface RegionGeometrySpec {
  id: BodyAnatomicalRegionId;
  pos: [number, number, number];
  scale: [number, number, number];
  shape: 'sphere' | 'capsule' | 'cylinder';
  rotZ?: number;
}

const REGION_SPECS: RegionGeometrySpec[] = [
  { id: 'head_neck', pos: [0, 1.66, 0.01], scale: [0.11, 0.13, 0.11], shape: 'sphere' },
  { id: 'cervical_spine', pos: [0, 1.49, -0.055], scale: [0.055, 0.085, 0.045], shape: 'capsule' },
  { id: 'chest_thorax', pos: [0, 1.32, 0.06], scale: [0.165, 0.125, 0.095], shape: 'capsule' },
  { id: 'thoracic_spine', pos: [0, 1.28, -0.075], scale: [0.075, 0.13, 0.055], shape: 'capsule' },
  { id: 'abdomen_core', pos: [0, 1.07, 0.055], scale: [0.14, 0.12, 0.085], shape: 'capsule' },
  { id: 'lumbar_spine', pos: [0, 1.04, -0.07], scale: [0.07, 0.11, 0.055], shape: 'capsule' },
  // Anatomical Right = -X in Three.js world facing +Z; Anatomical Left = +X
  { id: 'right_shoulder', pos: [-0.22, 1.41, 0], scale: [0.068, 0.068, 0.068], shape: 'sphere' },
  { id: 'left_shoulder', pos: [0.22, 1.41, 0], scale: [0.068, 0.068, 0.068], shape: 'sphere' },
  { id: 'right_upper_arm', pos: [-0.255, 1.24, 0], scale: [0.048, 0.11, 0.048], shape: 'capsule', rotZ: 0.1 },
  { id: 'left_upper_arm', pos: [0.255, 1.24, 0], scale: [0.048, 0.11, 0.048], shape: 'capsule', rotZ: -0.1 },
  { id: 'right_elbow', pos: [-0.275, 1.09, -0.005], scale: [0.045, 0.045, 0.045], shape: 'sphere' },
  { id: 'left_elbow', pos: [0.275, 1.09, -0.005], scale: [0.045, 0.045, 0.045], shape: 'sphere' },
  { id: 'right_forearm_wrist', pos: [-0.295, 0.91, 0.02], scale: [0.04, 0.12, 0.04], shape: 'capsule', rotZ: 0.06 },
  { id: 'left_forearm_wrist', pos: [0.295, 0.91, 0.02], scale: [0.04, 0.12, 0.04], shape: 'capsule', rotZ: -0.06 },
  { id: 'right_hip_glute', pos: [-0.095, 0.89, -0.01], scale: [0.082, 0.078, 0.09], shape: 'sphere' },
  { id: 'left_hip_glute', pos: [0.095, 0.89, -0.01], scale: [0.082, 0.078, 0.09], shape: 'sphere' },
  { id: 'right_thigh', pos: [-0.105, 0.67, 0], scale: [0.068, 0.15, 0.07], shape: 'capsule' },
  { id: 'left_thigh', pos: [0.105, 0.67, 0], scale: [0.068, 0.15, 0.07], shape: 'capsule' },
  { id: 'right_knee', pos: [-0.105, 0.48, 0.01], scale: [0.056, 0.056, 0.058], shape: 'sphere' },
  { id: 'left_knee', pos: [0.105, 0.48, 0.01], scale: [0.056, 0.056, 0.058], shape: 'sphere' },
  { id: 'right_shin_calf', pos: [-0.105, 0.27, -0.005], scale: [0.052, 0.145, 0.056], shape: 'capsule' },
  { id: 'left_shin_calf', pos: [0.105, 0.27, -0.005], scale: [0.052, 0.145, 0.056], shape: 'capsule' },
  { id: 'right_ankle_foot', pos: [-0.105, 0.055, 0.04], scale: [0.048, 0.045, 0.09], shape: 'capsule' },
  { id: 'left_ankle_foot', pos: [0.105, 0.055, 0.04], scale: [0.048, 0.045, 0.09], shape: 'capsule' },
];

export function BodyModel3D({
  modelId,
  patientId,
  sessionId,
  annotationType,
  painScore,
  existingAnnotations,
  onSaveAnnotation,
  readOnly = false,
  hideSaveButton = false,
  controlledSelectedAreas,
  onChangeSelectedAreas,
  controlledViewOrientation,
  onChangeViewOrientation,
  controlledNote,
  onChangeNote,
}: BodyModel3DProps) {
  const { locale } = useI18n();
  const isAr = locale === 'ar';

  const mountRef = useRef<HTMLDivElement | null>(null);
  const [internalView, setInternalView] = useState<BodyViewOrientation>('front');
  const [internalSelected, setInternalSelected] = useState<BodyAnatomicalRegionId[]>([]);
  const [hoveredArea, setHoveredArea] = useState<BodyAnatomicalRegionId | null>(null);
  const [internalNote, setInternalNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const viewOrientation = controlledViewOrientation ?? internalView;
  const setViewOrientation = (next: BodyViewOrientation) => {
    if (onChangeViewOrientation) onChangeViewOrientation(next);
    else setInternalView(next);
  };

  const selectedAreas = controlledSelectedAreas ?? internalSelected;
  const setSelectedAreas = (
    updater:
      | BodyAnatomicalRegionId[]
      | ((prev: BodyAnatomicalRegionId[]) => BodyAnatomicalRegionId[])
  ) => {
    const resolved = typeof updater === 'function' ? updater(selectedAreasRef.current) : updater;
    if (onChangeSelectedAreas) onChangeSelectedAreas(resolved);
    else setInternalSelected(resolved);
  };

  const note = controlledNote ?? internalNote;
  const setNote = (next: string) => {
    if (onChangeNote) onChangeNote(next);
    else setInternalNote(next);
  };

  const selectedAreasRef = useRef<BodyAnatomicalRegionId[]>(selectedAreas);
  selectedAreasRef.current = selectedAreas;
  const hoveredAreaRef = useRef<BodyAnatomicalRegionId | null>(hoveredArea);
  hoveredAreaRef.current = hoveredArea;

  const sceneControlsRef = useRef<{
    setCameraView: (v: BodyViewOrientation) => void;
    refreshMaterials: () => void;
  } | null>(null);

  const modelMeta = useMemo(
    () => BODY_MODEL_OPTIONS.find((m) => m.id === modelId) ?? BODY_MODEL_OPTIONS[0],
    [modelId]
  );

  // Sync visual highlights on Three.js meshes whenever React selection/hover changes
  useEffect(() => {
    sceneControlsRef.current?.refreshMaterials();
  }, [selectedAreas, hoveredArea]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(280, container.clientWidth || 360);
    const height = Math.max(320, container.clientHeight || 400);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.setAttribute('data-testid', 'body-model-3d-canvas');

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf0f6f5);
    scene.fog = new THREE.FogExp2(0xf0f6f5, 0.035);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 1.05, 3.05);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.94, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 1.65;
    controls.maxDistance = 4.6;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.65;

    // 3-Point Clinical Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xeefaf8, 0x9ab3ae, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.45);
    keyLight.position.set(2.2, 3.8, 3.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -1.5;
    keyLight.shadow.camera.right = 1.5;
    keyLight.shadow.camera.top = 2.5;
    keyLight.shadow.camera.bottom = -0.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x75c5b4, 0.75);
    rimLight.position.set(-2.0, 2.2, -2.5);
    scene.add(rimLight);

    // Clinical Reference Plinth & Contact Shadow
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.74, 0.04, 48),
      new THREE.MeshStandardMaterial({
        color: 0xd9e6e3,
        roughness: 0.65,
        metalness: 0.08,
      })
    );
    plinth.position.set(0, -0.02, 0);
    plinth.receiveShadow = true;
    scene.add(plinth);

    const ringAccent = new THREE.Mesh(
      new THREE.TorusGeometry(0.66, 0.008, 12, 64),
      new THREE.MeshStandardMaterial({
        color: 0x168c83,
        roughness: 0.35,
        metalness: 0.4,
      })
    );
    ringAccent.rotation.x = Math.PI / 2;
    ringAccent.position.set(0, 0.005, 0);
    scene.add(ringAccent);

    // Composite Human Musculoskeletal Group
    const bodyGroup = new THREE.Group();
    const baseColor =
      modelId === 'orthopedic-rehab'
        ? 0xd6e6e3
        : modelId === 'posture-spine'
          ? 0xdde5ee
          : 0xe3ecea;

    // Spine Core Axis (particularly detailed in posture-spine mode)
    const spineMat = new THREE.MeshStandardMaterial({
      color: modelId === 'posture-spine' ? 0x168c83 : 0xa3beb9,
      roughness: 0.35,
      metalness: 0.25,
    });
    const spineCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.028, 0.65, 16),
      spineMat
    );
    spineCore.position.set(0, 1.24, -0.03);
    bodyGroup.add(spineCore);

    if (modelId === 'orthopedic-rehab') {
      const collarMat = new THREE.MeshStandardMaterial({
        color: 0x176b67,
        roughness: 0.25,
        metalness: 0.55,
      });
      const hipBar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.24, 12),
        collarMat
      );
      hipBar.rotation.z = Math.PI / 2;
      hipBar.position.set(0, 0.89, 0);
      bodyGroup.add(hipBar);
    }

    const regionMeshes: THREE.Mesh[] = [];
    const sphereGeo = new THREE.SphereGeometry(1, 24, 20);
    const capsuleGeo = new THREE.CapsuleGeometry(0.65, 0.9, 12, 20);
    const cylGeo = new THREE.CylinderGeometry(0.7, 0.65, 1.6, 20);

    for (const spec of REGION_SPECS) {
      const geo =
        spec.shape === 'sphere'
          ? sphereGeo
          : spec.shape === 'cylinder'
            ? cylGeo
            : capsuleGeo;

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: spec.shape === 'sphere' ? 0.38 : 0.68,
        metalness: spec.shape === 'sphere' ? 0.16 : 0.04,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...spec.pos);
      mesh.scale.set(...spec.scale);
      if (spec.rotZ) mesh.rotation.z = spec.rotZ;
      mesh.castShadow = !isSoftwareGl;
      mesh.receiveShadow = true;
      mesh.userData.regionId = spec.id;
      mesh.userData.baseColor = baseColor;
      bodyGroup.add(mesh);
      regionMeshes.push(mesh);
    }

    scene.add(bodyGroup);

    const applyMaterialStates = () => {
      const selSet = new Set(selectedAreasRef.current);
      const hov = hoveredAreaRef.current;
      for (const mesh of regionMeshes) {
        const id = mesh.userData.regionId as BodyAnatomicalRegionId;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (selSet.has(id)) {
          mat.color.setHex(0xe11d48); // High-contrast clinical red for annotated target
          mat.emissive.setHex(0x4c0519);
        } else if (hov === id) {
          mat.color.setHex(0x168c83);
          mat.emissive.setHex(0x0b3a36);
        } else {
          mat.color.setHex(mesh.userData.baseColor as number);
          mat.emissive.setHex(0x000000);
        }
      }
      requestRender();
    };

    // On-demand render + software WebGL afterDraw pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let targetCamPos: THREE.Vector3 | null = null;
    const targetLook = new THREE.Vector3(0, 0.94, 0);

    function afterDraw(cb: () => void) {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        if (!sync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const poll = () => {
          const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } catch {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        if (targetCamPos) {
          if (isSoftwareGl) {
            camera.position.copy(targetCamPos);
            targetCamPos = null;
          } else {
            camera.position.x = THREE.MathUtils.damp(
              camera.position.x,
              targetCamPos.x,
              10,
              0.016
            );
            camera.position.y = THREE.MathUtils.damp(
              camera.position.y,
              targetCamPos.y,
              10,
              0.016
            );
            camera.position.z = THREE.MathUtils.damp(
              camera.position.z,
              targetCamPos.z,
              10,
              0.016
            );
            if (camera.position.distanceTo(targetCamPos) < 0.02) {
              camera.position.copy(targetCamPos);
              targetCamPos = null;
            } else {
              renderDirty = true;
            }
          }
          camera.lookAt(targetLook);
        }
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    sceneControlsRef.current = {
      setCameraView: (view: BodyViewOrientation) => {
        targetCamPos = new THREE.Vector3(0, 1.05, view === 'front' ? 3.05 : -3.05);
        requestRender();
      },
      refreshMaterials: applyMaterialStates,
    };

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;
    let lastHoverTs = 0;

    const getHitRegion = (clientX: number, clientY: number): BodyAnatomicalRegionId | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(regionMeshes, false);
      if (hits.length > 0) {
        return hits[0].object.userData.regionId as BodyAnatomicalRegionId;
      }
      return null;
    };

    const handlePointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (readOnly) return;
      if (pointerDownPos) {
        const dist = Math.hypot(
          ev.clientX - pointerDownPos.x,
          ev.clientY - pointerDownPos.y
        );
        if (dist > 6) return; // orbit drag, not anatomical region click
      }
      const hit = getHitRegion(ev.clientX, ev.clientY);
      if (hit) {
        setSelectedAreas((prev) =>
          prev.includes(hit) ? prev.filter((item) => item !== hit) : [...prev, hit]
        );
      }
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const now = Date.now();
      if (now - lastHoverTs < 60) return;
      lastHoverTs = now;
      const hit = getHitRegion(ev.clientX, ev.clientY);
      if (hit !== hoveredAreaRef.current) {
        setHoveredArea(hit);
      }
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
    };

    const handleControlChange = () => {
      requestRender();
    };
    const handleControlStart = () => {
      targetCamPos = null;
    };

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(280, container.clientWidth || 360);
      const h = Math.max(320, container.clientHeight || 400);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    controls.addEventListener('change', handleControlChange);
    controls.addEventListener('start', handleControlStart);

    applyMaterialStates();
    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      controls.removeEventListener('change', handleControlChange);
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      sphereGeo.dispose();
      capsuleGeo.dispose();
      cylGeo.dispose();
      plinth.geometry.dispose();
      (plinth.material as THREE.Material).dispose();
      ringAccent.geometry.dispose();
      (ringAccent.material as THREE.Material).dispose();
      spineCore.geometry.dispose();
      spineMat.dispose();
      for (const m of regionMeshes) {
        (m.material as THREE.Material).dispose();
      }
      renderer.dispose();
      sceneControlsRef.current = null;
    };
  }, [modelId, readOnly]);

  const switchView = (v: BodyViewOrientation) => {
    setViewOrientation(v);
    sceneControlsRef.current?.setCameraView(v);
  };

  const toggleRegion = (id: BodyAnatomicalRegionId) => {
    if (readOnly) return;
    setSelectedAreas((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    if (selectedAreas.length === 0 || saving) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      await onSaveAnnotation({
        patientId,
        sessionId,
        annotationType: annotationType ?? (sessionId ? 'session' : 'initial'),
        painScore,
        modelId,
        viewOrientation,
        selectedAreas,
        note: note.trim(),
      });
      setSavedNotice(
        isAr
          ? 'تم حفظ التوثيق التشريحي بنجاح'
          : 'Anatomical annotation saved to clinical record'
      );
      setNote('');
      setSelectedAreas([]);
    } finally {
      setSaving(false);
    }
  };

  const handleRevisitAnnotation = (ann: BodyAnnotationRecord) => {
    setSelectedAreas(ann.selectedAreas);
    setViewOrientation(ann.viewOrientation);
    sceneControlsRef.current?.setCameraView(ann.viewOrientation);
  };

  const patientAnnotations = existingAnnotations.filter(
    (a) => a.patientId === patientId && (!sessionId || a.sessionId === sessionId || !a.sessionId)
  );

  return (
    <div
      className="grid grid-cols-1 gap-4 xl:grid-cols-12"
      data-testid="body-model-3d-panel"
    >
      {/* Left/Main Interactive 3D Viewport (Always dir="ltr" so anatomical left/right never flip in RTL) */}
      <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3 xl:col-span-6 dark:border-white/10 dark:bg-[#0E1B2F]/80">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#294F7F] dark:text-[#93B8E8]" />
            <span className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
              {isAr ? modelMeta.nameAr : modelMeta.nameEn}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-[#DDE4EE] bg-[#F4F6FA] p-0.5 dark:border-white/10 dark:bg-[#0D1A2D]">
              <button
                type="button"
                onClick={() => switchView('front')}
                className={`typo-btn h-7 rounded-md px-2.5 typo-label transition-colors ${
                  viewOrientation === 'front'
                    ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                }`}
              >
                {isAr ? 'أمامي' : 'Front'}
              </button>
              <button
                type="button"
                onClick={() => switchView('back')}
                className={`typo-btn h-7 rounded-md px-2.5 typo-label transition-colors ${
                  viewOrientation === 'back'
                    ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                }`}
              >
                {isAr ? 'خلفي' : 'Back'}
              </button>
            </div>
            {selectedAreas.length > 0 && !readOnly && (
              <button
                type="button"
                onClick={() => setSelectedAreas([])}
                aria-label={isAr ? 'مسح التحديد' : 'Clear selection'}
                className="typo-btn inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 typo-label text-[#52637A] hover:bg-[#F4F7FB] hover:text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{isAr ? 'مسح' : 'Clear'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Dedicated non-blurred mount for WebGL canvas; forced LTR preserves anatomical Left/Right */}
        <div
          dir="ltr"
          className="relative h-[360px] w-full overflow-hidden rounded-xl border border-[#DDE4EE] bg-[#EEF5F4] dark:border-white/12"
        >
          <div ref={mountRef} className="h-full w-full" />
          <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1.5 text-[10px] font-medium text-[#101D31]">
            <span className="shrink-0 whitespace-nowrap rounded-md border border-[#DDE4EE] bg-white/95 px-2 py-0.5 shadow-2xs">
              R · Patient Right
            </span>
            <span className="truncate whitespace-nowrap rounded-md border border-[#DDE4EE] bg-white/95 px-2 py-0.5 shadow-2xs">
              {hoveredArea
                ? getRegionLabel(hoveredArea, locale)
                : isAr
                  ? 'اسحب للتدوير • انقر للتحديد'
                  : 'Drag to orbit • Click region'}
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-md border border-[#DDE4EE] bg-white/95 px-2 py-0.5 shadow-2xs">
              L · Patient Left
            </span>
          </div>
        </div>
      </div>

      {/* Right Column: Accessible Region Selector, Note Input & Saved Clinical Annotations */}
      <div className="space-y-4 xl:col-span-6">
        <div className="rounded-xl border border-[#DDE4EE] bg-white/85 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/75">
          <div className="flex items-center justify-between gap-2">
            <h3 className="typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
              {isAr ? 'المناطق التشريحية المحددة' : 'Selected Anatomical Regions'}
            </h3>
            <span className="font-mono-data typo-label font-semibold text-[#294F7F] dark:text-[#C5D8F2]">
              {selectedAreas.length}
            </span>
          </div>

          {selectedAreas.length === 0 ? (
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {isAr
                ? 'انقر على المجسم ثلاثي الأبعاد أو اختر منطقة تشريحية أدناه لتوثيق موضع الألم أو العلاج.'
                : 'Click regions directly on the 3D body model or select from the anatomical index below.'}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {selectedAreas.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={readOnly}
                  onClick={() => toggleRegion(id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-2.5 py-1 typo-label text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
                >
                  <span>{getRegionLabel(id, locale)}</span>
                  {!readOnly && <Trash2 className="h-3 w-3" />}
                </button>
              ))}
            </div>
          )}

          {/* Bilateral Accessible Anatomical Region Index (exact 3D region parity) */}
          <div className="max-h-36 overflow-y-auto rounded-lg border border-[#DDE4EE] bg-[#F8F7F4]/90 p-2 dark:border-white/10 dark:bg-[#0B1524]/80">
            <div className="flex flex-wrap gap-1.5">
              {ANATOMICAL_REGIONS.filter(
                (r) =>
                  r.defaultFocusView === viewOrientation ||
                  r.side !== 'center' ||
                  r.id === 'head_neck'
              ).map((region) => {
                const active = selectedAreas.includes(region.id);
                return (
                  <button
                    key={region.id}
                    type="button"
                    disabled={readOnly}
                    onClick={() => toggleRegion(region.id)}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#E11D48] text-white'
                        : 'border border-[#DDE4EE] bg-white text-[#101D31] hover:border-[#294F7F] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA]'
                    }`}
                  >
                    {isAr ? region.labelAr : region.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {!readOnly && (
            <div className="space-y-2.5 pt-1">
              <label
                htmlFor="body-annotation-note"
                className="block typo-label text-[#101D31] dark:text-[#F4F6FA]"
              >
                {isAr ? 'ملاحظة التوثيق السريري' : 'Clinical Finding / Treatment Note'}
              </label>
              <textarea
                id="body-annotation-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  isAr
                    ? 'مثال: شد عضلي بالكتف الأيمن — علاج يدوي وتحفيز كهربائي'
                    : 'e.g. Right subacromial tenderness — manual mobilization + US'
                }
                className="w-full rounded-lg border border-[#DDE4EE] bg-white p-2.5 typo-body text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA]"
              />
              {!hideSaveButton && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={selectedAreas.length === 0 || saving}
                    onClick={() => void handleSave()}
                    className="typo-btn inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#168C83] px-4 typo-label text-white hover:bg-[#176B67] disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    <span>
                      {saving
                        ? isAr
                          ? 'جارٍ الحفظ...'
                          : 'Saving...'
                        : isAr
                          ? 'حفظ التوثيق التشريحي'
                          : 'Save Body Annotation'}
                    </span>
                  </button>
                  {savedNotice && (
                    <span className="inline-flex items-center gap-1 typo-helper text-[#168C83] dark:text-[#75C5B4]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{savedNotice}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Saved Annotations History */}
        {!hideSaveButton && (
          <div className="rounded-xl border border-[#DDE4EE] bg-white/85 p-4 space-y-2.5 dark:border-white/10 dark:bg-[#0E1B2F]/75">
            <h3 className="typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
              {isAr ? 'سجل المواضع الموثقة' : 'Saved Anatomical Annotations'} (
              {patientAnnotations.length})
            </h3>
            {patientAnnotations.length === 0 ? (
              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {isAr
                  ? 'لا توجد توثيقات تشريحية مسجلة بعد.'
                  : 'No anatomical body annotations recorded yet.'}
              </p>
            ) : (
              <div className="max-h-48 space-y-2 overflow-y-auto">
                {patientAnnotations.map((ann) => {
                  const isInitial = ann.annotationType === 'initial' || !ann.sessionId;
                  return (
                    <div
                      key={ann.id}
                      className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-2.5 dark:border-white/10 dark:bg-[#0B1524]/75"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              isInitial
                                ? 'bg-[#E9F5F2] text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                                : 'bg-[#F1F5FA] text-[#294F7F] dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]'
                            }`}
                          >
                            {isInitial
                              ? isAr
                                ? 'تقييم مبدئي'
                                : 'Initial Complaint'
                              : isAr
                                ? 'توثيق جلسة'
                                : 'Session'}
                          </span>
                          {ann.painScore !== undefined && (
                            <span className="font-mono-data rounded-md border border-[#DDE4EE] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#101D31] dark:border-white/10 dark:bg-[#132238] dark:text-[#F4F6FA]">
                              VAS {ann.painScore}/10
                            </span>
                          )}
                          <span className="typo-helper font-medium text-[#294F7F] dark:text-[#C5D8F2]">
                            {ann.clinicianName} •{' '}
                            <span className="font-mono-data ltr-isolate">{ann.date}</span>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRevisitAnnotation(ann)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 typo-helper text-[#294F7F] hover:bg-[#F1F5FA] dark:text-[#C5D8F2] dark:hover:bg-[#294F7F]/20"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{isAr ? 'عرض على المجسم' : 'Inspect on 3D'}</span>
                        </button>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {ann.selectedAreas.map((areaId) => (
                          <span
                            key={areaId}
                            className="rounded-md bg-[#E9F5F2] px-1.5 py-0.5 text-[11px] font-medium text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]"
                          >
                            {ANATOMICAL_REGION_MAP[areaId]
                              ? getRegionLabel(areaId, locale)
                              : areaId}
                          </span>
                        ))}
                      </div>
                      {ann.note && (
                        <p className="mt-1 typo-helper text-[#101D31] dark:text-[#F4F6FA]">
                          {ann.note}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
