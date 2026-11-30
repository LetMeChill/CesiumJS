import type { Cartesian2, Viewer } from 'cesium';
import type { ShelterCandidate } from '../../population/shelterPriorities';
export interface ShelterCandidateLayerCommand {
  type: 'shelter-candidates';
  visible: boolean;
  candidates: ShelterCandidate[];
  selected: ShelterCandidate[];
  focusedId: string | null;
}
type Runtime = typeof import('cesium');
export function createShelterCandidateLayer(
  C: Runtime,
  viewer: Viewer,
  onSelect: (id: string) => void,
) {
  const source = new C.CustomDataSource('shelter-candidates');
  source.show = false;
  void viewer.dataSources.add(source);
  let ids = new Set<string>();
  function update(command: ShelterCandidateLayerCommand) {
    source.show = command.visible;
    source.entities.removeAll();
    ids = new Set();
    if (command.visible) {
      const selectedIds = new Set(command.selected.map((c) => c.candidateId));
      const candidates = new Map(
        [...command.candidates, ...command.selected].map((c) => [c.candidateId, c]),
      );
      for (const candidate of candidates.values()) {
        if (
          !Number.isFinite(candidate.longitude) ||
          candidate.longitude < 126 ||
          candidate.longitude > 127 ||
          !Number.isFinite(candidate.latitude) ||
          candidate.latitude < 37 ||
          candidate.latitude > 38
        )
          continue;
        ids.add(candidate.candidateId);
        const selected = selectedIds.has(candidate.candidateId);
        const focused = command.focusedId === candidate.candidateId;
        const rank =
          command.candidates.findIndex((c) => c.candidateId === candidate.candidateId) + 1;
        const color = selected ? '#007d73' : '#7950a1';
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="42" viewBox="0 0 36 42"><path d="M18 2 34 18 18 39 2 18Z" fill="${color}" stroke="${focused ? '#ffdf70' : '#ffffff'}" stroke-width="3"/><text x="18" y="23" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="bold" fill="white">${selected ? '✓' : rank}</text></svg>`;
        source.entities.add({
          id: `shelter-candidate:${candidate.candidateId}`,
          name: candidate.name,
          position: C.Cartesian3.fromDegrees(candidate.longitude, candidate.latitude),
          billboard: {
            image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
            width: focused ? 36 : 30,
            height: focused ? 42 : 35,
            verticalOrigin: C.VerticalOrigin.BOTTOM,
            heightReference: C.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
      }
    }
    viewer.scene.requestRender();
  }
  function handleClick(position: Cartesian2) {
    if (!source.show) return false;
    const picked = viewer.scene.pick(position) as { id?: { id?: string } } | undefined;
    const entityId = picked?.id?.id;
    if (typeof entityId !== 'string' || !entityId.startsWith('shelter-candidate:')) return false;
    const id = entityId.slice('shelter-candidate:'.length);
    if (!ids.has(id)) return false;
    onSelect(id);
    return true;
  }
  return {
    update,
    handleClick,
    destroy: () => {
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
