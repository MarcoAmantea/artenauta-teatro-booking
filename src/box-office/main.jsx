import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import BoxOffice from './BoxOffice';
import './box-office.css';

createRoot(document.getElementById('box-office-root')).render(
  <StrictMode><BoxOffice /></StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/botteghino-sw.js', { scope: '/botteghino/' })
    .catch(error => console.warn('Installazione botteghino', error));
}
