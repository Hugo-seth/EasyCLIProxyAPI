import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AgentUsageDetailsTable } from '../components/AgentUsageDetailsTable';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Select } from '../components/Select';
import { SelectMenu } from '../components/SelectMenu';
import { useI18n } from '../i18n';
import { agentUsageDay, agentUsageSourceLabel, getAgentUsageDetails, type AgentUsageDetails } from '../services/agentUsage';
import { onAgentUsageSynced } from '../services/events';

const ranges = ['today', '7d', '30d', 'all'] as const;
type Range = typeof ranges[number];

function dateBounds(range: Range) {
  if (range === 'all') return {};
  const now = new Date();
  const days = range === 'today' ? 1 : range === '7d' ? 7 : 30;
  return { start: agentUsageDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1)), end: agentUsageDay(now) };
}

export function AgentUsageDetailsView({ refreshKey, onLoadingChange }: {
  refreshKey: number;
  onLoadingChange: (value: boolean) => void;
}) {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>('today');
  const [model, setModel] = useState('');
  const [source, setSource] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [data, setData] = useState<AgentUsageDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    const listener = onAgentUsageSynced(() => { if (active) setRevision((n) => n + 1); });
    void listener.catch(() => {});
    return () => { active = false; void listener.then((off) => off()).catch(() => {}); };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    onLoadingChange(true);
    void getAgentUsageDetails({ ...dateBounds(range), model, sources: source ? [source] : [], limit: size, offset: (page - 1) * size })
      .then((result) => {
        if (!active) return;
        const lastPage = Math.max(1, Math.ceil(result.total / size));
        if (page > lastPage) setPage(lastPage);
        else setData(result);
      })
      .catch((reason: unknown) => { if (active) setError(String(reason)); })
      .finally(() => { if (active) { setLoading(false); onLoadingChange(false); } });
    return () => { active = false; onLoadingChange(false); };
  }, [range, model, source, page, size, refreshKey, revision, onLoadingChange]);

  const choose = (setter: (value: string) => void, value: string) => { setter(value); setPage(1); };
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / size));
  // Keep the active value clearable even when a new range has no matching records.
  const options = (values: string[], active: string, all: string, label = (s: string) => s) => [
    { value: '', label: all }, ...Array.from(new Set([...values, active])).filter(Boolean).map((value) => ({ value, label: label(value) })),
  ];

  return <>
    <section className="panel surface-bare usage-filter-panel">
      <div className="usage-filter-row"><div className="usage-filter-group">
        <div className="usage-filter-item"><SelectMenu value={range} ariaLabel={t('usage.filter.timeRange')}
          options={ranges.map((value) => ({ value, label: t(value === 'today' ? 'usage.agentUsage.range.today' : `usage.range.${value}`) }))}
          onChange={(value) => { setRange(value as Range); setPage(1); }} /></div>
        <div className="usage-filter-item"><SelectMenu value={model} ariaLabel={t('usage.filter.model')}
          options={options(data?.models ?? [], model, t('usage.filter.allModels'))} onChange={(value) => choose(setModel, value)} /></div>
        <div className="usage-filter-item"><SelectMenu value={source} ariaLabel={t('usage.filter.source')}
          options={options(data?.sources ?? [], source, t('usage.filter.allSources'), agentUsageSourceLabel)} onChange={(value) => choose(setSource, value)} /></div>
      </div></div>
    </section>
    <section className="panel usage-events-panel usage-request-log" aria-label={t('usage.agentUsage.detailsTitle')} aria-busy={loading}>
      {error ? <Notice tone="error">{error}</Notice>
        : loading ? <EmptyState variant="compact">{t('usage.agentUsage.loading')}</EmptyState>
          : data?.items.length ? <AgentUsageDetailsTable rows={data.items} />
            : <EmptyState variant="compact" title={t('usage.empty')}>{t('usage.agentUsage.detailsEmptyHint')}</EmptyState>}
      {!loading && !error && data && data.total > 0 && <div className="usage-events-footer">
        <span className="usage-pagination-summary">{t('usage.events.rangeSummary', { start: data.offset + 1, end: data.offset + data.items.length, total: data.total })}</span>
        <div className="usage-pagination-controls">
          <Select className="usage-page-size-select" value={size} aria-label={t('usage.events.pageSize', { size })}
            onChange={(event) => { setSize(Number(event.currentTarget.value)); setPage(1); }}>
            {[20, 50, 100, 200].map((value) => <option key={value} value={value}>{t('usage.events.pageSize', { size: value })}</option>)}
          </Select>
          <div className="usage-pagination-right">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)} icon={<ChevronLeft size={14} aria-hidden="true" />}>{t('usage.previous')}</Button>
            <span className="usage-pagination-info">{page} / {pages}</span>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('usage.next')}<ChevronRight size={14} aria-hidden="true" /></Button>
          </div>
        </div>
      </div>}
    </section>
  </>;
}
