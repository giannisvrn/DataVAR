import type { SearchParams } from 'nuqs/server';
import PageContainer from '@/components/layout/page-container';
import PlayerSearch from '@/features/players/components/player-search';
import { playerSearchCache } from '@/lib/searchparams';

export const metadata = {
  title: 'Players'
};

export default async function Page(props: { searchParams: Promise<SearchParams> }) {
  playerSearchCache.parse(await props.searchParams);

  return (
    <PageContainer
      pageTitle='Players'
      pageDescription='Per-90 numbers and percentiles against players in the same position. Percentiles cover the four complete 2015/16 leagues, for players with 900 or more minutes.'
    >
      <PlayerSearch />
    </PageContainer>
  );
}
