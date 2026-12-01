export type PolicyId = 'green-roof' | 'street-trees' | 'heat-shelter' | 'shade';
export interface PolicySource {
  citation: string;
  finding: string;
  quantity: string;
  context: string;
  url?: string;
}
export interface PolicyEvidence {
  name: string;
  purpose: string;
  scale: string;
  conditions: string[];
  interpretation: string;
  sources: PolicySource[];
}

// Policy literature describes evidence and conditions. It never supplies model coefficients.
export const POLICY_CATALOG: Record<PolicyId, PolicyEvidence> = {
  'green-roof': {
    name: '옥상녹화',
    purpose: '옥상 식생 조성을 통한 지표면 열환경 개선',
    scale: '선택 격자 안에서 전달 자료에 포함된 대상 옥상 면적의 100%를 적용합니다.',
    conditions: [
      '옥상 구조안전·방수·배수·실제 설치 가능 여부는 현장 확인이 필요합니다.',
      '서울시 과거 사업의 65㎡ 조건을 미추홀구의 적용 기준으로 사용하지 않습니다.',
    ],
    interpretation:
      '논문의 관측값은 개별 지역·시점의 사례입니다. 여러 연구의 값을 합친 범위가 아니며, 화면의 10~90분위 예측 범위와 구분합니다.',
    sources: [
      {
        citation: 'Dong 외 (2020), Journal of Cleaner Production 255, 120152',
        quantity: '위성 지표면온도',
        finding:
          '샤먼섬 사례에서 녹화 지붕과 섬 평균의 온도 차이가 0.91℃ 줄어든 것으로 보고했습니다.',
        context:
          '녹화 지붕과 지역 평균의 상대 차이 변화입니다. 1,000㎡당 0.4℃라는 사례 값을 격자별 고정 계산식이나 주변 100m 효과로 적용하지 않습니다.',
        url: 'https://doi.org/10.1016/j.jclepro.2020.120152',
      },
      {
        citation: 'Yan 외 (2025), Sustainable Cities and Society 130',
        quantity: '위성 지표면온도',
        finding:
          '제공 자료는 시안의 녹화 지붕과 비교 지붕 사이에 평균 2.49℃ 차이가 있었다고 정리했습니다.',
        context:
          '녹화 지붕 모두에서 냉각이 나타난 것은 아닙니다. 세부 수치·관측 조건은 제공 자료 요약이며, 미추홀구 예측값으로 사용하지 않습니다.',
        url: 'https://www.sciencedirect.com/science/article/pii/S2210670725004196',
      },
      {
        citation: '장진·오충 (2011), 춘계학술대회 논문집 p.165',
        quantity: '지붕 표면온도·기온',
        finding: '제공 자료상 표면온도 평균 차이는 4.3~8.2℃, 기온 평균 차이는 0.6~0.8℃입니다.',
        context:
          '서울의 소수 건물을 비교한 사례입니다. 두 온도 종류를 LST 예측과 혼합하지 않습니다.',
      },
    ],
  },
  'street-trees': {
    name: '가로수 식재',
    purpose: '수관의 그늘과 증발산을 통한 지표면 열환경 개선',
    scale:
      '현재 전달 자료의 26개 격자에서 정해진 최대 식재량과 순증 수관 면적을 사용합니다. 이웃 격자도 영향을 받을 수 있습니다.',
    conditions: [
      '실제 식재는 보도·도로 폭, 지하·지상 시설물, 주변 건물 높이와 통풍 조건 확인이 필요합니다.',
      '현재 식재량은 시연용 추정치입니다. 다 자란 나무의 수관면적을 새로 심는 나무의 면적으로 바꾸어 넣지 않습니다.',
    ],
    interpretation:
      '수관은 포장 위를 덮을 수도 있으므로 수관 증가를 불투수 포장의 실제 제거로 해석하지 않습니다. 기존 모델 입력 변환을 유지하며 논문 계수를 덧붙이지 않습니다.',
    sources: [
      {
        citation: '서성혁·정태열 (2026), 한국조경학회지 54(2), Table 1·3',
        quantity: '성목 수관면적',
        finding:
          '은행나무 43.9㎡, 왕벚나무 67.0㎡, 양버즘나무 76.7㎡의 평균 수관면적을 보고했습니다.',
        context:
          '대구 달서구의 약 40~46년생 911그루 자료입니다. 신규 식재 면적·효과를 보장하지 않으며 수관 중복과 격자 밖 면적도 고려해야 합니다.',
        url: 'https://doi.org/10.9715/KILA.2026.54.2.076',
      },
      {
        citation: 'Quan 외 (2025), Urban Forestry & Urban Greening 113',
        quantity: '인구의 고온 노출',
        finding: '제공 자료는 베이징 수관 확대 시나리오의 주간 고온 노출 감소를 정리했습니다.',
        context:
          '노출 시간·인구를 결합한 결과를 ℃ 저감량으로 바꾸지 않습니다. 미추홀구의 행정동 주민등록인구와도 다른 자료입니다.',
        url: 'https://www.sciencedirect.com/science/article/pii/S1618866725003541',
      },
      {
        citation: '김원주 외 (2024), 서울연구원 2022-PR-41, 표 4-21',
        quantity: '기온',
        finding: '제공 자료상 교목 1열·2열 등의 평균 차이는 0.56~1.30℃입니다.',
        context: '서울의 하루 관측이며, 미추홀구의 위성 LST 예측 계수로 적용하지 않습니다.',
      },
    ],
  },
  'heat-shelter': {
    name: '무더위쉼터',
    purpose: '더위를 피할 수 있는 실내 휴식 공간의 접근성 확보',
    scale:
      '후보 47곳 중 기존·선택 쉼터 보행권을 제외한 신규 고온 수혜 점수로 최대 10곳을 추천합니다.',
    conditions: [
      '운영시간, 현재 개방 여부, 보행 접근성과 실제 수용능력을 확인해야 합니다.',
      '수용인원 누락을 0명으로 처리하지 않습니다. 시설 수를 실제 보호 인원으로 환산하지 않습니다.',
    ],
    interpretation:
      '보행망 600m 안의 신규 수혜 주민에게 온도 구간별 1·2·3점, 65세 이상은 2·4·6점을 적용합니다. 설치 적합성이나 LST 저감량을 예측하는 점수는 아닙니다.',
    sources: [],
  },
  shade: {
    name: '그늘막',
    purpose: '야외 대기·이동 중 직사광선 노출을 줄일 수 있는 그늘 제공',
    scale:
      '횡단보도 대기 지점의 승하차·온도·고령 추정 인구·기존 그늘막 거리를 합산해 최대 10개 횡단보도를 추천합니다.',
    conditions: [
      '실제 설치 위치는 횡단보도·정류장·보행 동선·설치 여건 확인 후 결정해야 합니다.',
      '현재 자료에 없는 차양 면적·이용 인원·운영시간은 추정하지 않습니다.',
    ],
    interpretation:
      '300m·500m는 시설 탐색용 직선거리입니다. 공식 설치 간격, 보행권, 보호 인구 범위 또는 온도 저감 반경으로 사용하지 않습니다.',
    sources: [],
  },
};
