import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCourierVehicle } from '../game/courierVehicle.js';
import { loadRemasterVehicle, vehicleAssetUrl } from '../game/vehicleAssets.js';
import { disposeScene } from '../game/world.js';

export default function CourierPreview({ vehicleId = 'courier', color }) {
  const host = useRef(null);
  const previewRef = useRef(null);
  const latestColor = useRef(color);
  const [visibleVehicle, setVisibleVehicle] = useState(null);

  useEffect(() => {
    latestColor.current = color;
    const preview = previewRef.current;
    if (preview?.visual) {
      preview.visual.bodyMaterial.color.set(color);
      preview.render();
    }
  }, [color]);

  useEffect(() => {
    const el = host.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, .1, 60);
    const direction = new THREE.Vector3(6.4, 2.85, -7.5).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const target = new THREE.Vector3(0, .95, 0);
    let projectedCorners = [];
    let width = 0, height = 0;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      // Keep the PNG visible if another WebGL context is unavailable.
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    scene.add(new THREE.HemisphereLight('#dceaf7', '#77544c', 2.5));
    const sun = new THREE.DirectionalLight('#ffe5c1', 3.3);
    sun.position.set(5, 7, -4);
    scene.add(sun);
    const fill = new THREE.DirectionalLight('#e8f2ff', 1.2);
    fill.position.set(-5, 3, 5);
    scene.add(fill);
    const studio = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(studio, .04);
    scene.environment = environment.texture;
    scene.environmentIntensity = .55;
    studio.dispose();
    pmrem.dispose();

    const render = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      if (w !== width || h !== height) {
        width = w; height = h;
        renderer.setSize(w, h);
      }
      camera.aspect = w / h;
      const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * .88;
      const horizontal = vertical * camera.aspect;
      // Fit the vehicle's projected corners in both axes, including depth.
      const distance = projectedCorners.reduce((fit, point) => Math.max(
        fit, point.z + Math.max(Math.abs(point.x) / horizontal, Math.abs(point.y) / vertical),
      ), 1);
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const preview = {
      visual: null,
      render,
      clear() {
        if (this.visual) {
          scene.remove(this.visual.model);
          disposeScene(this.visual.model);
          this.visual = null;
        }
        renderer.domElement.style.visibility = 'hidden';
      },
      show(visual) {
        this.visual = visual;
        visual.bodyMaterial.color.set(latestColor.current);
        scene.add(visual.model);
        const bounds = new THREE.Box3().setFromObject(visual.model);
        bounds.getCenter(target);
        projectedCorners = [];
        visual.model.traverse(mesh => {
          if (!mesh.isMesh) return;
          const geometry = mesh.geometry;
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          const { min, max } = geometry.boundingBox;
          for (const x of [min.x, max.x]) {
            for (const y of [min.y, max.y]) {
              for (const z of [min.z, max.z]) {
                const offset = new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld).sub(target);
                projectedCorners.push(new THREE.Vector3(offset.dot(right), offset.dot(up), offset.dot(direction)));
              }
            }
          }
        });
        render();
        renderer.domElement.style.visibility = 'visible';
      },
    };
    previewRef.current = preview;
    renderer.domElement.style.visibility = 'hidden';
    el.appendChild(renderer.domElement);
    const observer = new ResizeObserver(render);
    observer.observe(el);
    return () => {
      previewRef.current = null;
      preview.clear();
      observer.disconnect();
      disposeScene(scene);
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    const preview = previewRef.current;
    setVisibleVehicle(null);
    if (!preview) return;
    let cancelled = false;
    preview.clear();
    const show = visual => {
      if (cancelled) {
        disposeScene(visual.model);
        return;
      }
      preview.show(visual);
      setVisibleVehicle(vehicleId);
    };
    loadRemasterVehicle(vehicleId, true).then(show).catch(error => {
      if (cancelled) return;
      console.warn('차고 차량 모델을 불러올 수 없습니다.', vehicleId, error);
      const fallback = createCourierVehicle(latestColor.current);
      fallback.model.scale.x = vehicleId === 'longhaul' ? 1.11 : vehicleId === 'switchback' ? .96 : 1;
      fallback.model.scale.z = vehicleId === 'longhaul' ? 1.08 : 1;
      show(fallback);
    });
    return () => { cancelled = true; };
  }, [vehicleId]);

  return (
    <div ref={host} className="garage-car-art courier-preview" role="img" aria-label="선택한 차량의 3D 미리 보기">
      <img
        src={vehicleAssetUrl(vehicleId, 'png', true)}
        alt=""
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', visibility: visibleVehicle === vehicleId ? 'hidden' : 'visible' }}
      />
    </div>
  );
}
