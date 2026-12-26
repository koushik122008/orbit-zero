export const NAV_ITEMS = [
  {
    id: 'dashboard',
    label: 'Main Dashboard',
    icon: 'globe',
    description: 'Interactive orbital view, launches, and screening alerts.',
  },
  {
    id: 'launch-satellite',
    label: 'Launch Satellite',
    icon: 'rocket',
    comingSoonSummary:
      'Design a custom payload trajectory and preview it on the globe. Every user-configured launch will be clearly marked as SIMULATED.',
    stageNote: 'Planned for a later stage',
  },
  {
    id: 'satellites',
    label: 'Satellites',
    icon: 'satellite',
    comingSoonSummary:
      'Live orbital propagation powered by cached CelesTrak GP JSON feeds (refreshed at most every 2 hours) and parsed with satellite.js.',
    stageNote: 'Planned for a later stage',
  },
  {
    id: 'debris',
    label: 'Debris',
    icon: 'debris',
    comingSoonSummary:
      'Tracked orbital debris shells and close-approach screening alerts calculated from cached GP JSON catalogs.',
    stageNote: 'Planned for a later stage',
  },
  {
    id: 'asteroids',
    label: 'Asteroids',
    icon: 'asteroid',
    comingSoonSummary:
      'Near-Earth object tracking sourced from NASA NeoWs with cached flyby windows and relative pass distances.',
    stageNote: 'Planned for a later stage',
  },
  {
    id: 'orbital-whale',
    label: 'Orbital Whale',
    icon: 'whale',
    comingSoonSummary:
      'An exploratory high-altitude visualization module for comparing large orbital mass, sweep corridors, and synthetic scenarios.',
    stageNote: 'Planned for a later stage',
  },
];
