import type {
  DongFeature,
  PopulationData,
  PopulationMonth,
  ProtectionFacility,
} from './populationData';

export interface ProtectionReviewRow {
  dong: DongFeature;
  olderPopulation: number;
  facilityCount: number;
  olderPerFacility: number | null;
}

// A transparent planning indicator, not a clinical risk score or an AI recommendation.
export function protectionReview(
  data: PopulationData,
  month: PopulationMonth,
  type: ProtectionFacility['type'],
): ProtectionReviewRow[] {
  const counts = new Map<string, Set<string>>();
  for (const facility of data.facilities) {
    if (facility.type !== type) continue;
    for (const code of new Set(facility.dongCodes)) {
      let ids = counts.get(code);
      if (!ids) {
        ids = new Set();
        counts.set(code, ids);
      }
      ids.add(facility.facilityId);
    }
  }
  return data.dongs
    .map((dong) => {
      const olderPopulation = dong.properties.statistics[month].population65Plus;
      const facilityCount = counts.get(dong.properties.dongCode)?.size ?? 0;
      return {
        dong,
        olderPopulation,
        facilityCount,
        olderPerFacility: facilityCount ? olderPopulation / facilityCount : null,
      };
    })
    .filter((row) => row.olderPopulation > 0)
    .sort((a, b) => {
      if (!a.facilityCount || !b.facilityCount) {
        if (!a.facilityCount && b.facilityCount) return -1;
        if (a.facilityCount && !b.facilityCount) return 1;
        if (a.olderPopulation !== b.olderPopulation) return b.olderPopulation - a.olderPopulation;
      } else {
        const ratioOrder =
          b.olderPopulation * a.facilityCount - a.olderPopulation * b.facilityCount;
        if (ratioOrder) return ratioOrder;
      }
      return a.dong.properties.dongCode.localeCompare(b.dong.properties.dongCode);
    });
}
