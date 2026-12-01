import type { ReactNode } from 'react';
import PolicyEvidencePanel from '../policy/PolicyEvidencePanel';
export default function ProtectionReviewPanel({
  type,
  setType,
  children,
}: {
  type: 'heat_shelter' | 'shade';
  setType: (type: 'heat_shelter' | 'shade') => void;
  children: ReactNode;
}) {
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
      {children}
      <PolicyEvidencePanel policy={type === 'heat_shelter' ? 'heat-shelter' : 'shade'} />
    </section>
  );
}
