export class MapStageError extends Error {
  readonly stage: string;
  constructor(stage: string, cause: unknown) {
    super('Map stage failed', { cause });
    this.stage = stage;
    this.name = 'MapStageError';
  }
}
export function mapFailureMessage(error: unknown) {
  if (!(error instanceof MapStageError))
    return '브이월드 지도 실행을 준비하지 못했습니다. 잠시 후 새로고침해주세요.';
  if (error.stage === 'sdk-init')
    return '브이월드 3D 지도 초기화가 완료되지 않았습니다. 잠시 후 새로고침해주세요.';
  if (['dataset', 'region', 'grids', 'data-total'].includes(error.stage))
    return '지도에 필요한 지역·격자 자료를 가져오지 못했습니다. 잠시 후 새로고침해주세요.';
  return '지도 표시용 이미지 자료를 불러오지 못했습니다. 잠시 후 새로고침해주세요.';
}
// User Timing만 기록하며 좌표·인증키·개별 관측값은 기록하지 않는다.
export async function measureMapStage<T>(name: string, task: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await task();
  } catch (error) {
    // Preserve the innermost failed stage; never log request URLs or authentication values.
    throw error instanceof MapStageError ? error : new MapStageError(name, error);
  } finally {
    performance.measure(`urban-heat:${name}`, { start, end: performance.now() });
  }
}
