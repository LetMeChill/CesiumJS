import { POLICY_CATALOG, type PolicyId } from './policyCatalog';
import './PolicyEvidencePanel.css';

export default function PolicyEvidencePanel({ policy }: { policy: PolicyId }) {
  const evidence = POLICY_CATALOG[policy];
  return (
    <details className="policy-evidence-panel">
      <summary>{evidence.name} 근거와 적용 조건</summary>
      <p>{evidence.purpose}</p>
      <p>{evidence.scale}</p>
      <ul>
        {evidence.conditions.map((condition) => (
          <li key={condition}>{condition}</li>
        ))}
      </ul>
      {evidence.sources.length > 0 && (
        <>
          <h4>참고 연구 사례</h4>
          <ul>
            {evidence.sources.map((source) => (
              <li key={source.citation}>
                <strong>{source.quantity}</strong> · {source.finding}
                <p>{source.context}</p>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.citation}
                  </a>
                ) : (
                  <span>{source.citation} · 제공 자료 요약</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <p>{evidence.interpretation}</p>
    </details>
  );
}
