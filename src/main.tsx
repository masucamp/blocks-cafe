import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { injectTheme } from 'aws-cdk-blocks/theme';
import { I18nProvider } from './i18n';
import { App } from './App';
// Noto Sans for every UI language, served from the app itself (no font CDN).
// Each package splits its glyphs by unicode-range, so a page downloads only what it shows.
import '@fontsource-variable/noto-sans';
import '@fontsource-variable/noto-sans-jp';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/noto-sans-kr';
import './styles.css';

injectTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
