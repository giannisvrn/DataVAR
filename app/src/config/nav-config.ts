import { NavGroup } from '@/types';

/** Sidebar and Cmd+K navigation. */
export const navGroups: NavGroup[] = [
  {
    label: 'Scouting',
    items: [
      {
        title: 'Players',
        url: '/players',
        icon: 'playerSearch',
        shortcut: ['p', 'p'],
        isActive: false,
        items: []
      }
    ]
  }
];
