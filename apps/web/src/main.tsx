import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Pwa } from './sincronizacion/Pwa';
import { App } from './carcasa/App';
import './style.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Pwa />
      <App />
    </BrowserRouter>
  </StrictMode>,
);
