import { ArrowDown, ArrowUp, Brain, Database, DatabaseZap } from 'lucide-react';
import { useI18n } from '../i18n';
import { agentUsageSourceLabel, type AgentUsageDetailRow } from '../services/agentUsage';
import { calculateCacheReadRate, calculateGenerationSpeed, SPEED_MIN_GENERATION_MS } from '../services/usageMetrics';
import { formatDuration, formatUsageNumber } from '../services/usageNumber';
import './AgentUsageDetailsTable.css';

const hasNumber = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value);

const hasText = (value: string | null | undefined): value is string => Boolean(value?.trim());

function sampleSpeed({ outputTokens, generationMs, latencyMs, ttftMs, status }: AgentUsageDetailRow) {
  if (!hasNumber(outputTokens) || status === 'failed' || status === 'canceled') return null;
  const stream = generationMs ?? (hasNumber(latencyMs) && hasNumber(ttftMs) && ttftMs >= 0 ? latencyMs - ttftMs : null);
  const useStream = hasNumber(stream) && stream >= SPEED_MIN_GENERATION_MS && (!hasNumber(latencyMs) || stream <= latencyMs);
  const duration = useStream ? stream : latencyMs;
  if (!hasNumber(duration)) return null;
  const speed = calculateGenerationSpeed({ outputTokens, latencyMs: duration });
  return speed === null ? null : { speed, basis: useStream ? 'generation' as const : 'endToEnd' as const };
}

export function AgentUsageDetailsTable({ rows }: { rows: AgentUsageDetailRow[] }) {
  const { t, locale } = useI18n();
  if (!rows.length) return null;

  const hasModel = rows.some((row) => hasText(row.model));
  const hasSource = rows.some((row) => hasText(row.source));
  const hasTokens = rows.some((row) => [row.totalTokens, row.inputTokens, row.outputTokens, row.reasoningTokens].some(hasNumber));
  const hasCache = rows.some((row) => [row.cacheReadTokens, row.cacheCreationTokens].some(hasNumber));
  const hasCost = rows.some((row) => hasNumber(row.costUSD));
  const hasStatus = rows.some((row) => row.status != null);
  const hasTiming = rows.some((row) => [row.latencyMs, row.ttftMs, row.generationMs].some(hasNumber));
  const speeds = rows.map(sampleSpeed);
  const hasSpeed = speeds.some((item) => item !== null);
  const compact = (value: number) => formatUsageNumber(value, locale);
  const dates = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const times = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const costs = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits: 6 });
  const datePart = (timestamp: string) => {
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? '' : dates.format(date);
  };
  const timePart = (timestamp: string) => {
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? timestamp : times.format(date);
  };
  const metric = (value: number | null | undefined, label: string, tone: string, icon: React.ReactNode) => hasNumber(value) ? (
    <span className={`agent-detail-metric ${tone}`} title={`${label}: ${value.toLocaleString(locale)}`} aria-label={`${label}: ${value.toLocaleString(locale)}`}>
      {icon}{compact(value)}
    </span>
  ) : null;

  return (
    <div className="agent-detail-table-wrap" role="region" tabIndex={0} aria-label={t('usage.agentUsage.details')}>
      <table className="agent-detail-table">
        <thead><tr>
          <th scope="col">{t('usage.column.time')}</th>
          {hasModel ? <th scope="col">{t('usage.column.model')}</th> : null}
          {hasSource ? <th scope="col">{t('usage.column.source')}</th> : null}
          {hasStatus ? <th scope="col">{t('usage.column.result')}</th> : null}
          {hasTokens ? <th scope="col" className="agent-detail-total">{t('usage.column.tokens')}</th> : null}
          {hasCache ? <th scope="col">{t('usage.column.cache')}</th> : null}
          {hasTiming ? <th scope="col">{t('usage.column.latency')}</th> : null}
          {hasSpeed ? <th scope="col">{t('usage.column.speed')}</th> : null}
          {hasCost ? <th scope="col">{t('usage.column.cost')}</th> : null}
        </tr></thead>
        <tbody>{rows.map((row, index) => {
          const speed = speeds[index];
          const date = datePart(row.timestamp);
          const showDate = index === 0 || date !== datePart(rows[index - 1].timestamp);
          // Agent input excludes cache reads and writes; the rate is over all recorded prompt tokens.
          const cacheRate = hasNumber(row.inputTokens) && hasNumber(row.cacheReadTokens)
            ? calculateCacheReadRate({
              inputTokens: row.inputTokens + row.cacheReadTokens + (row.cacheCreationTokens ?? 0),
              cacheReadTokens: row.cacheReadTokens,
            }) : null;
          return <tr key={`${row.timestamp}-${row.source}-${index}`}>
            <td className="agent-detail-stacked" title={row.timestamp}><strong>{timePart(row.timestamp)}</strong>{date && showDate ? <small>{date}</small> : null}</td>
            {hasModel ? <td className="agent-detail-stacked">{hasText(row.model) ? <>
              <strong title={row.model}>{row.model}</strong>
              {hasText(row.reasoningEffort) ? <small title={`${t('usage.column.effort')}: ${row.reasoningEffort}`}>{row.reasoningEffort.trim()}</small> : null}
            </> : null}</td> : null}
            {hasSource ? <td>{agentUsageSourceLabel(row.source)}</td> : null}
            {hasStatus ? <td>{row.status ? <span className={`usage-result ${row.status}`}>
              <span className="usage-result-dot" aria-hidden="true" />{t(`usage.result.${row.status}`)}
            </span> : null}</td> : null}
            {hasTokens ? <td className="agent-detail-total">
              {hasNumber(row.totalTokens) ? <strong title={row.totalTokens.toLocaleString(locale)}>{compact(row.totalTokens)}</strong> : null}
              <div className="agent-detail-metrics">{metric(row.inputTokens, t('usage.column.input'), 'input', <ArrowUp size={11} aria-hidden="true" />)}</div>
              <div className="agent-detail-metrics">{metric(row.outputTokens, t('usage.column.output'), 'output', <ArrowDown size={11} aria-hidden="true" />)}{metric(row.reasoningTokens, t('usage.column.reasoning'), 'reasoning', <Brain size={11} aria-hidden="true" />)}</div>
            </td> : null}
            {hasCache ? <td className="agent-detail-stacked">
              {cacheRate !== null ? <strong title={t('usage.agentUsage.cacheHitRate')}>{cacheRate.toFixed(2)}%</strong> : null}
              <div className="agent-detail-metrics">{metric(row.cacheReadTokens, t('usage.token.cacheRead'), 'cache-read', <Database size={11} aria-hidden="true" />)}</div>
              <div className="agent-detail-metrics">{metric(row.cacheCreationTokens, t('usage.token.cacheCreation'), 'cache-write', <DatabaseZap size={11} aria-hidden="true" />)}</div>
            </td> : null}
            {hasTiming ? <td className="agent-detail-stacked">
              {hasNumber(row.latencyMs) ? <strong>{formatDuration(row.latencyMs, locale)}</strong> : null}
              {hasNumber(row.ttftMs) ? <small>{t('usage.latency.ttft')} {formatDuration(row.ttftMs, locale)}</small> : null}
              {!hasNumber(row.latencyMs) && hasNumber(row.generationMs) ? <small>{t('usage.agentUsage.generation')} {formatDuration(row.generationMs, locale)}</small> : null}
            </td> : null}
            {hasSpeed ? <td className="agent-detail-stacked">{speed ? <>
              <strong>{speed.speed.toFixed(1)} t/s</strong><small>{t(`usage.agentUsage.${speed.basis}`)}</small>
            </> : null}</td> : null}
            {hasCost ? <td className="agent-detail-stacked">{hasNumber(row.costUSD) ? <>
              <strong>{costs.format(row.costUSD)}</strong>
              {row.costEstimated != null ? <small>{t(row.costEstimated ? 'usage.cost.estimate' : 'usage.agentUsage.reportedCost')}</small> : null}
            </> : null}</td> : null}
          </tr>;
        })}</tbody>
      </table>
    </div>
  );
}
