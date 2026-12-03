import React from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../../src/i18n';
import { installBrowserMock } from '../../src/mocks/browserMock';
import { QuotaPage } from '../../src/pages/QuotaPage';
import { initializeWindowActivity } from '../../src/services/windowActivity';
import '../../src/styles/index.css';

installBrowserMock();
void initializeWindowActivity();
createRoot(document.getElementById('root')!).render(
  <I18nProvider><main className="content"><QuotaPage /></main></I18nProvider>,
);
