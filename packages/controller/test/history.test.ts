import { expect, it, vi } from 'vitest';
import { Cube } from '@rubik/engine';
import { CubeController } from '../src/index.js';

function fixture() {
  const display = {isAnimating:false,setSize:vi.fn(),setState:vi.fn(),enqueueMove:vi.fn(),enqueueMoves:vi.fn(),dispose:vi.fn()};
  const controller = new CubeController(display);
  controller.applyMove('B', 10);
  display.setState.mockClear();
  const replaced = vi.fn(), moved = vi.fn();
  controller.onStateReplaced(replaced);
  controller.onMoveApplied(moved);
  return {controller, display, replaced, moved};
}

const history = {version:1,scrambleMoves:['R','D'],userMoves:["R'",'x','y2','z']};

it('restores history once without replaying competition events',()=>{
  const {controller,display,replaced,moved} = fixture();
  expect(controller.loadHistory(history)).toBe(true);
  const expected = new Cube().applyMoves("R D R' x y2 z");
  expect(controller.cube.state).toEqual(expected.state);
  expect(display.setState).toHaveBeenCalledExactlyOnceWith(expected.state);
  expect(replaced).toHaveBeenCalledTimes(1);
  expect(moved).not.toHaveBeenCalled();
  expect(controller.lastInput).toBeUndefined();
});

it('rejects malformed histories and locked, timed or busy sessions atomically',()=>{
  const {controller,display,replaced,moved} = fixture();
  const before = controller.cube, last = controller.lastInput;
  for (const input of [null, before.toString(), {version:1}, {...history,version:2},
    {...history,userMoves:['R','bogus']}, {...history,userMoves:[1]},
    {...history,userMoves:Array(2000).fill('U')}, {...history,scrambleMoves:[before.toString()]}]) {
    expect(controller.loadHistory(input)).toBe(false);
  }
  controller.lockInput('COACH_DEMO_PLAYING');
  expect(controller.loadHistory(history)).toBe(false);
  controller.unlockInput('COACH_DEMO_PLAYING');
  controller.setMoveGate(()=>true);
  expect(controller.loadHistory(history)).toBe(false);
  controller.setMoveGate(undefined);
  display.isAnimating=true;
  expect(controller.loadHistory(history)).toBe(false);
  expect(display.setState).not.toHaveBeenCalled();
  expect(controller.cube.equals(before)).toBe(true);
  expect(controller.lastInput).toBe(last);
  expect(replaced).not.toHaveBeenCalled();
  expect(moved).not.toHaveBeenCalled();
  controller.setSize(4);
  expect(controller.loadHistory(history)).toBe(false);
});
