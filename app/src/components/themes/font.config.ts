import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';

import { cn } from '@/lib/utils';

// IBM Plex: plain, precise and easy to read small, with tabular figures so
// stat columns line up.
const fontSans = IBM_Plex_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-sans'
});

const fontMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono'
});

export const fontVariables = cn(fontSans.variable, fontMono.variable);
