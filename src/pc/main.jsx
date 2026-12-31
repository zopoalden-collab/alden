import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import '../styles/app.css';
import './pc.css';
import AldenPC from './AldenPC.jsx';

document.documentElement.dataset.platform = 'pc';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AldenPC />
  </React.StrictMode>
);
