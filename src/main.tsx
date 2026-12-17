import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { injectTheme } from 'aws-cdk-blocks/theme';
import { I18nProvider } from './i18n';
import { App } from './App';
import './styles.css';

injectTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
