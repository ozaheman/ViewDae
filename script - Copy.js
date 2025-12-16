import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SAOPass } from 'three/addons/postprocessing/SAOPass.js';
import Stats from 'three/addons/libs/stats.module.js';
// --- GLOBAL VARIABLES ---
let scene, camera, renderer, pointerLockControls, orbitControls, composer, saoPass;
let planCamera, planRenderer, cameraHelper,topViewCamera;
let stats, clock = new THREE.Clock();
let loadedModel = null, gridHelper, pmremGenerator, directionalLight, sunHelper;
let isOrbitMode = false, isDay = true, isDraggingCamera = false, isTopView = false;
let moveSpeed = 10.0, moveForward = false, moveBackward = false, moveLeft = false, moveRight = false;
const velocity = new THREE.Vector3(), direction = new THREE.Vector3();
const originalMaterials = new Map(), originalMaterialStates = new Map();
let measureModeActive = false, measurePoints = [], tempLine, measureObjects = [], snapIndicator;
let snapSettings = { vertex: false, edge: false, midpoint: false, parallel: false };
let userLights = [], isClayMode = false, areMaterialsSimplified = false;
let clippingPlane, planeHelper;
const joystick = {
    left: { active: false, id: -1, pos: new THREE.Vector2(), center: new THREE.Vector2(), thumb: document.querySelector('#joystick-left .joystick-thumb'), last: new THREE.Vector2() },
    right: { active: false, id: -1, pos: new THREE.Vector2(), center: new THREE.Vector2(), thumb: document.querySelector('#joystick-right .joystick-thumb') }
};

// --- FUNCTION DEFINITIONS ---
init();
function init() {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 1.6, 10);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
      renderer.localClippingEnabled = true; // For sectioning
   // renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    document.body.appendChild(renderer.domElement);
    
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    saoPass = new SAOPass(scene, camera, false, true);
    saoPass.params.saoIntensity = 0.02; saoPass.params.saoKernelRadius = 8;
    saoPass.enabled = false;
    composer.addPass(saoPass);
  stats = new Stats();
    stats.dom.style.display = 'none';
    document.body.appendChild(stats.dom);
    pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    
    // Plan View Setup
    const planViewContainer = document.getElementById('plan-view-container');
    planRenderer = new THREE.WebGLRenderer({ antialias: true });
    planRenderer.setSize(planViewContainer.clientWidth, planViewContainer.clientHeight);
    planViewContainer.appendChild(planRenderer.domElement);
    const aspect = planViewContainer.clientWidth / planViewContainer.clientHeight;
    planCamera = new THREE.OrthographicCamera(-15 * aspect, 15 * aspect, 15, -15, 1, 1000);
    planCamera.position.set(0, 50, 0);
    planCamera.lookAt(0, 0, 0);
    
    cameraHelper = new THREE.CameraHelper(camera);
    scene.add(cameraHelper);

    snapIndicator = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.8 }));
    snapIndicator.visible = false;
    scene.add(snapIndicator);

    gridHelper = new THREE.GridHelper(100, 100);
    scene.add(gridHelper);
clippingPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 5);
    planeHelper = new THREE.PlaneHelper(clippingPlane, 20, 0xff0000);
    planeHelper.visible = false;
    scene.add(planeHelper);

    pointerLockControls = new PointerLockControls(camera, renderer.domElement);
    scene.add(pointerLockControls.getObject());
    orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.enabled = false;
    
    updateLighting();
    setupEventListeners();
    loadSampleModel();
    updateUI();
    animate();
}

function setupEventListeners() {
    window.addEventListener('resize', onWindowResize);
    document.body.addEventListener('pointerdown', onPointerDown, false);
    document.body.addEventListener('pointermove', onPointerMove, false);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    
    document.getElementById('instructions').addEventListener('click', () => { if (!isOrbitMode) pointerLockControls.lock(); });
    pointerLockControls.addEventListener('lock', () => { updateUI(); });
    pointerLockControls.addEventListener('unlock', () => { updateUI(); });

    document.getElementById('panel-toggle').addEventListener('click', togglePanel);
    document.getElementById('panel-position-btn').addEventListener('click', togglePanelPosition);
    document.getElementById('stats-toggle').addEventListener('change', e => stats.dom.style.display = e.target.checked ? 'block' : 'none');

    // File & Display
    document.getElementById('model-input').addEventListener('change', onFileSelected);
    document.getElementById('hdr-input').addEventListener('change', onHdrSelected);
    document.getElementById('display-mode-select').addEventListener('change', e => setDisplayMode(e.target.value));
 document.getElementById('optimize-btn').addEventListener('click', toggleSimplifyMaterials);

    // Navigation
    document.getElementById('toggle-view-btn').addEventListener('click', toggleViewMode);
    document.getElementById('top-view-btn').addEventListener('click', toggleTopView);
    document.getElementById('camera-lens-select').addEventListener('change', e => setCameraLens(parseFloat(e.target.value)));
    document.getElementById('cam-raise-btn').addEventListener('click', () => adjustCameraHeight(0.2));
    document.getElementById('cam-lower-btn').addEventListener('click', () => adjustCameraHeight(-0.2));
    document.getElementById('speed-slider').addEventListener('input', e => moveSpeed = parseFloat(e.target.value));
    document.getElementById('zoom-extents-btn').addEventListener('click', zoomToFit);
    document.getElementById('measure-btn').addEventListener('click', toggleMeasureMode);
     document.getElementById('clear-measure-btn').addEventListener('click', clearMeasurements);
     document.querySelectorAll('.snap-cb').forEach(cb => { cb.addEventListener('change', (e) => { snapSettings[e.target.id.replace('snap-', '')] = e.target.checked; }); });
 document.getElementById('grid-toggle').addEventListener('change', e => gridHelper.visible = e.target.checked);
    
  
    document.getElementById('sun-helper-toggle').addEventListener('change', e => sunHelper.visible = e.target.checked);
   
    document.getElementById('sao-toggle').addEventListener('change', e => saoPass.enabled = e.target.checked);
    
   
     // Sectioning
    document.getElementById('section-toggle').addEventListener('change', e => toggleSectioning(e.target.checked));
    document.getElementById('section-height-slider').addEventListener('input', e => updateClippingPlane());
    document.getElementById('section-angle-slider').addEventListener('input', e => updateClippingPlane());

    // Lighting
      document.getElementById('toggle-light-btn').addEventListener('click', toggleDayNight);
    
      document.getElementById('add-light-btn').addEventListener('click', addLight);
    document.getElementById('clear-lights-btn').addEventListener('click', clearCustomLights);

    // Overrides
    document.getElementById('shadow-toggle').addEventListener('change', e => renderer.shadowMap.enabled = e.target.checked);
    document.getElementById('transparency-toggle').addEventListener('change', e => applyMaterialOverride('transparent', e.target.checked));
    document.getElementById('reflection-toggle').addEventListener('change', e => applyMaterialOverride('reflective', e.target.checked));
    document.getElementById('clay-render-toggle').addEventListener('change', e => toggleClayMode(e.target.checked));
    document.getElementById('refraction-toggle').addEventListener('change', e => applyMaterialOverride('refractive', e.target.checked));
    
    const planViewContainer = document.getElementById('plan-view-container');
    planViewContainer.addEventListener('pointerdown', onPlanViewPointerDown);
    window.addEventListener('pointermove', onPlanViewPointerMove);
    window.addEventListener('pointerup', () => isDraggingCamera = false);
    setupTouchControls();
}

function loadSampleModel() {
    const geometry = new THREE.TorusKnotGeometry(1.5, 0.4, 100, 16);
    const material = new THREE.MeshStandardMaterial({ color: 0x00ff88, roughness: 0.1, metalness: 0.6 });
    const sampleMesh = new THREE.Mesh(geometry, material);
    sampleMesh.name = "Sample_TorusKnot";
    sampleMesh.position.set(0, 2.5, 0);
    setModel(sampleMesh);
}

// ... (onFileSelected, onHdrSelected, setModel, populateObjectList, applyMaterialOverride functions are unchanged)
// ... (All other functions from previous file go here, unchanged)
function onFileSelected(event) {
    const file = event.target.files[0];
    if (!file) return;
    const loadingIndicator = document.getElementById('loading-indicator');
    loadingIndicator.style.display = 'block';
    loadingIndicator.textContent = 'Loading... 0%';
    const objectURL = URL.createObjectURL(file);
    const extension = file.name.split('.').pop().toLowerCase();
    let loader;
    if (extension === 'dae') loader = new ColladaLoader();
    else if (extension === 'fbx') loader = new FBXLoader();
    else if (extension === 'obj') loader = new OBJLoader();
    else { alert('Unsupported file format!'); loadingIndicator.style.display = 'none'; return; }
    loader.load(objectURL, 
        (result) => {
            loadingIndicator.textContent = 'Preparing Scene...';
            const model = result.scene || result;
            URL.revokeObjectURL(objectURL);
            setTimeout(() => { setModel(model); loadingIndicator.style.display = 'none'; }, 50);
        },
        (xhr) => { if (xhr.lengthComputable) loadingIndicator.textContent = `Loading... ${Math.round((xhr.loaded / xhr.total) * 100)}%`; },
        (error) => { console.error(error); alert('Failed to load model.'); loadingIndicator.style.display = 'none'; }
    );
}

function onHdrSelected(event) {
    const file = event.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    new RGBELoader().load(url, (texture) => {
        const envMap = pmremGenerator.fromEquirectangular(texture).texture;
        scene.environment = envMap;
        texture.dispose();
        URL.revokeObjectURL(url);
    });
}

function setModel(model) {
    if (loadedModel) scene.remove(loadedModel);
    originalMaterials.clear();
    isClayMode = false; areMaterialsSimplified = false; // Reset states
    document.getElementById('clay-render-toggle').checked = false;
    document.getElementById('optimize-btn').textContent = "Simplify Materials";
    
    loadedModel = model;
    loadedModel.traverse(node => {
        if (node.isMesh) {
            node.castShadow = true; node.receiveShadow = true;
             const materials = Array.isArray(node.material) ? node.material : [node.material];
            materials.forEach(mat => originalMaterials.set(mat, mat.clone()));
            if(node.material){
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                materials.forEach(mat => {
                   if (!originalMaterialStates.has(mat.uuid)) {
                       originalMaterialStates.set(mat.uuid, {
                           transparent: mat.transparent, opacity: mat.opacity, metalness: mat.metalness,
                           roughness: mat.roughness, transmission: mat.transmission || 0, ior: mat.ior || 1.5
                       });
                   }
                });
            }
        }
    });
    scene.add(loadedModel);
    populateObjectList(loadedModel);
    setDisplayMode(document.getElementById('display-mode-select').value);
    zoomToFit();
}
function setDisplayMode(mode) {
    const isRealistic = mode === 'realistic';
    document.getElementById('advanced-rendering-section').style.display = isRealistic ? 'block' : 'none';
    const wireframe = mode === 'wireframe';
    
    loadedModel?.traverse(node => {
        if (node.isMesh && originalMaterials.has(node.material)) {
            const originalMat = originalMaterials.get(node.material);
            if(originalMat) node.material.wireframe = originalMat.wireframe || wireframe;
        }
    });
}
function populateObjectList(model) {
    const container = document.getElementById('object-list-container');
    container.innerHTML = '';
    model.traverse(node => {
        if (node.isMesh && node.geometry.attributes.position) {
            const item = document.createElement('div'); item.className = 'object-item';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox'; checkbox.checked = node.visible;
            checkbox.onchange = () => node.visible = checkbox.checked;
            const label = document.createElement('label');
            label.textContent = node.name || `Mesh (${node.uuid.slice(-6)})`;
            label.onclick = () => checkbox.click();
            item.appendChild(checkbox); item.appendChild(label);
            container.appendChild(item);
        }
    });
}
function toggleClayMode(enabled) {
    isClayMode = enabled;
    if (!loadedModel) return;
    const clayMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.1 });
    loadedModel.traverse(node => {
        if (node.isMesh) {
            if (enabled) {
                const originalMat = originalMaterials.get(node.material) || node.material;
                // Keep transparent materials as they are
                if (originalMat.transparent || (originalMat.transmission && originalMat.transmission > 0)) {
                    return;
                }
                node.material = clayMaterial;
            } else {
                node.material = originalMaterials.get(node.material) || node.material; // Restore
            }
        }
    });
}
function toggleSimplifyMaterials() {
    areMaterialsSimplified = !areMaterialsSimplified;
    document.getElementById('optimize-btn').textContent = areMaterialsSimplified ? "Restore Materials" : "Simplify Materials";

    if (!loadedModel) return;

    loadedModel.traverse(node => {
        if (node.isMesh) {
            if (areMaterialsSimplified) {
                const originalMat = originalMaterials.get(node.material) || node.material;
                const simplifiedMat = new THREE.MeshBasicMaterial();
                if (originalMat.map) simplifiedMat.map = originalMat.map; // Keep texture
                else simplifiedMat.color.copy(originalMat.color || new THREE.Color(0xffffff));
                node.material = simplifiedMat;
            } else {
                node.material = originalMaterials.get(node.material) || node.material; // Restore
            }
        }
    });
}
function applyMaterialOverride(type, enabled) {
    if (!loadedModel) return;
    document.querySelectorAll(`#${type}-toggle`).forEach(el => el.checked = enabled);
    if(type === 'reflective' && enabled) applyMaterialOverride('refractive', false);
    if(type === 'refractive' && enabled) applyMaterialOverride('reflective', false);

    loadedModel.traverse(node => {
        if (node.isMesh && node.material) {
            const materials = Array.isArray(node.material) ? node.material : [node.material];
            materials.forEach(mat => {
                const originalState = originalMaterialStates.get(mat.uuid);
                if (!originalState) return;
                if (enabled) {
                    switch(type) {
                        case 'transparent': mat.transparent = true; mat.opacity = 0.5; break;
                        case 'reflective': mat.metalness = 1.0; mat.roughness = 0.1; mat.transmission = 0; break;
                        case 'refractive': mat.transmission = 1.0; mat.ior = 1.5; mat.roughness = 0; mat.metalness = 0; break;
                    }
                } else {
                   switch(type) {
                        case 'transparent': mat.transparent = originalState.transparent; mat.opacity = originalState.opacity; break;
                        case 'reflective': mat.metalness = originalState.metalness; mat.roughness = originalState.roughness; break;
                        case 'refractive': mat.transmission = originalState.transmission; mat.ior = originalState.ior; break;
                   }
                }
                mat.needsUpdate = true;
            });
        }
    });
}

function toggleTopView() {
    isTopView = !isTopView;
    document.getElementById('top-view-btn').classList.toggle('active', isTopView);

    if (isTopView) {
        if (isOrbitMode === false) toggleViewMode(); // Must be in orbit mode for top view

        const boundingBox = new THREE.Box3().setFromObject(scene);
        const center = boundingBox.getCenter(new THREE.Vector3());
        const size = boundingBox.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.z);
        
        if (!topViewCamera) topViewCamera = new THREE.OrthographicCamera();
        topViewCamera.left = -maxDim / 1.5;
        topViewCamera.right = maxDim / 1.5;
        topViewCamera.top = maxDim / 1.5;
        topViewCamera.bottom = -maxDim / 1.5;
        topViewCamera.near = 0.1;
        topViewCamera.far = 1000;
        topViewCamera.position.set(center.x, center.y + maxDim, center.z);
        topViewCamera.lookAt(center);
        topViewCamera.updateProjectionMatrix();
        
        orbitControls.object = topViewCamera;
        orbitControls.enableRotate = false; // Pan and zoom only in top view
    } else {
        orbitControls.object = camera;
        orbitControls.enableRotate = true;
    }
    orbitControls.update();
}
// --- TOOLS (Sectioning, Lighting, Measurement) ---

function toggleSectioning(enabled) {
    planeHelper.visible = enabled;
    renderer.clippingPlanes = enabled ? [clippingPlane] : [];
}

function updateClippingPlane() {
    const height = parseFloat(document.getElementById('section-height-slider').value);
    const angle = parseFloat(document.getElementById('section-angle-slider').value);
    clippingPlane.constant = height;
    const rotMatrix = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(angle));
    clippingPlane.normal.set(0, -1, 0).applyMatrix4(rotMatrix);
}
function addLight() {
    const lightType = document.getElementById('light-type-select').value;
    let light, helper;
    const lightPos = camera.position.clone().add(new THREE.Vector3(0, 2, 0));

    switch (lightType) {
        case 'point':
            light = new THREE.PointLight(0xffffff, 50, 100);
            helper = new THREE.PointLightHelper(light, 0.5);
            break;
        case 'directional':
            light = new THREE.DirectionalLight(0xffffff, 2);
            helper = new THREE.DirectionalLightHelper(light, 1);
            break;
        case 'ambient':
            light = new THREE.AmbientLight(0xffffff, 0.2);
            break;
    }
    if(light.position) light.position.copy(lightPos);
    scene.add(light);
    if(helper) scene.add(helper);
    userLights.push({light, helper});
}
function setCameraLens(fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
    cameraHelper.update();
}

function adjustCameraHeight(amount) {
    if (isOrbitMode) {
        // In orbit mode, dolly instead
        orbitControls.dollyIn(1.0 - amount);
    } else {
        camera.position.y += amount;
    }
    orbitControls.update();
}

function clearCustomLights() {
    userLights.forEach(({light, helper}) => {
        scene.remove(light);
        if (helper) scene.remove(helper);
    });
    userLights = [];
}
function setupTouchControls() {
    const leftZone = document.getElementById('joystick-left');
    const rightZone = document.getElementById('joystick-right');
    
    window.addEventListener('touchstart', (e) => {
        for(const touch of e.changedTouches) {
            const x = touch.clientX; const y = touch.clientY;
            if (!joystick.left.active && x < window.innerWidth / 2) {
                Object.assign(joystick.left, { active: true, id: touch.identifier, center: new THREE.Vector2(x,y), pos: new THREE.Vector2(x,y), last: new THREE.Vector2(x,y) });
                leftZone.style.left = `${x-60}px`; leftZone.style.top = `${y-60}px`;
            } else if (!joystick.right.active && x >= window.innerWidth / 2) {
                Object.assign(joystick.right, { active: true, id: touch.identifier, center: new THREE.Vector2(x,y), pos: new THREE.Vector2(x,y) });
                rightZone.style.left = `${x-60}px`; rightZone.style.top = `${y-60}px`;
            }
        }
    });

    window.addEventListener('touchmove', (e) => {
        e.preventDefault();
        for(const touch of e.touches) {
            if(touch.identifier === joystick.left.id) joystick.left.pos.set(touch.clientX, touch.clientY);
            else if(touch.identifier === joystick.right.id) joystick.right.pos.set(touch.clientX, touch.clientY);
        }
    }, { passive: false });

    window.addEventListener('touchend', (e) => {
        for(const touch of e.changedTouches) {
            if(touch.identifier === joystick.left.id) {
                joystick.left.active = false; joystick.left.thumb.style.transform = `translate(0px, 0px)`;
            } else if(touch.identifier === joystick.right.id) {
                joystick.right.active = false; joystick.right.thumb.style.transform = `translate(0px, 0px)`;
                moveForward = moveBackward = moveLeft = moveRight = false; currentMoveSpeed = 0;
            }
        }
    });
}

function updateJoysticks() {
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    if(joystick.left.active) {
        const vec = joystick.left.pos.clone().sub(joystick.left.center);
        vec.clampLength(0, 60);
        joystick.left.thumb.style.transform = `translate(${vec.x}px, ${vec.y}px)`;
        const lookDelta = joystick.left.pos.clone().sub(joystick.left.last);
        euler.setFromQuaternion(camera.quaternion);
        euler.y -= lookDelta.x * 0.002; euler.x -= lookDelta.y * 0.002;
        euler.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, euler.x));
        camera.quaternion.setFromEuler(euler);
        joystick.left.last.copy(joystick.left.pos);
    }
    if(joystick.right.active) {
        const vec = joystick.right.pos.clone().sub(joystick.right.center);
        vec.clampLength(0, 60);
        joystick.right.thumb.style.transform = `translate(${vec.x}px, ${vec.y}px)`;
        const speedFactor = vec.length() / 60.0;
        currentMoveSpeed = moveSpeed * speedFactor;
        const angle = vec.angle();
        if(speedFactor > 0.1) {
            moveForward = Math.sin(angle) < -0.3; moveBackward = Math.sin(angle) > 0.3;
            moveRight = Math.cos(angle) > 0.3; moveLeft = Math.cos(angle) < -0.3;
        } else {
            moveForward = moveBackward = moveLeft = moveRight = false;
        }
    }
}

function updateLighting() {
    scene.children.filter(obj => obj.isLight || obj.isLightHelper).forEach(child => scene.remove(child));
    const config = isDay ? { amb: 0x666666, hemi: 0xffffff, sun: 0xffffff, sunIntensity: 2.5 } : { amb: 0x111122, hemi: 0x080820, sun: 0x444466, sunIntensity: 0.8 };
    scene.add(new THREE.AmbientLight(config.amb));
    scene.add(new THREE.HemisphereLight(config.hemi, 0x444444, 1));
    directionalLight = new THREE.DirectionalLight(config.sun, config.sunIntensity);
    directionalLight.position.set(5, 10, 7.5);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.set(2048, 2048);
    scene.add(directionalLight);
    sunHelper = new THREE.DirectionalLightHelper(directionalLight, 1);
    sunHelper.visible = document.getElementById('sun-helper-toggle').checked;
    scene.add(sunHelper);
}

function updateUI() {
    const instructions = document.getElementById('instructions');
    const joysticks = document.querySelectorAll('.joystick-zone');
    const isTouch = 'ontouchstart' in window;
    document.getElementById('toggle-view-btn').textContent = isOrbitMode ? 'Switch to Walk' : 'Switch to Orbit';
    document.getElementById('toggle-light-btn').textContent = isDay ? 'Night Mode' : 'Day Mode';
    joysticks.forEach(j => j.style.display = (isTouch && !isOrbitMode) ? 'block' : 'none');
    instructions.style.display = (!isOrbitMode && !pointerLockControls.isLocked) ? 'block' : 'none';
}

function updateMovement(delta) {
    velocity.x -= velocity.x * 10.0 * delta; velocity.z -= velocity.z * 10.0 * delta;
    direction.z = Number(moveForward) - Number(moveBackward); direction.x = Number(moveRight) - Number(moveLeft);
    direction.normalize();
    const effectiveSpeed = currentMoveSpeed > 0 ? currentMoveSpeed : moveSpeed;
    if (moveForward || moveBackward) velocity.z -= direction.z * effectiveSpeed * delta;
    if (moveLeft || moveRight) velocity.x -= direction.x * effectiveSpeed * delta;
    pointerLockControls.moveRight(-velocity.x * delta); pointerLockControls.moveForward(-velocity.z * delta);
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    const planViewContainer = document.getElementById('plan-view-container');
    planRenderer.setSize(planViewContainer.clientWidth, planViewContainer.clientHeight);
    const aspect = planViewContainer.clientWidth / planViewContainer.clientHeight;
    planCamera.left = -15 * aspect; planCamera.right = 15 * aspect;
    planCamera.updateProjectionMatrix();
}

function onKeyDown(e) { switch(e.code) { case 'KeyW': moveForward = true; break; case 'KeyA': moveLeft = true; break; case 'KeyS': moveBackward = true; break; case 'KeyD': moveRight = true; break; }};
function onKeyUp(e) { switch(e.code) { case 'KeyW': moveForward = false; break; case 'KeyA': moveLeft = false; break; case 'KeyS': moveBackward = false; break; case 'KeyD': moveRight = false; break; }};

function zoomToFit() {
    if (!loadedModel) return;
    const box = new THREE.Box3().setFromObject(loadedModel);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxSize = Math.max(size.x, size.y, size.z);
    const fitHeightDistance = maxSize / (2 * Math.tan(Math.PI * camera.fov / 360));
    const fitWidthDistance = fitHeightDistance / camera.aspect;
    const distance = 1.2 * Math.max(fitHeightDistance, fitWidthDistance);
    const direction = new THREE.Vector3(0, 0, 1);
    if(isOrbitMode) {
         direction.applyQuaternion(camera.quaternion);
         orbitControls.target.copy(center);
         camera.position.copy(center).addScaledVector(direction, distance);
         orbitControls.update();
    } else {
         camera.position.set(center.x, center.y + Math.max(size.y / 2, 1.6), center.z + distance);
         camera.lookAt(center);
    }
}

function toggleViewMode() {
    isOrbitMode = !isOrbitMode;
    orbitControls.enabled = isOrbitMode && !measureModeActive;
    if (isOrbitMode && pointerLockControls.isLocked) pointerLockControls.unlock();
    updateUI();
}

function toggleDayNight() { isDay = !isDay; updateLighting(); updateUI(); }
function togglePanel() { document.getElementById('control-panel').classList.toggle('collapsed'); }
function togglePanelPosition() {
    const panel = document.getElementById('control-panel');
    const btn = document.getElementById('panel-position-btn');
    const arrow = document.getElementById('panel-arrow');
    if(panel.classList.contains('left-panel')){
        panel.classList.replace('left-panel', 'right-panel');
        btn.textContent = 'Move to Left'; arrow.textContent = '>';
    } else {
        panel.classList.replace('right-panel', 'left-panel');
        btn.textContent = 'Move to Right'; arrow.textContent = '<';
    }
}

function clearMeasurements() {
    measureObjects.forEach(obj => {
        if(obj.parent) obj.parent.remove(obj); if(obj.element) obj.element.remove();
    });
    measureObjects = []; if(tempLine) scene.remove(tempLine);
    tempLine = null; measurePoints = [];
}

function toggleMeasureMode() {
    measureModeActive = !measureModeActive;
    const btn = document.getElementById('measure-btn');
    btn.classList.toggle('active', measureModeActive);
    btn.textContent = measureModeActive ? "Active" : "Activate";
    orbitControls.enabled = !measureModeActive && isOrbitMode;
}

function getIntersection(event) {
    const pointer = new THREE.Vector2((event.clientX / window.innerWidth) * 2 - 1, - (event.clientY / window.innerHeight) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    const intersects = raycaster.intersectObjects(scene.children, true);
    return intersects.length > 0 ? intersects[0] : null;
}

function getSnappedPoint(intersect) {
    if (!intersect) return null;
    const point = intersect.point;
    const face = intersect.face;
    const object = intersect.object;
    if (!face || !object.geometry || !object.geometry.attributes.position) return point;
    const geometry = object.geometry;
    const vertices = geometry.attributes.position;
    const vA = new THREE.Vector3().fromBufferAttribute(vertices, face.a).applyMatrix4(object.matrixWorld);
    const vB = new THREE.Vector3().fromBufferAttribute(vertices, face.b).applyMatrix4(object.matrixWorld);
    const vC = new THREE.Vector3().fromBufferAttribute(vertices, face.c).applyMatrix4(object.matrixWorld);

    if (snapSettings.parallel && measurePoints.length === 1) {
        const p1 = measurePoints[0]; const p2 = point.clone();
        const d = p1.clone().sub(p2);
        if (Math.abs(d.x) < Math.abs(d.y) && Math.abs(d.x) < Math.abs(d.z)) p2.x = p1.x;
        else if (Math.abs(d.y) < Math.abs(d.z)) p2.y = p1.y;
        else p2.z = p1.z;
        return p2;
    }
    if (snapSettings.vertex) {
        const points = [vA, vB, vC];
        points.sort((a,b) => a.distanceToSquared(point) - b.distanceToSquared(point));
        return points[0];
    }
    if (snapSettings.edge || snapSettings.midpoint) {
        const lines = [[vA,vB], [vB,vC], [vC,vA]];
        const tempLine = new THREE.Line3();
        const tempPoint = new THREE.Vector3();
        let closestPoint = null; let minDistanceSq = Infinity; let closestEdge = null;
        for(const line of lines){
            tempLine.set(line[0], line[1]);
            tempLine.closestPointToPoint(point, true, tempPoint);
            const distSq = tempPoint.distanceToSquared(point);
            if(distSq < minDistanceSq) {
                minDistanceSq = distSq; closestPoint = tempPoint.clone(); closestEdge = line;
            }
        }
        if (snapSettings.midpoint && closestEdge) {
            return new THREE.Vector3().addVectors(closestEdge[0], closestEdge[1]).multiplyScalar(0.5);
        }
        return closestPoint;
    }
    return point;
}

function onPlanViewPointerDown(event) {
    isDraggingCamera = true;
    event.stopPropagation();
    onPlanViewPointerMove(event);
}

function onPlanViewPointerMove(event) {
    if (!isDraggingCamera) return;
    const planViewContainer = document.getElementById('plan-view-container');
    const rect = planViewContainer.getBoundingClientRect();
    const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, planCamera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const intersectPoint = new THREE.Vector3();
    raycaster.ray.intersectPlane(plane, intersectPoint);
    if(intersectPoint) { camera.position.x = intersectPoint.x; camera.position.z = intersectPoint.z; cameraHelper.update(); }
}

function onPointerDown(event) {
    if (isDraggingCamera) return;
    const panel = document.getElementById('control-panel');
    if (!measureModeActive || (panel && panel.contains(event.target)) || event.pointerType === 'touch') return;
    const intersect = getIntersection(event);
    const point = getSnappedPoint(intersect); if (!point) return;
    measurePoints.push(point);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshBasicMaterial({color: 0xff0000}));
    marker.position.copy(point); scene.add(marker); measureObjects.push(marker);
    if (measurePoints.length === 2) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(measurePoints), new THREE.LineBasicMaterial({color: 0xff0000}));
        scene.add(line); measureObjects.push(line);
        // ... (label creation logic would go here, if CSS2DRenderer is re-added)
        measurePoints = []; scene.remove(tempLine); tempLine = null;
    }
}

function onPointerMove(event) {
    if (isDraggingCamera || !measureModeActive) { snapIndicator.visible = false; return; }
    
    if (measurePoints.length === 1) {
        const intersect = getIntersection(event);
        const snappedPoint = getSnappedPoint(intersect);
        if (snappedPoint) {
            snapIndicator.position.copy(snappedPoint);
            snapIndicator.visible = true;
            if (tempLine) scene.remove(tempLine);
            tempLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([measurePoints[0], snappedPoint]), new THREE.LineBasicMaterial({color: 0xff0000, transparent: true, opacity: 0.6}));
            scene.add(tempLine);
        } else {
            snapIndicator.visible = false;
        }
    } else {
        snapIndicator.visible = false;
    }
}

function animate() {
    requestAnimationFrame(animate);
     stats.begin();
    const delta = clock.getDelta();
     const activeCamera = isTopView ? topViewCamera : camera;
    if (isOrbitMode) {
       // if (orbitControls.enabled) orbitControls.update();
    } else {
        if ('ontouchstart' in window) updateJoysticks();
        if (pointerLockControls.isLocked === true || joystick.right.active) {
            updateMovement(delta);
        }
    }
    cameraHelper.update();// Render main view
    if (document.getElementById('display-mode-select').value === 'realistic') {
        composer.render();
    } else {
        renderer.render(scene, activeCamera);
    }
    
    // Render plan view
    planRenderer.render(scene, planCamera);
    stats.end();
}

// --- SCRIPT START ---
init();