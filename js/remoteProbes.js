import { buildProbe } from './probe.js';

function disposeGroup(group) {
  group.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) [].concat(o.material).forEach((m) => m.dispose());
  });
}

export function createRemoteProbeRenderer(scene) {
  const markers = new Map();

  function update(remoteProbes) {
    for (const [id, data] of remoteProbes) {
      let marker = markers.get(id);
      if (!marker) {
        marker = buildProbe(data.probeType);
        marker.rotation.y = Math.random() * Math.PI * 2;
        scene.add(marker);
        markers.set(id, marker);
      }
      marker.position.set(data.x, 0, data.z);
    }
    for (const [id, marker] of markers) {
      if (remoteProbes.has(id)) continue;
      scene.remove(marker);
      disposeGroup(marker);
      markers.delete(id);
    }
  }

  return { update };
}