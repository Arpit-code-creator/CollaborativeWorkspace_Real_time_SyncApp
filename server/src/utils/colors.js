export const COLLABORATOR_COLORS = [
  '#4F46E5', // Indigo
  '#0D9488', // Teal
  '#E11D48', // Rose
  '#D97706', // Amber
  '#7C3AED', // Violet
  '#0284C7', // Sky
  '#059669', // Emerald
  '#DC2626', // Red
  '#C026D3', // Fuchsia
  '#EA580C'  // Orange
];

const GUEST_FIRST_NAMES = [
  'Maya', 'Arjun', 'Elena', 'Noah', 'Priya', 'Lucas',
  'Sora', 'Zain', 'Chloe', 'Rohan', 'Hannah', 'Mateo',
  'Nadia', 'Leo', 'Ananya', 'Ethan'
];

const GUEST_LAST_NAMES = [
  'Lin', 'Patel', 'Rossi', 'Kim', 'Sharma', 'Meyer',
  'Tanaka', 'Ali', 'Brooks', 'Iyer', 'Chen', 'Silva'
];

export function pickColor(index = 0) {
  return COLLABORATOR_COLORS[Math.abs(index) % COLLABORATOR_COLORS.length];
}

export function randomGuestProfile(seedIndex = Math.floor(Math.random() * 1000)) {
  const first = GUEST_FIRST_NAMES[Math.abs(seedIndex) % GUEST_FIRST_NAMES.length];
  const last = GUEST_LAST_NAMES[Math.abs(seedIndex * 7 + 3) % GUEST_LAST_NAMES.length];
  const color = pickColor(seedIndex);
  return { name: `${first} ${last}`, avatarColor: color };
}
