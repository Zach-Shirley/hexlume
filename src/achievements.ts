// Achievements: lasting goals with rewards. The list is data; main.ts awards them as things happen.
export interface Ach { id: string; name: string; text: string; reward?: string }

export const ACHS: Ach[] = [
  { id: 'tyrant', name: 'Kingslayer', text: 'Cut the Tyrant\'s last heart yourself', reward: 'Crown orb' },
  { id: 'tyrant-final', name: 'Last Stand', text: 'Beat the Tyrant when it comes back for the last stand' },
  { id: 'conquer', name: 'Total Victory', text: 'Own every hex of a map', reward: 'Sun orb' },
  { id: 'conquer-frenzy', name: 'Frenzy Conqueror', text: 'Own every hex in Frenzy' },
  { id: 'flawless', name: 'Flawless', text: 'Own every hex without using your revive' },
  { id: 'conquer-expert', name: 'Untouchable', text: 'Own every hex against Expert bots' },
  { id: 'half-frenzy', name: 'Half the World', text: 'Hold 50% of the map in Frenzy' },
  { id: 'big', name: 'Wide Open', text: 'Hold 25% of a Big map' },
  { id: 'cuts10', name: 'Executioner', text: 'Cut 10 rivals in one game' },
  { id: 'triple', name: 'Chain Reaction', text: 'Cut 3 rivals within 6 seconds' },
  { id: 'loop300', name: 'Landslide', text: 'Claim 300 hexes with one loop' },
  { id: 'expert3', name: 'Iron Nerve', text: 'Stay alive 3 minutes against Expert bots' },
  { id: 'blitz-hard', name: 'Blitz Champion', text: 'Win a Blitz round on Hard or Expert' },
  { id: 'teams-frenzy', name: 'Captain', text: 'Win a Teams round in Frenzy' },
  { id: 'beacons4', name: 'Lightkeeper', text: 'Hold all four beacons at once' },
  { id: 'daily10', name: 'Regular', text: 'Finish 10 daily challenges' },
];
export const PRISM_AT = 8; // achievements needed for the Prism orb
