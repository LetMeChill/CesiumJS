import type { ReactNode } from 'react';
import {
  dongSelection,
  type PopulationData,
  type PopulationMonth,
  type PopulationSelection,
} from './populationData';
import { protectionReview } from './protectionReview';
import PolicyEvidencePanel from '../policy/PolicyEvidencePanel';

export default function ProtectionReviewPanel({
  data,
  month,
  onSelect,
  type,
  setType,
  children,
}: {
  data: PopulationData;
  month: PopulationMonth;
  onSelect: (selection: PopulationSelection) => void;
  type: 'heat_shelter' | 'shade';
  setType: (type: 'heat_shelter' | 'shade') => void;
  children: ReactNode;
}) {
  const rows = protectionReview(data, month, 'shade');
  return (
    <section className="control-section protection-review" aria-label="보호시설 확충 검토 순서">
      <h3>보호시설 확충 검토</h3>
      <label className="population-label" htmlFor="protection-review-type">
        검토할 정책
      </label>
      <select
        id="protection-review-type"
        value={type}
        onChange={(event) => setType(event.target.value as typeof type)}
      >
        <option value="heat_shelter">무더위쉼터</option>
        <option value="shade">그늘막</option>
      </select>
      {type === 'heat_shelter' ? (
        children
      ) : (
        <>
          <h4>그늘막 확충 참고 지역</h4>
          <p className="population-note">
            동 내 시설이 없는 곳을 먼저, 나머지는 시설 1곳당 65세 이상 인구가 많은 순서로
            표시합니다. 인구 기준월은 위 선택을 따릅니다.
          </p>
          <ol>
            {rows.slice(0, 3).map((row) => (
              <li key={row.dong.properties.dongCode}>
                <button type="button" onClick={() => onSelect(dongSelection(row.dong))}>
                  <strong>{row.dong.properties.dongName.replaceAll('·', '.')}</strong>
                  <span>
                    65세 이상 {row.olderPopulation.toLocaleString('ko-KR')}명 · 시설{' '}
                    {row.facilityCount}곳
                  </span>
                  <span>
                    {row.olderPerFacility === null
                      ? '동 내 등록 시설 없음'
                      : `시설 1곳당 ${Math.round(row.olderPerFacility).toLocaleString('ko-KR')}명`}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {!rows.length && <p className="population-note">현재 기준의 검토 대상이 없습니다.</p>}
          <p className="population-note">
            상위 3개 동의 참고 순서입니다. 수용인원·운영시간·보행 접근성은 반영하지 않았으며, 인구를
            30m 격자나 시설 주변에 배분하지 않습니다. 경계 시설은 둘 이상의 동에 포함될 수 있습니다.
          </p>
        </>
      )}
      <PolicyEvidencePanel policy={type === 'heat_shelter' ? 'heat-shelter' : 'shade'} />
    </section>
  );
}
