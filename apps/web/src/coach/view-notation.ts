import { displayMove3x3, inverseViewMove } from '@rubik/renderer';

export type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
export type ViewFaces = Readonly<Record<FaceName, FaceName>>;

export const IDENTITY_VIEW: ViewFaces = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };

export function viewFacesKey(faces?: ViewFaces): string {
  if (!faces) return 'URFDLB';
  return faces.U + faces.R + faces.F + faces.D + faces.L + faces.B;
}

/** Convert an engine move into viewer-relative key notation without mutating engine history. */
export function formatViewMove(move: string, faces?: ViewFaces): string {
  const canonical = displayMove3x3(move);
  if (!faces || viewFacesKey(faces) === 'URFDLB') return canonical;
  return displayMove3x3(inverseViewMove(canonical, faces as Record<FaceName, FaceName>));
}

/** Format the recovery status prompt using the viewer's current camera orientation. */
export function formatRecoveryStatus(
  stage: string,
  firstEngineMove: string,
  lang: 'vi' | 'en',
  faces?: ViewFaces,
): string {
  const stageLabel = stage === 'cross' ? 'Cross' : stage.toUpperCase();
  const next = formatViewMove(firstEngineMove, faces);
  return lang === 'vi'
    ? `Khôi phục ${stageLabel} · Đi ${next} rồi theo kế hoạch dưới khối.`
    : `Recover ${stageLabel} · Play ${next}, then follow the plan below.`;
}

/** Format visible LL Trainer hint clusters using the viewer's current camera orientation. */
export function formatLLVisibleMoves(
  clusters: readonly (readonly string[])[],
  shownCount: number,
  faces?: ViewFaces,
): string {
  return clusters
    .slice(0, Math.max(0, shownCount))
    .map(chunk => chunk.map(move => formatViewMove(move, faces)).join(' '))
    .join('  ·  ');
}
