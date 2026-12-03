import legacyLayout from '../../functions/auditorium-layout.json';
import officialLayout from '../../functions/diana-official-layout.json';

export const officialSeatMapKey = officialLayout.id;
export const getSeatMapKey = show => show?.seatMapKey === officialLayout.id ? officialLayout.id : legacyLayout.id;
export const getSeatMapForShow = show => getSeatMapKey(show) === officialLayout.id ? officialLayout.map : legacyLayout.map;
export const flattenSeats = map => map.flat().filter(Boolean);
export const isAccessibleSeat = seat => officialLayout.accessibleSeats.includes(seat);

const plans = new WeakMap();

export function getSeatPlan(map) {
  if (plans.has(map)) return plans.get(map);

  const layout = map === officialLayout.map ? officialLayout : legacyLayout;
  const { geometry } = layout;
  const columns = Math.max(1, ...map.map(row => row.length));
  const size = geometry || {
    width: columns * 42 + 80, height: map.length * 38 + 120,
    seatWidth: 37, seatHeight: 34, seatPitch: 42, stageY: 28,
    stageX: columns * 21 + 40, stageWidth: columns * 34,
    entranceY: map.length * 38 + 88, rightLabelX: columns * 42 + 58,
  };

  const rows = map.map((row, index) => {
    const label = layout.rowLabels[index] || String(index + 1);
    const [left, right, y, leftLabelX] = geometry?.rowOrigins[index] || [0, 0, index * 38 + 67, 21];
    const seats = [];
    let leftOffset = 0;
    let rightOffset = 0;
    row.forEach((id, column) => {
      if (!id) return;
      const x = geometry
        ? (column < 13 ? left + leftOffset++ * size.seatPitch : right + rightOffset++ * size.seatPitch) + size.seatPitch / 2
        : 40 + (column + 0.5) * size.seatPitch;
      seats.push({ id, column, x, y, accessible: isAccessibleSeat(id) });
    });
    return { label, y, leftLabelX, seats };
  });
  const plan = { ...size, rows, layout };
  plans.set(map, plan);
  return plan;
}

export function getSeatView(plan, sectorId) {
  if (sectorId === 'all') return { x: 0, width: plan.width };
  const sector = plan.layout.sectors.find(({ id }) => id === sectorId);
  if (!sector) return { x: 0, width: plan.width };
  if (!plan.layout.provisional) return sectorId === 'left' ? { x: 0, width: 1086 } : { x: 1086, width: plan.width - 1086 };
  const x = 17 + sector.start * plan.seatPitch;
  return { x, width: (sector.end - sector.start) * plan.seatPitch + 46 };
}
