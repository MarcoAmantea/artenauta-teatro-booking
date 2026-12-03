const priority = [2, 1, 3, 0, 4, 5, 6];
const token = value => String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
const rowRank = row => priority.includes(row) ? priority.indexOf(row) : priority.length + row;

// Aisles and unavailable seats always interrupt an adjacent group.
// Numbered armchairs, including additional rows, precede supplementary chairs.
export function chooseBestSeats(map, count, unavailable = new Set()) {
  if (!Number.isInteger(count) || count < 1) return { seats: [], adjacent: false, insufficient: true };
  const blocked = new Set([...unavailable].map(token));
  const rows = map.map((row, r) => row.map((value, c) => {
    const id = token(value);
    return !id || blocked.has(id) || /^L-PMR[1-3]$/.test(id) ? null : {
      id, row: r, col: c, chair: /^S-/.test(id), rank: rowRank(r),
      distance: Math.abs(c - (row.length - 1) / 2),
    };
  }));
  const seats = rows.flat().filter(Boolean);
  if (seats.length < count) return { seats: [], adjacent: false, insufficient: true };
  const chairsNeeded = Math.max(0, count - seats.filter(s => !s.chair).length);
  const groups = [];
  for (const row of rows) {
    for (let start = 0; start <= row.length - count; start++) {
      const group = row.slice(start, start + count);
      if (group.some(s => !s) || group.filter(s => s.chair).length > chairsNeeded) continue;
      groups.push({
        seats: group,
        chairs: group.filter(s => s.chair).length,
        rank: group[0].rank,
        distance: group.reduce((sum, s) => sum + s.distance, 0),
      });
    }
  }
  groups.sort((a, b) => a.chairs - b.chairs || a.rank - b.rank || a.distance - b.distance || a.seats[0].col - b.seats[0].col);
  if (groups.length) return { seats: groups[0].seats.map(s => s.id), adjacent: true, insufficient: false };
  seats.sort((a, b) => Number(a.chair) - Number(b.chair) || a.rank - b.rank || a.distance - b.distance || a.col - b.col);
  return { seats: seats.slice(0, count).map(s => s.id), adjacent: false, insufficient: false };
}
