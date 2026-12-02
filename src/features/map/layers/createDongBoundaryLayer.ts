import type { Viewer } from 'cesium';
import type { DongFeature } from '../../population/populationData';
type Runtime = typeof import('cesium');
export function createDongBoundaryLayer(C: Runtime, viewer: Viewer) {
  const source = new C.CustomDataSource('quick-dong-boundary');
  void viewer.dataSources.add(source);
  function update(dong: DongFeature | null, focus = false) {
    source.entities.removeAll();
    source.show = !!dong;
    if (dong) {
      const points = [];
      for (const [polygonIndex, polygon] of dong.geometry.coordinates.entries())
        for (const [ringIndex, ring] of polygon.entries()) {
          const positions = C.Cartesian3.fromDegreesArray(ring.flat());
          points.push(...positions);
          source.entities.add({
            id: `quick-dong:${dong.properties.dongCode}:${polygonIndex}:${ringIndex}`,
            name: dong.properties.dongName,
            polyline: {
              positions,
              width: 8,
              clampToGround: true,
              material: C.Color.fromCssColorString('#0066ff'),
            },
          });
        }
      if (focus && points.length) {
        const sphere = C.BoundingSphere.fromPoints(points);
        viewer.camera.cancelFlight();
        viewer.camera.lookAtTransform(C.Matrix4.IDENTITY);
        viewer.camera.flyToBoundingSphere(sphere, {
          duration: 0.8,
          offset: new C.HeadingPitchRange(0, -0.9, Math.max(2000, sphere.radius * 3.2)),
        });
      }
    }
    viewer.scene.requestRender();
  }
  return {
    update,
    destroy: () => {
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
