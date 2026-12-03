import officialLayout from '../../functions/diana-official-layout.json';

export const officialSeatMapKey = officialLayout.id;
export const getSeatMapKey = show => show?.seatMapKey === officialLayout.id ? officialLayout.id : "legacy";
export const hasOfficialSeatMap = show => getSeatMapKey(show) === officialLayout.id;
export const getSeatMapForShow = () => officialLayout.map;
export const flattenSeats = map => map.flat().filter(Boolean);
export const isAccessibleSeat = seat => officialLayout.accessibleSeats.includes(seat);

const plans = new WeakMap();

export function getSeatPlan(map) {
  if (plans.has(map)) return plans.get(map);

  const layout = officialLayout;
  const { geometry } = layout;
  const size = geometry;

  const rows = map.map((row, index) => {
    const label = layout.rowLabels[index] || String(index + 1);
    const [left, right, y, leftLabelX] = geometry.rowOrigins[index];
    const seats = [];
    let leftOffset = 0;
    let rightOffset = 0;
    row.forEach((id, column) => {
      if (!id) return;
      const x = (column < 13 ? left + leftOffset++ * size.seatPitch : right + rightOffset++ * size.seatPitch) + size.seatPitch / 2;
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
  return sectorId === 'left' ? { x: 0, width: 1086 } : { x: 1086, width: plan.width - 1086 };
}
