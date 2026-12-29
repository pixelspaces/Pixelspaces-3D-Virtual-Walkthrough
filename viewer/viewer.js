import * as pc from './vendor/playcanvas.js';

const el = id => document.getElementById(id);
const canvas = el('scene');
const modeButtons = [...document.querySelectorAll('[data-mode]')];
const requestedProject = new URLSearchParams(location.search).get('project');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const vector = xyz => new pc.Vec3(...xyz);
const keys = new Set();
const walkHelp = document.createElement('details');
walkHelp.className = 'walk-help';
walkHelp.open = true;
walkHelp.hidden = true;
walkHelp.innerHTML = `
  <summary>Walk controls</summary>
  <dl>
    <div><dt>Move</dt><dd><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></dd></div>
    <div><dt>Look around</dt><dd>Mouse after moving</dd></div>
    <div><dt>Walk to a point</dt><dd>Click</dd></div>
    <div><dt>Fly to a point</dt><dd>Double-click</dd></div>
    <div><dt>Fast / slow</dt><dd><kbd>Shift</kbd><kbd>C</kbd></dd></div>
    <div><dt>Reset view</dt><dd><kbd>R</kbd></dd></div>
    <div><dt>Jump</dt><dd><kbd>Space</kbd></dd></div>
    <div><dt>Release cursor</dt><dd><kbd>Esc</kbd></dd></div>
  </dl>`;
el('movement').after(walkHelp);
const movement = el('movement');
movement.innerHTML = '<div id="walk-joystick" role="group" tabindex="0" aria-label="Walk joystick" aria-describedby="joystick-help"><span class="joystick-thumb" aria-hidden="true"></span></div><span id="joystick-help" class="visually-hidden">Drag to move. Drag farther to walk faster. Drag the scene with your other finger to look around. Pinch the scene with two fingers to change the field of view. Arrow keys also move.</span>';
const joystick = el('walk-joystick');
const joystickThumb = joystick.querySelector('.joystick-thumb');
const joystickInput = { x: 0, y: 0, pointer: null };
function resetJoystick() {
  const pointer = joystickInput.pointer;
  joystickInput.x = joystickInput.y = 0;
  joystickInput.pointer = null;
  joystickThumb.style.transform = '';
  joystick.classList.remove('is-dragging');
  if (pointer !== null && joystick.hasPointerCapture(pointer)) joystick.releasePointerCapture(pointer);
}

const markerStyle = document.createElement('style');
markerStyle.textContent = `
  #movement{padding:0;border:0;border-radius:50%;background:none;
    left:max(22px,env(safe-area-inset-left));bottom:max(138px,calc(env(safe-area-inset-bottom) + 110px))}
  #walk-joystick{position:relative;width:120px;height:120px;touch-action:none;user-select:none;
    -webkit-user-select:none;-webkit-tap-highlight-color:transparent;cursor:grab;border-radius:50%;
    border:1px solid #92929280;background:radial-gradient(circle,#383838b3,#202020e6);
    box-shadow:inset 0 0 0 12px #ffffff06}
  #walk-joystick:focus-visible{outline:2px solid #90baff;outline-offset:4px}
  #walk-joystick.is-dragging{cursor:grabbing;border-color:#90baff}
  .joystick-thumb{position:absolute;left:calc(50% - 23px);top:calc(50% - 23px);
    width:46px;height:46px;border-radius:50%;pointer-events:none;border:1px solid #b3b3b38c;
    background:radial-gradient(circle at 38% 30%,#777,#434343);box-shadow:0 3px 10px #0006}
  #walk-joystick.is-dragging .joystick-thumb{border-color:#90baff;background:#45668d}
  .visually-hidden{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;
    clip-path:inset(50%);white-space:nowrap}
  @media(max-width:620px){#movement{left:max(16px,env(safe-area-inset-left));bottom:max(132px,calc(env(safe-area-inset-bottom) + 116px))}}
  @media(max-height:420px) and (pointer:coarse){#movement{bottom:max(22px,env(safe-area-inset-bottom))}}
  #surface-marker{margin:0;width:80px;height:80px;border:0;background:none;box-shadow:none}
  #surface-marker::after{content:none}
  #surface-marker svg{display:block;width:100%;height:100%;overflow:visible}
  .walk-help{position:absolute;right:24px;bottom:110px;width:min(254px,calc(100vw - 48px));
    padding:0 12px;color:#eee;background:var(--panel);border:1px solid var(--line);border-radius:8px;
    font-size:12px}
  .walk-help summary{cursor:pointer;padding:9px 0;font-weight:650;color:#c5ddff}
  .walk-help dl{margin:0 0 9px}
  .walk-help dl div{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0}
  .walk-help dd{display:flex;gap:3px;margin:0;color:#d4d4d4}
  .walk-help kbd{min-width:17px;padding:0 3px;text-align:center;border:1px solid #878787;border-radius:3px}
  @media(pointer:coarse){.walk-help{display:none!important}}
  @media(max-width:620px){.walk-help{right:12px;bottom:124px}}
`;
document.head.append(markerStyle);
const surfaceMarker = el('surface-marker');
surfaceMarker.innerHTML = '<svg viewBox="0 0 80 80"><path fill="none" stroke="#90baff" stroke-width="1.8" vector-effect="non-scaling-stroke" /></svg>';
const ringPath = surfaceMarker.querySelector('path');
const status = message => {
  el('status').textContent = message || '';
  el('status').hidden = !message;
};

let app, camera, scene, project, home, bounds, collision, savedPoses, mode, pose, tour;
let yaw = 0, pitch = 0, drag, moveFrame, planZoom = 1;
let picker, pendingPick, pickBusy = false, nextPickAt = 0;
let modeFlight = false;
let walkLook = false;
let walkClickTimer;
let airborne = false, jumpVelocity = 0;
let viewRevision = 0, preparedRevision = -1, pickEpoch = 0;
let resizeView, renderQuality;

// Adjust image resolution to the device, keeping the original splat data intact.
function createRenderQuality(coarse) {
  return {
    scale: 1, elapsed: 0, frames: 0, fastWindows: 0,
    ratio(width, height, dpr) {
      const cap = coarse ? 1.3 : 1.6;
      const pixelBudget = coarse ? 1500000 : 4000000;
      return Math.min(dpr || 1, cap, Math.sqrt(pixelBudget / Math.max(1, width * height))) * this.scale;
    },
    reset() { this.elapsed = this.frames = this.fastWindows = 0; },
    sample(dt, active) {
      if (!active || !Number.isFinite(dt) || dt <= 0 || dt > .25) {
        this.reset();
        return false;
      }
      this.elapsed += dt;
      this.frames++;
      if (this.elapsed < 1) return false;
      const fps = this.frames / this.elapsed;
      this.elapsed = this.frames = 0;
      let next = this.scale;
      if (fps < 50) {
        next = Math.max(.65, this.scale * .88);
        this.fastWindows = 0;
      } else if (fps >= 57) {
        if (++this.fastWindows >= 3) {
          next = Math.min(1, this.scale * 1.07);
          this.fastWindows = 0;
        }
      } else this.fastWindows = 0;
      if (Math.abs(next - this.scale) < .001) return false;
      this.scale = next;
      return true;
    }
  };
}
// PlayCanvas shares this array with the draw material. Keep the same reference.
const splatReveal = new Float32Array([1e20, 0, 0, 1]);
const cutEdge = new Float32Array(4);
const introWave = new Float32Array(3);
// Inward-facing planes in the XZ footprint. Each row is [normalX, normalZ, offset].
const cropPlanes = new Float32Array(8 * 3);
const planHideBoxes = new Float32Array(4 * 4);
const planHideView = new Float32Array(2); // Box count and Plan-only visibility weight.
const interiorEye = new Float32Array(4); // Reference eye XYZ and floor colour reference height.
const eveningView = new Float32Array(4);
const eveningLights = new Float32Array(8);
let eveningEnabled = false;
const cropView = new Float32Array(4); // Edge count, bottom, Walk reveal, transition active.
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = t => Math.max(0, Math.min(1, t));
let walkEye = 1.55, walkFoot = walkEye + .035, walkHead = .12;
const jumpHeight = .8;
const jumpGravity = 12;
const bodyOffsets = [[0, 0], [.20, 0], [-.20, 0], [0, .20], [0, -.20]];
const pointerSpeed = 0.22;
const DEG = Math.PI / 180;

async function getJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not open ' + url);
  return response.json();
}

function projectHeadings(project) {
  // Older local exports use a generic filename and store the title separately.
  if (/^scene\.(ply|sog)$/i.test(project.scene) && project.title) {
    return [project.title, project.subtitle || ''];
  }
  const stem = project.scene.replace(/\.(ply|sog)$/i, '');
  const separator = stem.indexOf('_');
  if (separator === -1) return [stem.trim(), ''];
  return [stem.slice(0, separator).trim() || stem.trim(), stem.slice(separator + 1).trim()];
}

function assetUrl(base, filename) {
  if (typeof filename !== 'string' || !filename || /[/\\]/.test(filename) || filename === '.' || filename === '..') {
    throw new Error('Project files must be named inside their project folder.');
  }
  return base + encodeURIComponent(filename);
}

function graphics() {
  app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: false, alpha: false, preserveDrawingBuffer: false }
  });
  renderQuality = createRenderQuality(matchMedia('(pointer: coarse)').matches);
  app.scene.gsplat.enableIds = true;
  picker = new pc.Picker(app, 1, 1, true);
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  const experience = el('experience');
  const resize = resizeView = () => {
    const { clientWidth: width, clientHeight: height } = experience;
    if (!width || !height) return;
    app.graphicsDevice.maxPixelRatio = renderQuality.ratio(width, height, devicePixelRatio);
    app.resizeCanvas(width, height);
    viewRevision++;
    clearSurfaceMarker();
    if (pose && mode === 'plan') applyView();
  };
  new ResizeObserver(resize).observe(experience);
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(resize));
  camera = new pc.Entity('Camera');
  camera.addComponent('camera', { fov: 55, clearColor: new pc.Color(28 / 255, 28 / 255, 28 / 255) });
  app.root.addChild(camera);
  const material = app.scene.gsplat.material;
  const chunks = material.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
  chunks.set('gsplatModifyVS', `
    // Cut height, reveal height, edge width and intro progress.
    uniform vec4 splatReveal;
    // Particle-edge width and two drifting phases.
    uniform vec4 cutEdge;
    // Ground-plane centre and inverse distance to the footprint's corner.
    uniform vec3 introWave;
    uniform vec3 cropPlanes[8];
    uniform vec4 planHideBoxes[4];
    uniform vec2 planHideView;
    uniform vec4 cropView;
    uniform vec4 interiorEye;
    uniform vec4 eveningView; // Blend, exterior reference eye XYZ.
    uniform vec4 eveningLights[2]; // Interior light position and radius.

    float footprintDistance(vec2 point) {
      float distance = 1e6;
      for (int i = 0; i < 8; i++) {
        if (float(i) >= cropView.x) break;
        distance = min(distance, dot(cropPlanes[i], vec3(point, 1.0)));
      }
      return distance;
    }

    vec3 eveningColour(vec3 center, vec3 daylight) {
      daylight = max(daylight, vec3(0.0));
      float luminance = dot(daylight, vec3(.2126, .7152, .0722));
      vec3 fromEye = center - eveningView.yzw;
      float distanceXZ = length(fromEye.xz);
      float exterior = smoothstep(.5, 3.4, -footprintDistance(center.xz));
      float sky = smoothstep(9.0, 28.0, distanceXZ) *
                  smoothstep(-.09, .035, fromEye.y / max(distanceXZ, .1));
      float horizon = 1.0 - smoothstep(.018, .16, abs(fromEye.y / max(distanceXZ, .1) - .025));
      vec3 city = daylight * vec3(.37, .43, .62) + vec3(.015, .015, .042) * luminance;
      vec3 dusk = mix(vec3(.27, .35, .68), vec3(.72, .42, .57), horizon * .65);
      dusk *= .20 + .76 * luminance;
      vec3 outsideColour = mix(city, dusk, sky * .86);

      float warmth = 0.0;
      for (int i = 0; i < 2; i++) {
        float relativeDistance = distance(center, eveningLights[i].xyz) / eveningLights[i].w;
        warmth = max(warmth, 1.0 - smoothstep(.05, 1.0, relativeDistance));
      }
      vec3 insideColour = daylight * mix(vec3(.59, .61, .73), vec3(1.02, .83, .65), warmth);
      // Pick up the warm highlights already captured in the overhead fixtures.
      // The dark fabric and the neutral ceiling stay outside this highlight mask.
      float overhead = smoothstep(.57, 1.05, fromEye.y);
      float amber = smoothstep(.025, .26, daylight.r - daylight.b) *
                    smoothstep(.15, .55, daylight.r);
      float fixture = overhead * amber;
      float hotCore = smoothstep(.45, .85, luminance);
      vec3 glow = mix(vec3(1.0, .51, .12), vec3(1.0, .83, .53), hotCore);
      insideColour += glow * fixture * (.30 + .45 * hotCore);
      return mix(insideColour, outsideColour, exterior);
    }

    float splatNoise(vec3 center) {
      vec3 seed = fract(center * 11.71) * 41.19;
      return fract(sin(dot(seed, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
    }

    // The leading edge is kept narrow. Its noise is stable in world space.
    float edgeDistance(vec3 center) {
      float front = splatReveal.z > 0.0 ? min(splatReveal.y, splatReveal.x) : splatReveal.x;
      float ripple = sin(dot(center.xz, vec2(3.2, 1.7)) - cutEdge.z);
      return (front - center.y) / max(cutEdge.x, .001) + ripple * .085;
    }

    float particleMask(float distance, float seed) {
      float density = 1.0 - smoothstep(-.04, .48, -distance);
      return step(seed, density * .74) * (1.0 - smoothstep(.10, .45, distance));
    }

    float restoreProgress(vec3 center, float outside, float aboveCut) {
      float distance = max(outside, aboveCut);
      float spread = 1.0 - exp(-distance * .15);
      return cropView.z - (.08 + .52 * spread + .29 * splatNoise(center));
    }

    void modifySplatCenter(inout vec3 center) {}
    void modifySplatRotationScale(vec3 originalCenter, vec3 modifiedCenter,
                                  inout vec4 rotation, inout vec3 scale) {
      if (cropView.x > 0.0 && cropView.z < 1.0 && max(scale.x, max(scale.y, scale.z)) > .08) {
        float edge = footprintDistance(modifiedCenter.xz);
        float radius = max(.2, edge * .9 + .18);
        scale = mix(min(scale, vec3(radius)), scale, smoothstep(0.1, 0.98, cropView.z));
      }
      if (cutEdge.x > 0.0) {
        float distance = edgeDistance(modifiedCenter);
        if (distance > -.55 && distance < .42) {
          float seed = splatNoise(modifiedCenter);
          float size = clamp(cutEdge.x * mix(.025, .078, seed), .003, .026);
          float grain = 1.0 - smoothstep(.02, .38, distance);
          scale = mix(scale, vec3(size), grain);
        }
      }
      if (cropView.w > 0.0 && cropView.z > 0.0 && cropView.z < 1.0) {
        float outside = cropView.x > 0.0 ?
          max(-footprintDistance(modifiedCenter.xz), cropView.y - modifiedCenter.y) : 0.0;
        float aboveCut = modifiedCenter.y - splatReveal.x;
        if (outside > 0.0 || aboveCut > 0.0) {
          float progress = restoreProgress(modifiedCenter, outside, aboveCut);
          if (progress > -.045 && progress < .14) {
            float size = mix(.010, .025, splatNoise(modifiedCenter));
            scale = mix(vec3(size), scale, smoothstep(.025, .14, progress));
          }
        }
      }
    }
    void modifySplatColor(vec3 worldCenter, inout vec4 color) {
      if (planHideView.y > 0.0) {
        for (int i = 0; i < 4; i++) {
          if (float(i) >= planHideView.x) break;
          vec4 box = planHideBoxes[i];
          if (worldCenter.x >= box.x && worldCenter.z >= box.y &&
              worldCenter.x <= box.z && worldCenter.z <= box.w) {
            color.a *= 1.0 - planHideView.y;
            if (planHideView.y >= 1.0) return;
            break;
          }
        }
      }
      // A fully revealed Walk scene needs no cut, crop, edge or floor correction.
      if (cropView.z >= 1.0 && cropView.w == 0.0 && splatReveal.z == 0.0) {
        if (eveningView.x > 0.0) {
          color.rgb = mix(color.rgb, eveningColour(worldCenter, color.rgb), eveningView.x);
        }
        return;
      }
      float belowCut = splatReveal.x - worldCenter.y;
      float outside = 0.0;
      if (cropView.x > 0.0 && cropView.z < 1.0) {
        outside = max(-footprintDistance(worldCenter.xz), cropView.y - worldCenter.y);
      }
      float distance = cutEdge.x > 0.0 ? edgeDistance(worldCenter) : 2.0;
      bool restoring = cropView.w > 0.0 && (outside > 0.0 || belowCut < 0.0);
      if (restoring) {
        float progress = restoreProgress(worldCenter, outside, -belowCut);
        float fill = smoothstep(.015, .14, progress);
        float spark = smoothstep(-.045, .012, progress) * (1.0 - fill);
        color.a = max(color.a * fill, spark * .72);
        color.rgb = mix(color.rgb, vec3(.56, .73, 1.0), spark * .9);
      } else if (outside > 0.0 || (belowCut < 0.0 && (cutEdge.x == 0.0 || distance < -.5))) {
        color.a = 0.0;
        return;
      }
      #if SH_BANDS > 0
        if (cropView.x > 0.0 && cropView.z < 1.0 && outside <= 0.0) {
          float floorWeight = (1.0 - smoothstep(interiorEye.w + .15, interiorEye.w + .55, worldCenter.y))
                            * (1.0 - smoothstep(.05, .95, cropView.z));
          if (floorWeight > 0.0) {
            vec3 coefficients[SH_COEFFS];
            float shScale;
            readSHData(coefficients, shScale);
            vec3 fromEye = worldCenter - interiorEye.xyz;
            vec3 referenceDir = normalize(quatRotateInv(model_rotation, fromEye));
            vec3 referenceColour = getColor().rgb + evalSH(coefficients, referenceDir) * shScale;
            color.rgb = mix(color.rgb, referenceColour, floorWeight);
          }
        }
      #endif
      if (eveningView.x > 0.0) {
        color.rgb = mix(color.rgb, eveningColour(worldCenter, color.rgb), eveningView.x);
      }
      if (splatReveal.z > 0.0) {
        float variation = splatNoise(worldCenter);
        color.a *= smoothstep(0.0, 0.12, splatReveal.w);
        float distanceFromMiddle = length((worldCenter.xz - introWave.xy) * introWave.z);
        float radius = mix(-0.06, 1.14, smoothstep(0.14, 0.88, splatReveal.w));
        float offset = distanceFromMiddle - radius + (variation - 0.5) * 0.05;
        float band = smoothstep(-0.24, -0.045, offset) * (1.0 - smoothstep(0.01, 0.10, offset));
        float strength = 0.76 * smoothstep(0.16, 0.30, splatReveal.w)
                              * (1.0 - smoothstep(0.77, 0.97, splatReveal.w));
        color.rgb = mix(color.rgb, vec3(0.24, 0.52, 1.0) + color.rgb * 0.26, band * strength);
      }
      if (!restoring && cutEdge.x > 0.0 && distance < 1.0) {
        float seed = splatNoise(worldCenter);
        float fill = smoothstep(.035, .31, distance);
        float spark = particleMask(distance, seed);
        float flicker = .74 + .26 * sin(seed * 19.0 + cutEdge.z * 6.0 + cutEdge.w * 2.0);
        float introOpacity = smoothstep(0.0, .12, splatReveal.w);
        color.a = max(color.a * fill, spark * (.46 + .44 * flicker) * introOpacity);
        float rim = smoothstep(-.16, .08, distance) * (1.0 - smoothstep(.26, .95, distance));
        color.rgb = mix(color.rgb, vec3(.30, .51, .93), rim * .29);
        color.rgb = mix(color.rgb, mix(vec3(.32, .56, 1.0), vec3(.77, .87, 1.0), seed),
                        spark * (1.0 - fill) * .93);
      }
    }
  `);
  material.setParameter('splatReveal', splatReveal);
  material.setParameter('cutEdge', cutEdge);
  material.setParameter('introWave', introWave);
  material.setParameter('cropPlanes[0]', cropPlanes);
  material.setParameter('planHideBoxes[0]', planHideBoxes);
  material.setParameter('planHideView', planHideView);
  material.setParameter('cropView', cropView);
  material.setParameter('interiorEye', interiorEye);
  material.setParameter('eveningView', eveningView);
  material.setParameter('eveningLights[0]', eveningLights);
  material.update();
  setCut(Infinity);
  app.on('update', tick);
  resize();
  app.start();
}

function configureCrop() {
  const hidden = project.presentation?.planHideBoxes;
  if (Array.isArray(hidden) && hidden.length <= 4 && hidden.every(box =>
      Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) && box[0] < box[2] && box[1] < box[3])) {
    planHideView[0] = hidden.length;
    hidden.forEach((box, i) => planHideBoxes.set(box, i * 4));
  }
  const points = project.presentation?.footprint;
  if (!Array.isArray(points) || points.length < 3 || points.length > 8 ||
      !points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return;
  const area = points.reduce((sum, [x, z], i) => {
    const [nextX, nextZ] = points[(i + 1) % points.length];
    return sum + x * nextZ - nextX * z;
  }, 0);
  if (!area) return;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    const [nextX, nextZ] = points[(i + 1) % points.length];
    const length = Math.hypot(nextX - x, nextZ - z);
    if (!length) return;
    const nx = Math.sign(area) * (z - nextZ) / length;
    const nz = Math.sign(area) * (nextX - x) / length;
    cropPlanes.set([nx, nz, -nx * x - nz * z], i * 3);
  }
  cropView[0] = points.length;
  cropView[1] = bounds.min.y - 3;
  const eye = project.walkStart?.position || [bounds.min.x, bounds.min.y + walkEye, bounds.max.z];
  const target = project.walkStart?.target;
  const heading = target ? vector(target).sub(vector(eye)).normalize() : new pc.Vec3(0, 0, -1);
  interiorEye.set([eye[0] - heading.x * 1.4, eye[1], eye[2] - heading.z * 1.4, bounds.min.y]);
}

function applyCut(worldHeight) {
  const finite = Number.isFinite(worldHeight);
  splatReveal[0] = finite ? worldHeight : 1e20;
  cutEdge[0] = finite ? home.height * .055 * (1 - cropView[2]) : 0;
  return finite;
}

function setCut(worldHeight) {
  const finite = applyCut(worldHeight);
  viewRevision++;
  clearSurfaceMarker();
  el('height-value').textContent = finite ? (worldHeight - bounds.min.y).toFixed(2) + ' m' : 'Full height';
}

function loadSplat(url) {
  return new Promise((resolve, reject) => {
    const asset = new pc.Asset('Project splat', 'gsplat', { url });
    asset.ready(resolve);
    asset.once('error', error => reject(new Error('Could not load the splat. ' + error)));
    app.assets.add(asset);
    app.assets.load(asset);
  });
}

function getBounds(asset) {
  if (project.bounds) return { min: vector(project.bounds.min), max: vector(project.bounds.max) };
  const data = asset.resource.gsplatData;
  const columns = ['x', 'y', 'z'].map(name => data?.getProp?.(name));
  if (columns.every(Boolean)) {
    const local = new pc.Vec3();
    const samples = [[], [], []];
    const step = Math.max(1, Math.ceil(columns[0].length / 15000));
    for (let i = 0; i < columns[0].length; i += step) {
      if (!columns.every(column => Number.isFinite(column[i]))) continue;
      local.set(...columns.map(column => column[i]));
      scene.getWorldTransform().transformPoint(local, local);
      samples[0].push(local.x);
      samples[1].push(local.y);
      samples[2].push(local.z);
    }
    if (samples[0].length) {
      for (const axis of samples) axis.sort((a, b) => a - b);
      return {
        min: vector(samples.map(axis => axis[Math.floor((axis.length - 1) * .02)])),
        max: vector(samples.map(axis => axis[Math.floor((axis.length - 1) * .98)]))
      };
    }
  }
  const world = new pc.BoundingBox();
  world.setFromTransformedAabb(asset.resource.aabb, scene.getWorldTransform());
  return { min: world.getMin().clone(), max: world.getMax().clone() };
}

function setPose(view) {
  pose = { position: vector(view.position), target: vector(view.target), fov: view.fov || 55 };
  const direction = pose.target.clone().sub(pose.position).normalize();
  yaw = Math.atan2(direction.x, direction.z) / DEG;
  pitch = Math.asin(direction.y) / DEG;
  applyView();
}

function applyView() {
  viewRevision++;
  el('surface-marker').hidden = true;
  camera.camera.projection = mode === 'plan' && !modeFlight ? pc.PROJECTION_ORTHOGRAPHIC : pc.PROJECTION_PERSPECTIVE;
  camera.camera.orthoHeight = planHalfHeight(planZoom);
  camera.camera.fov = pose.fov;
  camera.setPosition(pose.position);
  camera.lookAt(pose.target);
}

function copyPose() {
  const xyz = v => [v.x, v.y, v.z];
  return { position: xyz(pose.position), target: xyz(pose.target), fov: pose.fov };
}

function updateNavigationHint() {
  const action = collision ? 'walk there' : 'focus';
  el('hint').textContent = {
    overview: 'Drag to orbit · click a surface to ' + action,
    plan: 'Drag to pan · click a surface to ' + action,
    walk: matchMedia('(pointer: coarse)').matches ? 'Joystick to move · drag to look · pinch to zoom' :
      walkLook ? 'Move mouse to look · Space to jump · Esc releases cursor' :
      'WASD to move and look · Space to jump · Drag on touch'
  }[mode];
}

function planHalfHeight(zoom) {
  const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
  return Math.max(home.span.z, home.span.x / Math.max(.3, aspect)) * .70 * zoom;
}

function planView() {
  const c = home.center;
  return { position: [c.x, c.y + home.size * 8, c.z + .001], target: [c.x, c.y, c.z] };
}

function modeView(next) {
  if (next === 'walk') return collision.start;
  if (next === 'plan') return planView();
  return savedPoses?.initial || home.overview;
}

function entryView(next, view) {
  const result = view || modeView(next);
  return next === 'walk' && matchMedia('(pointer: coarse)').matches ? { ...result, fov: 95 } : result;
}

function modeHeight(next) {
  if (next === 'walk') return Infinity;
  if (next === 'plan') return Math.min(home.maxCut, home.height * .75, 1.35);
  return home.overviewCut;
}

function setMode(next, view) {
  if (next === 'walk' && !collision) return;
  if (next !== 'walk') releaseWalkLook();
  stopTour();
  clearSurfaceMarker();
  modeFlight = false;
  mode = next;
  resetJoystick();
  const eveningButton = el('evening');
  if (eveningButton) eveningButton.hidden = next !== 'walk';
  airborne = false;
  jumpVelocity = 0;
  planHideView[1] = next === 'plan' ? 1 : 0;
  cropView[2] = next === 'walk' ? 1 : 0;
  cropView[3] = 0;
  modeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  el('cutaway').hidden = next === 'walk';
  el('movement').hidden = next !== 'walk';
  walkHelp.hidden = next !== 'walk';
  el('height').disabled = false;
  updateNavigationHint();
  if (next === 'plan') planZoom = 1;
  const height = modeHeight(next);
  el('height').value = Number.isFinite(height) ? height : el('height').max;
  setCut(bounds.min.y + height);
  setPose(entryView(next, view));
  if (next === 'walk') canvas.focus({ preventScroll: true });
}

function perspectiveFov(halfHeight, view) {
  const distance = vector(view.position).distance(vector(view.target));
  return 2 * Math.atan(halfHeight / distance) / DEG;
}

function switchMode(next, view, duration = 1700) {
  if (next === 'walk' && !collision) return;
  if (next !== 'walk') releaseWalkLook();
  if (motionPreference.matches || (!modeFlight && mode === next && !view)) {
    setMode(next, view);
    return;
  }
  stopTour();
  clearSurfaceMarker();
  const from = copyPose();
  const to = { ...entryView(next, view) };
  if (mode === 'plan' && !modeFlight) from.fov = perspectiveFov(planHalfHeight(planZoom), from);
  if (next === 'plan') to.fov = perspectiveFov(planHalfHeight(1), to);
  const oldHeight = splatReveal[0] < 1e19 ? splatReveal[0] - bounds.min.y : modeHeight(next);
  const newHeight = modeHeight(next);
  const fallback = home.maxCut;
  const fromHeight = Number.isFinite(oldHeight) ? oldHeight : fallback;
  const toHeight = Number.isFinite(newHeight) ? newHeight : fallback;
  const fromPlanHide = planHideView[1];
  const toPlanHide = next === 'plan' ? 1 : 0;
  const fromWalk = cropView[2];
  const toWalk = next === 'walk' ? 1 : 0;
  const angles = v => {
    const direction = vector(v.target).sub(vector(v.position));
    const distance = direction.length();
    direction.normalize();
    return [Math.atan2(direction.x, direction.z), Math.asin(direction.y), distance];
  };
  const [yawA, pitchA, distanceA] = angles(from);
  const [yawB, pitchB, distanceB] = angles(to);
  const bearing = Math.atan2(Math.sin(yawB - yawA), Math.cos(yawB - yawA));
  const mix = (a, b, t) => a + (b - a) * t;
  const planFlight = mode === 'plan' || next === 'plan';
  const scaleA = distanceA * Math.tan(from.fov * DEG / 2);
  const scaleB = distanceB * Math.tan((to.fov || 55) * DEG / 2);
  const started = performance.now();

  modeFlight = true;
  cropView[3] = 1;
  el('height').disabled = true;
  function frame(now) {
    const progress = clamp01((now - started) / duration);
    if (progress === 1) {
      setMode(next, view);
      return;
    }
    const eased = smooth(progress);
    const yaw = yawA + bearing * eased;
    const pitch = mix(pitchA, pitchB, eased);
    const distance = planFlight ? distanceA * Math.pow(distanceB / distanceA, eased) :
      mix(distanceA, distanceB, eased);
    const horizontal = Math.cos(pitch) * distance;
    const direction = [Math.sin(yaw) * horizontal, Math.sin(pitch) * distance, Math.cos(yaw) * horizontal];
    let position, target, fov;
    if (planFlight) {
      target = from.target.map((value, i) => mix(value, to.target[i], eased));
      position = target.map((value, i) => value - direction[i]);
      const scale = scaleA * Math.pow(scaleB / scaleA, eased);
      fov = 2 * Math.atan(scale / distance) / DEG;
    } else {
      position = from.position.map((value, i) => mix(value, to.position[i], eased));
      target = position.map((value, i) => value + direction[i]);
      fov = mix(from.fov, to.fov || 55, eased);
    }
    planHideView[1] = mix(fromPlanHide, toPlanHide, eased);
    cropView[2] = mix(fromWalk, toWalk, smooth(clamp01((progress - .17) / .77)));
    applyCut(bounds.min.y + mix(fromHeight, toHeight, eased));
    setPose({ position, target, fov });
    moveFrame = requestAnimationFrame(frame);
  }
  moveFrame = requestAnimationFrame(frame);
}

function releaseWalkLook() {
  walkLook = false;
  keys.clear();
  resetJoystick();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function turnWalk(dx, dy) {
  yaw -= dx * pointerSpeed;
  pitch = Math.max(-84, Math.min(84, pitch - dy * pointerSpeed));
  lookFromWalk();
}

function lookFromWalk() {
  const horizontal = Math.cos(pitch * DEG);
  pose.target.copy(pose.position).add(vector([
    Math.sin(yaw * DEG) * horizontal, Math.sin(pitch * DEG), Math.cos(yaw * DEG) * horizontal
  ]));
  applyView();
}

async function loadCollision(base, filename) {
  const voxelUrl = assetUrl(base, filename);
  const metadata = await getJson(voxelUrl);
  if (String(metadata.version) !== '1.1') throw new Error('Choose a SuperSplat v1.1 voxel pair.');
  const response = await fetch(voxelUrl.replace(/\.json$/, '.bin'));
  if (!response.ok) throw new Error('Collision data could not load.');
  const bytes = await response.arrayBuffer();
  if (!Number.isInteger(metadata.nodeCount) || metadata.nodeCount < 1 ||
      !Number.isInteger(metadata.leafDataCount) || metadata.leafDataCount < 0 ||
      !Number.isInteger(metadata.treeDepth) || metadata.treeDepth < 0 || metadata.treeDepth > 20 ||
      !Number.isFinite(metadata.voxelResolution) || metadata.voxelResolution <= 0 ||
      bytes.byteLength !== (metadata.nodeCount + metadata.leafDataCount) * 4) {
    throw new Error('The collision files are empty or do not match.');
  }
  return new pc.VoxelOccupancy(metadata, bytes);
}

function walkPosition(occupancy, x, z, fromY, drop) {
  const surface = new pc.Vec3();
  const ray = new pc.Ray(new pc.Vec3(x, fromY, z), new pc.Vec3(0, -1, 0));
  if (!occupancy.raycast(ray, drop, surface)) return null;
  const eye = surface.y + walkFoot;
  return walkBodyClear(occupancy, x, eye, z) ? new pc.Vec3(x, eye, z) : null;
}

function walkBodyClear(occupancy, x, eye, z) {
  const size = occupancy.voxelSize;
  const bottom = eye - walkFoot + Math.max(.10, size * 1.2);
  const point = new pc.Vec3();
  for (let y = bottom; y <= eye + walkHead; y += Math.max(size * .9, .035)) {
    for (const [dx, dz] of bodyOffsets) {
      if (occupancy.isSolid(point.set(x + dx, y, z + dz))) return false;
    }
  }
  return true;
}

function landingEye(occupancy, x, z, fromEye, drop) {
  const feet = fromEye - walkFoot;
  const surface = new pc.Vec3();
  const ray = new pc.Ray(new pc.Vec3(), new pc.Vec3(0, -1, 0));
  let highest = -Infinity;
  for (const [dx, dz] of bodyOffsets) {
    ray.origin.set(x + dx, feet + .005, z + dz);
    if (occupancy.raycast(ray, drop + .005, surface) && surface.y <= feet + .005) {
      highest = Math.max(highest, surface.y + walkFoot);
    }
  }
  return highest;
}

function updateJump(occupancy, position, dt) {
  if (jumpVelocity > 0) {
    const riseTime = Math.min(dt, jumpVelocity / jumpGravity);
    const rise = (jumpVelocity - .5 * jumpGravity * riseTime) * riseTime;
    const steps = Math.max(1, Math.ceil(rise / Math.max(.015, occupancy.voxelSize * .5)));
    const step = rise / steps;
    for (let i = 0; i < steps; i++) {
      if (!walkBodyClear(occupancy, position.x, position.y + step, position.z)) {
        jumpVelocity = 0;
        return;
      }
      position.y += step;
    }
    jumpVelocity = Math.max(0, jumpVelocity - jumpGravity * riseTime);
    dt -= riseTime;
  }
  if (dt <= 0) return;
  const drop = (.5 * jumpGravity * dt - jumpVelocity) * dt;
  const landing = landingEye(occupancy, position.x, position.z, position.y, drop);
  if (Number.isFinite(landing)) {
    position.y = landing;
    airborne = false;
    jumpVelocity = 0;
  } else {
    position.y -= drop;
    jumpVelocity -= jumpGravity * dt;
  }
}

function locateWalkStart(occupancy) {
  const view = project.walkStart || savedPoses?.initial;
  const [x, y, z] = view?.position || [home.center.x, bounds.min.y + walkEye, home.center.z];
  const candidates = [[0, 0], [.5, 0], [-.5, 0], [0, .5], [0, -.5], [1.2, 0], [0, 1.2], [-1.2, 0], [0, -1.2]];
  for (const [dx, dz] of candidates) {
    const position = walkPosition(occupancy, x + dx, z + dz, y + .25, 2.8);
    if (!position) continue;
    const direction = view ? vector(view.target).sub(vector(view.position)).normalize() : new pc.Vec3(0, 0, -1);
    const target = position.clone().add(direction);
    return { position: [position.x, position.y, position.z], target: [target.x, target.y, target.z], fov: view?.fov };
  }
  return null;
}

function clearSurfaceMarker() {
  pickEpoch++;
  pendingPick = null;
  clearTimeout(walkClickTimer);
  el('surface-marker').hidden = true;
}

async function surfaceNormal(hit, x, y) {
  const offset = 8;
  const sample = (sx, sy) => sx < 0 || sx >= picker.width || sy < 0 || sy >= picker.height ?
    null : picker.getWorldPointAsync(sx, sy);
  const [left, right, top, bottom] = await Promise.all([
    sample(x - offset, y), sample(x + offset, y), sample(x, y - offset), sample(x, y + offset)
  ]);
  const closest = (a, b) => !a ? b : !b || a.distance(hit) <= b.distance(hit) ? a : b;
  const horizontal = closest(left, right);
  const vertical = closest(top, bottom);
  if (!horizontal || !vertical) return camera.forward.clone();
  const depth = mode === 'plan' ? camera.camera.orthoHeight : camera.getPosition().distance(hit);
  if (Math.max(horizontal.distance(hit), vertical.distance(hit)) > Math.max(.24, depth * .055)) {
    return camera.forward.clone();
  }
  const normal = new pc.Vec3().cross(horizontal.clone().sub(hit), vertical.clone().sub(hit));
  return normal.lengthSq() > 1e-10 ? normal.normalize() : camera.forward.clone();
}

function drawSurfaceRing(hit, normal) {
  const center = camera.camera.worldToScreen(hit);
  const depth = hit.clone().sub(camera.getPosition()).dot(camera.forward);
  if (depth <= 0) return;
  const radius = 34 * (mode === 'plan' ? camera.camera.orthoHeight : depth * Math.tan(pose.fov * DEG / 2)) /
    Math.max(1, canvas.clientHeight);
  const axis = Math.abs(normal.y) > .85 ? pc.Vec3.RIGHT : pc.Vec3.UP;
  const tangent = new pc.Vec3().cross(axis, normal).normalize();
  const bitangent = new pc.Vec3().cross(normal, tangent);
  const point = new pc.Vec3();
  const screen = new pc.Vec3();
  const path = [];
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI / 16;
    point.copy(hit).addScaled(tangent, Math.cos(angle) * radius).addScaled(bitangent, Math.sin(angle) * radius);
    camera.camera.worldToScreen(point, screen);
    path.push((i === 0 ? 'M' : 'L') + (screen.x - center.x + 40).toFixed(2) + ',' +
      (screen.y - center.y + 40).toFixed(2));
  }
  ringPath.setAttribute('d', path.join(' ') + ' Z');
  surfaceMarker.style.transform = `translate(${center.x - 40}px, ${center.y - 40}px)`;
  surfaceMarker.hidden = false;
}

async function updateSurfaceMarker() {
  const request = pendingPick;
  pendingPick = null;
  pickBusy = true;
  nextPickAt = performance.now() + 45;
  const revision = viewRevision;
  const epoch = pickEpoch;
  try {
    const rect = canvas.getBoundingClientRect();
    const u = (request.x - rect.left) / rect.width;
    const v = (request.y - rect.top) / rect.height;
    if (u < 0 || u >= 1 || v < 0 || v >= 1 || !rect.width || !rect.height) return;
    if (preparedRevision !== revision) {
      const factor = Math.min(1, 1100 / Math.max(rect.width, rect.height));
      picker.resize(Math.max(1, Math.round(rect.width * factor)), Math.max(1, Math.round(rect.height * factor)));
      picker.prepare(camera.camera, app.scene, [app.scene.layers.getLayerByName('World')]);
      preparedRevision = revision;
    }
    const x = u * picker.width;
    const y = v * picker.height;
    const hit = await picker.getWorldPointAsync(x, y);
    if (revision !== viewRevision || epoch !== pickEpoch) return;
    const valid = hit && [hit.x, hit.y, hit.z].every(Number.isFinite) && hit.y <= splatReveal[0] + .025;
    if (!valid || request.click) surfaceMarker.hidden = true;
    if (!valid) return;
    if (request.click) {
      moveToSurface(hit, request.fly);
      return;
    }
    const normal = await surfaceNormal(hit, x, y);
    if (revision !== viewRevision || epoch !== pickEpoch) return;
    drawSurfaceRing(hit, normal);
  } catch (error) {
    if (epoch === pickEpoch) el('surface-marker').hidden = true;
    console.warn('Could not pick a splat surface.', error);
  } finally {
    pickBusy = false;
  }
}

function moveToSurface(hit, fly = false) {
  let walkView;
  if (collision) {
    const floor = collision.start.position[1] - walkEye - .035;
    const towardCamera = Math.atan2(pose.position.z - hit.z, pose.position.x - hit.x);
    // Try the point itself, then clear floor beside the selected furniture or wall.
    for (const radius of [0, .32, .64, .96, 1.28, 1.65]) {
      const samples = radius === 0 ? 1 : 12;
      for (let i = 0; i < samples; i++) {
        const angle = towardCamera + i * 2 * Math.PI / samples;
        const x = hit.x + Math.cos(angle) * radius;
        const z = hit.z + Math.sin(angle) * radius;
        const position = walkPosition(collision.occupancy, x, z, floor + .38, .78);
        if (!position) continue;
        const direction = new pc.Vec3(hit.x - x, 0, hit.z - z);
        if (direction.lengthSq() < .012) direction.set(hit.x - pose.position.x, 0, hit.z - pose.position.z);
        if (direction.lengthSq() < .012) direction.set(0, 0, -1);
        direction.normalize();
        walkView = {
          position: [x, position.y, z],
          target: [x + direction.x * 2.5, position.y - .23, z + direction.z * 2.5],
          fov: 55
        };
        break;
      }
      if (walkView) break;
    }
    if (!walkView) {
      el('hint').textContent = 'No clear spot nearby. Try an open floor area.';
      return;
    }
  }

  if (walkView) {
    switchMode('walk', walkView, fly ? 950 : undefined);
    return;
  }

  const cut = splatReveal[0];
  if (mode === 'plan') {
    const current = copyPose();
    const distance = pose.position.distance(pose.target);
    current.fov = 2 * Math.atan(camera.camera.orthoHeight / distance) / DEG;
    setMode('overview', current);
    if (cut < 1e19) {
      el('height').value = Math.max(0, cut - bounds.min.y);
      setCut(cut);
    }
  }
  const offset = pose.position.clone().sub(hit);
  const distance = Math.min(offset.length(), Math.max(.7, offset.length() * .48));
  const point = hit.clone().add(offset.normalize().mulScalar(distance));
  flyTo({ position: [point.x, point.y, point.z], target: [hit.x, hit.y, hit.z], fov: pose.fov });
}

function stopTour() {
  if (moveFrame) cancelAnimationFrame(moveFrame);
  moveFrame = null;
  tour = null;
  el('tour').textContent = 'Play tour';
}

function flyTo(view, done) {
  const from = copyPose();
  const start = performance.now();
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1600;
  const step = now => {
    const t = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
    const w = t * t * (3 - 2 * t);
    const lerp = (a, b) => a.map((n, i) => n + (b[i] - n) * w);
    setPose({ position: lerp(from.position, view.position), target: lerp(from.target, view.target),
      fov: from.fov + ((view.fov || 55) - from.fov) * w });
    if (t < 1) moveFrame = requestAnimationFrame(step);
    else {
      moveFrame = null;
      done?.();
    }
  };
  moveFrame = requestAnimationFrame(step);
}

function goStop(index) {
  if (mode !== 'overview') setMode('overview');
  el('height').value = el('height').max;
  setCut(Infinity);
  el('stops').value = String(index);
  flyTo(savedPoses.stops[index].view);
}

function playTour() {
  if (tour) { stopTour(); return; }
  if (mode !== 'overview') setMode('overview');
  stopTour();
  el('height').value = el('height').max;
  setCut(Infinity);
  const job = {};
  tour = job;
  el('tour').textContent = 'Stop tour';
  const go = index => {
    if (tour !== job) return;
    if (index >= savedPoses.stops.length) { stopTour(); return; }
    el('stops').value = String(index);
    flyTo(savedPoses.stops[index].view, () => setTimeout(() => go(index + 1), 1100));
  };
  go(0);
}

function tick(dt) {
  if (renderQuality.sample(dt, !document.hidden && pose && el('intro').hidden && !modeFlight)) resizeView();
  const showEvening = mode === 'walk' && eveningEnabled;
  const eveningTarget = showEvening ? 1 : 0;
  eveningView[0] = motionPreference.matches ? eveningTarget :
    showEvening ? Math.min(1, eveningView[0] + dt * 2) : Math.max(0, eveningView[0] - dt * 2);
  if (pendingPick && !pickBusy && !drag && !moveFrame &&
      (pendingPick.click || performance.now() >= nextPickAt)) void updateSurfaceMarker();
  if (cutEdge[0] > 0 && !motionPreference.matches) {
    cutEdge[2] = (cutEdge[2] + dt * 1.35) % (2 * Math.PI);
    cutEdge[3] = (cutEdge[3] + dt * 0.83) % (2 * Math.PI);
  }
  if (modeFlight || mode !== 'walk' || !collision || !pose) return;
  const pressed = (...codes) => codes.some(code => keys.has(code));
  const forward = Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown')) - joystickInput.y;
  const side = Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft')) + joystickInput.x;
  if (!forward && !side && !airborne) return;
  const stepTime = Math.min(dt, .035);
  const p = pose.position;
  const occupancy = collision.occupancy;
  if (forward || side) {
    const speed = pressed('KeyC') ? 1.05 : pressed('ShiftLeft', 'ShiftRight') ? 3.45 : 2.15;
    const rate = stepTime * speed / Math.max(1, Math.hypot(forward, side));
    const sin = Math.sin(yaw * DEG), cos = Math.cos(yaw * DEG);
    const dx = rate * (forward * sin - side * cos);
    const dz = rate * (forward * cos + side * sin);
    for (const [stepX, stepZ] of [[dx, 0], [0, dz]]) {
      if (!stepX && !stepZ) continue;
      const x = p.x + stepX;
      const z = p.z + stepZ;
      if (!airborne) {
        const dest = walkPosition(occupancy, x, z, p.y - walkEye + .27, .67);
        if (dest) {
          p.copy(dest);
          continue;
        }
      }
      // Airborne movement can cross above a table. Keep a reachable surface
      // beneath the body so jumps cannot escape the collision volume.
      const support = landingEye(occupancy, x, z, p.y, 1.8);
      if (!Number.isFinite(support) || !walkBodyClear(occupancy, x, p.y, z)) continue;
      p.x = x;
      p.z = z;
      airborne = true;
    }
  }
  if (airborne) updateJump(occupancy, p, stepTime);
  lookFromWalk();
}

function queueWalkPick(x, y, fly) {
  clearTimeout(walkClickTimer);
  const request = { x, y, click: true, fly };
  if (fly) pendingPick = request;
  else walkClickTimer = setTimeout(() => { pendingPick = request; }, 260);
}

function walkKey(event) {
  return /^[wasdrc]$/i.test(event.key) ? 'Key' + event.key.toUpperCase() : event.code;
}

function setupInputs() {
  document.addEventListener('keydown', event => {
    if (mode !== 'walk' || el('project-dialog').open) return;
    const code = walkKey(event);
    if (code === 'Escape' || event.key === 'Escape') {
      event.preventDefault();
      releaseWalkLook();
      clearSurfaceMarker();
      updateNavigationHint();
      return;
    }
    if (modeFlight || event.target.matches?.('input,select,textarea,[contenteditable]') ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    if ((code === 'Space' || event.key === ' ') && !event.target.matches?.('button,summary,a')) {
      event.preventDefault();
      if (!event.repeat && !airborne) {
        airborne = true;
        jumpVelocity = Math.sqrt(2 * jumpGravity * jumpHeight);
      }
      return;
    }
    if (code === 'KeyR') {
      if (!event.repeat) setMode('walk');
      return;
    }
    if (code === 'KeyC' || /^Shift(Left|Right)$/.test(code)) {
      keys.add(code);
      return;
    }
    if (!/^(Arrow(Up|Right|Left|Down)|Key[WASD])$/.test(code)) return;
    event.preventDefault();
    if (!walkLook && event.repeat) return;
    keys.add(code);
    if (!walkLook && /^Key[WASD]$/.test(code)) {
      walkLook = true;
      clearSurfaceMarker();
      updateNavigationHint();
      try {
        const lock = canvas.requestPointerLock?.();
        lock?.catch(() => {}); // Free mouse-look inside the canvas also works in restricted embeds.
      } catch {
        // Some embedded browsers deny pointer capture synchronously.
      }
    }
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      if (!walkLook || mode !== 'walk') document.exitPointerLock();
    } else if (walkLook && mode === 'walk') {
      releaseWalkLook();
      clearSurfaceMarker();
      updateNavigationHint();
    }
  });
  document.addEventListener('mousemove', event => {
    if (mode === 'walk' && !modeFlight && document.pointerLockElement === canvas) {
      turnWalk(event.movementX, event.movementY);
    }
  });
  canvas.addEventListener('click', event => {
    if (event.button !== 0 || mode !== 'walk' || modeFlight || document.pointerLockElement !== canvas) return;
    const rect = canvas.getBoundingClientRect();
    queueWalkPick(rect.left + rect.width / 2, rect.top + rect.height / 2, event.detail > 1);
  });
  document.addEventListener('keyup', event => keys.delete(walkKey(event)));
  canvas.addEventListener('dblclick', event => {
    if (mode === 'walk' && !modeFlight && document.pointerLockElement !== canvas) {
      queueWalkPick(event.clientX, event.clientY, true);
    }
  });
  window.addEventListener('blur', () => {
    releaseWalkLook(); drag = null; touches.clear(); clearSurfaceMarker();
    if (mode) updateNavigationHint();
  });
  const updateJoystick = event => {
    const rect = joystick.getBoundingClientRect();
    const radius = (rect.width - joystickThumb.offsetWidth) / 2 - 4;
    const x = (event.clientX - rect.left - rect.width / 2) / radius;
    const y = (event.clientY - rect.top - rect.height / 2) / radius;
    const distance = Math.hypot(x, y);
    const magnitude = Math.max(0, (Math.min(1, distance) - .12) / .88);
    const divisor = Math.max(distance, .001);
    joystickInput.x = x / divisor * magnitude;
    joystickInput.y = y / divisor * magnitude;
    const travel = radius / Math.max(1, distance);
    joystickThumb.style.transform = 'translate(' + x * travel + 'px,' + y * travel + 'px)';
  };
  joystick.onpointerdown = event => {
    if (event.button !== 0 || mode !== 'walk' || modeFlight || joystickInput.pointer !== null) return;
    event.preventDefault();
    stopTour();
    clearTimeout(walkClickTimer);
    clearSurfaceMarker();
    joystickInput.pointer = event.pointerId;
    joystick.setPointerCapture(event.pointerId);
    joystick.classList.add('is-dragging');
    canvas.focus({ preventScroll: true });
    updateJoystick(event);
  };
  joystick.onpointermove = event => {
    if (event.pointerId !== joystickInput.pointer) return;
    event.preventDefault();
    updateJoystick(event);
  };
  const endJoystick = event => {
    if (event.pointerId === joystickInput.pointer) resetJoystick();
  };
  joystick.onpointerup = endJoystick;
  joystick.onpointercancel = endJoystick;
  joystick.onlostpointercapture = endJoystick;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseWalkLook();
  });
  const touches = new Map();
  canvas.onpointerleave = clearSurfaceMarker;
  canvas.oncontextmenu = event => event.preventDefault();
  canvas.onpointerdown = event => {
    if (!pose || modeFlight || !el('intro').hidden || document.pointerLockElement === canvas) return;
    stopTour();
    clearSurfaceMarker();
    canvas.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, [event.clientX, event.clientY]);
    drag = { id: event.pointerId, pan: mode === 'plan' || event.button === 2 || event.shiftKey,
      click: event.button === 0 && !event.shiftKey && touches.size === 1,
      origin: [event.clientX, event.clientY], moved: touches.size > 1 };
  };
  canvas.onpointerup = event => {
    if (!modeFlight && (mode !== 'walk' || event.pointerType !== 'touch') && drag?.id === event.pointerId && drag.click && !drag.moved &&
        Math.hypot(event.clientX - drag.origin[0], event.clientY - drag.origin[1]) <= 5) {
      if (mode === 'walk') queueWalkPick(event.clientX, event.clientY, false);
      else pendingPick = { x: event.clientX, y: event.clientY, click: true };
    }
  };
  canvas.onlostpointercapture = event => {
    touches.delete(event.pointerId);
    if (touches.size === 1) drag = { id: [...touches.keys()][0], pan: mode === 'plan', moved: true };
    else drag = null;
  };
  canvas.onpointercancel = canvas.onlostpointercapture;
  canvas.onpointermove = event => {
    if (!pose || modeFlight || !el('intro').hidden || document.pointerLockElement === canvas) return;
    if (mode === 'walk' && walkLook && event.pointerType === 'mouse') {
      turnWalk(event.movementX, event.movementY);
      return;
    }
    if (!touches.has(event.pointerId)) {
      if (!drag && !moveFrame && event.pointerType !== 'touch' && !pendingPick?.click) {
        pendingPick = { x: event.clientX, y: event.clientY, click: false };
      }
      return;
    }
    const last = touches.get(event.pointerId);
    const x = event.clientX, y = event.clientY;
    if (touches.size === 2) {
      const other = [...touches.entries()].find(([id]) => id !== event.pointerId)[1];
      const oldDistance = Math.hypot(last[0] - other[0], last[1] - other[1]);
      const distance = Math.hypot(x - other[0], y - other[1]);
      if (oldDistance > 0 && distance > 0) zoom(oldDistance / distance);
    } else if (touches.size === 1 && drag?.id === event.pointerId) {
      if (!drag.moved && Math.hypot(x - drag.origin[0], y - drag.origin[1]) <= 5) return;
      drag.moved = true;
      const dx = x - last[0], dy = y - last[1];
      if (mode === 'walk') {
        turnWalk(dx, dy);
      } else if (drag.pan) {
        const scale = 2 * (mode === 'plan' ? camera.camera.orthoHeight :
          pose.position.distance(pose.target) * Math.tan(pose.fov * DEG / 2)) / canvas.clientHeight;
        const offset = camera.right.clone().mulScalar(-dx * scale).add(camera.up.clone().mulScalar(dy * scale));
        pose.position.add(offset);
        pose.target.add(offset);
        applyView();
      } else {
        const offset = pose.position.clone().sub(pose.target);
        const radius = offset.length();
        if (radius > .00001) {
          const angle = Math.atan2(offset.x, offset.z) - dx * pointerSpeed * DEG;
          const elevation = Math.max(-1.54, Math.min(1.54, Math.asin(offset.y / radius) + dy * pointerSpeed * DEG));
          offset.set(Math.sin(angle) * Math.cos(elevation), Math.sin(elevation), Math.cos(angle) * Math.cos(elevation));
          pose.position.copy(pose.target).add(offset.mulScalar(radius));
          applyView();
        }
      }
    }
    touches.set(event.pointerId, [x, y]);
  };
  canvas.addEventListener('wheel', event => {
    if (!pose || modeFlight || mode === 'walk') return;
    event.preventDefault();
    clearSurfaceMarker();
    stopTour();
    zoom(Math.exp(event.deltaY * .001));
  }, { passive: false });
}

function zoom(factor) {
  if (mode === 'walk') {
    // Scale focal length for a natural pinch while keeping the eye position fixed.
    pose.fov = Math.max(35, Math.min(95,
      2 * Math.atan(Math.tan(pose.fov * DEG / 2) * factor) / DEG));
    applyView();
    return;
  }
  if (mode === 'plan') {
    planZoom = Math.max(.12, Math.min(3, planZoom * factor));
    applyView();
    return;
  }
  const offset = pose.position.clone().sub(pose.target);
  const distance = Math.max(.15, Math.min(home.size * 8, offset.length() * factor));
  pose.position.copy(pose.target).add(offset.normalize().mulScalar(distance));
  applyView();
}

function updateSettings(settings) {
  const valid = view => [view?.position, view?.target].every(
    tuple => Array.isArray(tuple) && tuple.length === 3 && tuple.every(Number.isFinite));
  const opening = settings.cameras?.[0]?.initial;
  const annotations = Array.isArray(settings.annotations) ? settings.annotations : [];
  savedPoses = {
    initial: valid(opening) ? opening : null,
    stops: annotations.filter(item => valid(item.camera?.initial))
      .map(item => ({ name: item.title || 'View', view: item.camera.initial }))
  };
  if (!savedPoses.stops.length && Array.isArray(settings.animTracks?.[0]?.keyframes?.times)) {
    const { times, values } = settings.animTracks[0].keyframes;
    if (Array.isArray(values?.position) && Array.isArray(values?.target)) {
      savedPoses.stops = times.slice(0, 50).map((_, i) => ({ name: 'View ' + (i + 1), view: {
        position: values.position.slice(i * 3, i * 3 + 3),
        target: values.target.slice(i * 3, i * 3 + 3), fov: values.fov?.[i]
      } })).filter(item => valid(item.view));
    }
  }
  el('stops').append(new Option('Tour stops', ''));
  savedPoses.stops.forEach((stop, i) => el('stops').append(new Option(stop.name, i)));
  el('stops').hidden = !savedPoses.stops.length;
  el('tour').hidden = savedPoses.stops.length < 2;
}

async function formSetup() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return;
  try {
    if (!(await getJson('./api/status')).authoring) return;
  } catch { return; }
  const dialog = el('project-dialog');
  el('add').hidden = false;
  el('add').onclick = () => { keys.clear(); dialog.showModal(); };
  el('close').onclick = () => dialog.close();
  el('project-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = [data.get('splat'), data.get('settings'), ...data.getAll('collision')].filter(file => file.size);
    const metadata = {
      title: data.get('title').trim(), up: data.get('up'),
      files: files.map(file => ({ name: file.name, size: file.size }))
    };
    const header = new TextEncoder().encode(JSON.stringify(metadata) + '\n');
    const submit = form.querySelector('button[type=submit]');
    const close = el('close');
    submit.disabled = close.disabled = true;
    el('form-status').textContent = 'Copying the project files…';
    const hold = event => event.preventDefault();
    dialog.addEventListener('cancel', hold);
    try {
      const response = await fetch('./api/projects', { method: 'POST', body: new Blob([header, ...files]),
        headers: { 'Content-Type': 'application/octet-stream' } });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      location.href = './?project=' + encodeURIComponent(result.slug);
    } catch (error) {
      el('form-status').textContent = error.message;
    } finally {
      submit.disabled = close.disabled = false;
      dialog.removeEventListener('cancel', hold);
    }
  };
}

async function playIntroLogo(reduceMotion) {
  if (reduceMotion) return;
  const video = el('intro-video');
  const source = video.dataset.src;
  if (!source) return;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let timeout;
  try {
    await new Promise(resolve => {
      timeout = setTimeout(resolve, 6500);
      video.addEventListener('playing', () => { video.hidden = false; }, options);
      video.addEventListener('ended', resolve, options);
      video.addEventListener('error', resolve, options);
      video.src = source;
      video.play().catch(resolve);
    });
  } finally {
    clearTimeout(timeout);
    controller.abort();
    video.pause();
  }
}

async function playGifIntro(gif) {
  gif.hidden = false;
  gif.src = gif.dataset.src;
  try {
    await gif.decode();
    await new Promise(resolve => setTimeout(resolve, 4000));
  } catch {
    gif.hidden = true;
    await playIntroLogo(false);
  }
}

function finishIntro() {
  el('intro').hidden = true;
  el('experience').classList.remove('is-intro');
  el('viewer-header').hidden = false;
}

async function revealScene(logoReady, reduceMotion) {
  const overview = modeView('overview');
  setPose(overview);
  const height = home.introCut;
  el('height').value = height;
  const cutHeight = bounds.min.y + height;
  setCut(cutHeight);
  await logoReady;
  if (reduceMotion) {
    finishIntro();
    return;
  }
  const feather = Math.min(home.size * .05, home.height * .29);
  const origin = bounds.min.y - feather * .5;
  const destination = cutHeight + feather * 1.5;
  const overlay = el('intro');
  const revealDuration = 3900;
  const logoFadeEnd = 2700;
  const logoFadeStart = logoFadeEnd * (el('intro-gif').hidden ? .38 : .76);
  const [x, y, z] = overview.target;
  const dx = overview.position[0] - x;
  const dz = overview.position[2] - z;
  const radius = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, dz);
  const ease = t => t * t * (3 - 2 * t);
  const clamp = t => Math.min(1, Math.max(0, t));
  splatReveal[1] = origin;
  splatReveal[2] = feather;
  splatReveal[3] = 0;
  overlay.style.backgroundColor = 'transparent';
  let elapsed = 0;
  let previousTime = performance.now();
  await new Promise(resolve => {
    function frame(now) {
      // A slow first frame should still show the intermediate particle phase.
      elapsed += Math.min(50, Math.max(0, now - previousTime));
      previousTime = now;
      const progress = clamp(elapsed / revealDuration);
      const travel = ease(progress);
      splatReveal[1] = origin + (destination - origin) * ease(clamp(progress / .86));
      splatReveal[3] = progress;
      const angle = bearing - .32 * (1 - travel);
      const distance = radius * (.82 + .18 * travel);
      setPose({
        position: [x + Math.sin(angle) * distance, y + (overview.position[1] - y) * (.92 + .08 * travel),
          z + Math.cos(angle) * distance],
        target: overview.target,
        fov: overview.fov
      });
      overlay.style.opacity = String(1 - ease(clamp((elapsed - logoFadeStart) / (logoFadeEnd - logoFadeStart))));
      if (progress < 1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
  splatReveal[2] = 0;
  finishIntro();
}

async function start() {
  void formSetup();
  const reduceMotion = motionPreference.matches;
  const gif = el('intro-gif');
  const useGif = Boolean(gif.dataset.src) && !reduceMotion;
  const logoReady = useGif ? null : playIntroLogo(reduceMotion);
  const slug = requestedProject || (await getJson('./projects/site.json').catch(() => null))?.defaultProject || 'demo';
  if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(slug)) throw new Error('Invalid project link.');
  const base = './projects/' + slug + '/';
  project = await getJson(base + 'project.json');
  const eyeHeight = project.presentation?.walkEyeHeight;
  walkEye = Number.isFinite(eyeHeight) && eyeHeight >= .7 && eyeHeight <= 2.5 ? eyeHeight : 1.55;
  walkFoot = walkEye + .035;
  // Keep the collision headroom when a project's viewing eye is lower.
  walkHead = Math.max(.12, 1.67 - walkEye);
  const contentUrl = assetUrl(base, project.scene);
  const [title, subtitle] = projectHeadings(project);
  el('title').textContent = title;
  el('subtitle').textContent = subtitle;
  document.title = title + ' | Pixelspaces';
  status('Loading ' + title + '…');
  graphics();
  const asset = await loadSplat(contentUrl);
  scene = new pc.Entity('Gaussian splat');
  const rotation = { supersplat: [0, 0, 180], z: [-90, 0, 0], y: [0, 0, 0] };
  scene.setEulerAngles(...(rotation[project.up] || rotation.y));
  scene.addComponent('gsplat', { asset, unified: true });
  app.root.addChild(scene);
  bounds = getBounds(asset);
  configureCrop();
  const c = bounds.min.clone().lerp(bounds.min, bounds.max, .5);
  const span = bounds.max.clone().sub(bounds.min);
  const size = Math.max(span.x, span.y, span.z, .1);
  introWave.set([c.x, c.z, 2 / Math.max(Math.hypot(span.x, span.z), .1)]);
  const height = Math.max(span.y, .1);
  const presentation = project.presentation;
  const explicitMax = presentation?.maxCutHeight > 0 ? presentation.maxCutHeight : null;
  const maxCut = explicitMax ?? Math.ceil(height * 20) / 20 + .05;
  const explicitOverview = Number.isFinite(presentation?.overviewCutHeight) ?
    Math.min(maxCut, Math.max(0, presentation.overviewCutHeight)) : null;
  home = { center: c, span, size, height, maxCut,
    overviewCut: explicitOverview ?? Infinity,
    introCut: explicitOverview ?? Number((height / 2).toFixed(2)),
    overview: {
    position: [c.x + size * .58, c.y + size * .75, c.z + size * 1.07], target: [c.x, c.y, c.z], fov: 49
  }};
  camera.camera.nearClip = .025;
  camera.camera.farClip = Math.max(200, size * 15);
  el('height').min = 0;
  el('height').max = home.maxCut;
  updateSettings(project.settings ? await getJson(assetUrl(base, project.settings)) : project.views || {});
  modeButtons.forEach(button => button.onclick = () => switchMode(button.dataset.mode));
  el('height').oninput = event => setCut(!explicitMax && Number(event.target.value) >= Number(event.target.max) ?
    Infinity : bounds.min.y + Number(event.target.value));
  const evening = presentation?.evening;
  if (cropView[0] > 0 && evening?.eye?.length === 3 && evening.eye.every(Number.isFinite) &&
      evening.lights?.length === 2 && evening.lights.every(light =>
        Array.isArray(light) && light.length === 4 && light.every(Number.isFinite) && light[3] > 0)) {
    eveningView.set(evening.eye, 1);
    eveningLights.set(evening.lights.flat());
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'evening';
    button.textContent = 'Evening';
    button.onclick = event => {
      eveningEnabled = !eveningEnabled;
      button.textContent = eveningEnabled ? 'Daytime' : 'Evening';
      button.classList.toggle('primary', eveningEnabled);
      if (event.detail > 0) canvas.focus({ preventScroll: true });
    };
    el('reset').before(button);
  }
  el('reset').onclick = () => { if (!modeFlight) setMode(mode); };
  el('stops').onchange = event => {
    if (modeFlight || !event.target.value) return;
    stopTour();
    goStop(Number(event.target.value));
  };
  el('tour').onclick = () => { if (!modeFlight) playTour(); };
  // Capture immediately after drawing so the normal framebuffer need not be preserved.
  el('image').onclick = () => app.once('postrender', () => canvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = slug + '.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }));
  el('fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el('experience').requestFullscreen();
    } catch { el('hint').textContent = 'Fullscreen is unavailable in this browser or embed.'; }
  };
  setupInputs();
  setMode('overview');
  status('');
  await revealScene(logoReady || playGifIntro(gif), reduceMotion);
  el('modes').hidden = el('controls').hidden = false;
  const walkButton = modeButtons.find(button => button.dataset.mode === 'walk');
  walkButton.title = 'This project needs collision files to enable Walk.';
  if (project.collision) {
    try {
      const occupancy = await loadCollision(base, project.collision);
      const start = locateWalkStart(occupancy);
      if (!start) throw new Error('No clear walk start near the opening camera.');
      collision = { occupancy, start };
      walkButton.disabled = false;
      walkButton.title = '';
      updateNavigationHint();
    } catch (error) {
      walkButton.title = error.message;
      el('hint').textContent = 'Walk unavailable. ' + error.message;
    }
  }
}

start().catch(error => {
  finishIntro();
  status(error.message);
  console.error(error);
});
