// What the captain says under "Your shot". He only repeats what both players can
// already see, so he never gives away where a ship is.
import { coord, shipCells } from './boardView.js';

/** `shot` is the latest shot:result, or null when there has not been one yet. */
export function captainLine({ shot, state, myShips, myTurn }) {
  if (!shot) return myTurn ? 'Pick a square in their waters.' : 'Stand by, gunners.';
  const { row, col, outcome, sunkShip } = shot;
  const square = coord(row, col);
  if (shot.shooterId === state.youId) {
    const left = state.enemy.shipsRemaining;
    if (sunkShip) return left ? `We sank their ${sunkShip.name}! ${left} to go.` : 'That was the last of them!';
    return outcome === 'hit' ? `We hit something at ${square}!` : `Only water at ${square}.`;
  }
  if (sunkShip) return state.you.shipsRemaining ? `They sank our ${sunkShip.name}.` : 'We are going down!';
  if (outcome === 'miss') return `They missed at ${square}.`;
  const struck = myShips.find((ship) => shipCells(ship, ship.length).some((c) => c.row === row && c.col === col));
  return `They hit our ${struck?.name ?? 'fleet'} at ${square}.`;
}
