import { layerRing } from './oll';
import type { F2LSlotView } from './f2l-ui';

// SpeedCubeDB F2L 1–41, https://speedcubedb.com/a/3x3/F2L.
// Normalize the target to FR and a top corner to UFR. Rows give the
// direction of the white sticker: vertical, front, right. Columns are
// UF, UR, UB, UL with the front colour facing up, then facing out.
const bothUp = [
  [23,18, 17,24, 19,22, 21,20],
  [15,13,  1,11,  5, 9,  7, 3],
  [12, 2, 14,16,  4, 8, 10, 6],
] as const;
const cornerIn = [[25,26], [27,29], [30,28]] as const;
// An inserted edge is either correctly oriented or flipped.
const edgeIn = [[32,31], [33,35], [34,36]] as const;
const bothIn = [[undefined,37], [38,40], [39,41]] as const;

const face = (sticker:number) => Math.floor(sticker/9);

export function f2lNumber({corner,edge,solved}:F2LSlotView):number | undefined {
  if (solved || (!corner.inSlot && corner.zone !== 'top_layer') ||
      (!edge.inSlot && edge.zone !== 'top_layer')) return;

  const top = (face(corner.targetStickers[0]!) + 3) % 6;
  // Sticker order follows the engine's face table. Use a rotation, never
  // a reflection, to tell left and right cases apart in the other slots.
  const sides = layerRing(top,face(edge.targetStickers[0]!));
  const frontIndex = sides[1] === face(edge.targetStickers[1]!) ? 0 : 1;
  if (frontIndex) sides.unshift(sides.pop()!);

  const faces = corner.stickers.map(face);
  const offset = corner.inSlot ? 0 : sides.findIndex((side,i) =>
    faces.includes(side) && faces.includes(sides[(i+1)%4]!));
  const twist = faces[0] === sides[offset] ? 1 : faces[0] === sides[(offset+1)%4] ? 2 : 0;
  if (edge.inSlot) return (corner.inSlot ? bothIn : edgeIn)[twist][edge.oriented ? 0 : 1];

  const up = face(edge.stickers[frontIndex]!) === top;
  if (corner.inSlot) return cornerIn[twist][up ? 0 : 1];
  const side = face(edge.stickers[up ? 1-frontIndex : frontIndex]!);
  const position = (sides.indexOf(side) - offset + 4) % 4;
  return bothUp[twist][2*position + (up ? 0 : 1)];
}
