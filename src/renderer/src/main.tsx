import React from 'react';
import { createRoot } from 'react-dom/client';
import { Widget } from './components/Widget';
import { Dashboard } from './components/Dashboard';
import './styles/global.css';
import '@fontsource/amatic-sc/latin-400.css';
import '@fontsource/amatic-sc/latin-700.css';
import './themes.css';
import './minimalist.css';
import './components/schedule.css';

document.documentElement.classList.toggle('widget-window', location.hash === '#widget');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{location.hash === '#widget' ? <Widget /> : <Dashboard />}</React.StrictMode>
);
