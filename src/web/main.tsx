import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles.css';
import { App } from './App.tsx';
import { LangProvider } from './lang.tsx';
import { store } from './net.ts';
import { PrefsProvider } from './prefs-context.tsx';

store.start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <PrefsProvider>
        <App />
      </PrefsProvider>
    </LangProvider>
  </StrictMode>,
);
