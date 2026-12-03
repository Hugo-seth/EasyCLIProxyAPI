import { useI18n } from '../i18n';
import { codexCreditBalance, type QuotaState } from '../services/quotaService';

// Usage-value reference, not a cash balance or a region-specific purchase price.
// https://learn.chatgpt.com/docs/pricing
const CREDITS_PER_USD = 25;

export function CodexCreditBalance({ quota }: { quota: QuotaState }) {
  const { locale, t } = useI18n();
  if (quota.status === 'loading' || quota.status === 'error') return null;
  const credits = codexCreditBalance(quota.creditBalance);
  if (!quota.creditsUnlimited && credits === undefined) return null;
  const usd = new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 0, maximumFractionDigits: 0,
  });
  return (
    <small className="credential-credit-balance" title={credits !== undefined && !quota.creditsUnlimited
      ? t('ui.credQuota.creditEstimateTip', { credits, rate: CREDITS_PER_USD }) : undefined}>
      {t('quota.creditBalance')} {quota.creditsUnlimited ? t('quota.creditUnlimited') : `≈ ${usd.format(Number(credits) / CREDITS_PER_USD)}`}
    </small>
  );
}
