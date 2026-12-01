import { cn } from '@/lib/utils';
import { formatMetric, type Metric } from '../metrics';

/** A per-90 value with its percentile drawn as a thin bar underneath. */
export function MetricCell({
  metric,
  value,
  percentile
}: {
  metric: Metric;
  value: number | null;
  percentile: number | null;
}) {
  const hasPct = percentile !== null && percentile !== undefined;
  return (
    <div
      className='flex min-w-16 flex-col items-end gap-1'
      title={hasPct ? `${Math.round(percentile)}th percentile` : undefined}
    >
      <span className='text-sm tabular-nums'>{formatMetric(metric, value)}</span>
      {hasPct && (
        <span
          aria-hidden
          className='bg-muted relative h-1 w-full max-w-16 overflow-hidden rounded-full'
        >
          <span
            className={cn('bg-chart-1 absolute inset-y-0 left-0 rounded-full')}
            style={{ width: `${Math.max(2, percentile)}%` }}
          />
        </span>
      )}
    </div>
  );
}
