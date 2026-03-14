import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import PendingToolsStandalone from '../components/Personnel/PendingToolsStandalone';


const path = window.location.pathname;
const search = window.location.search;
const isStandalone = path === '/standalone-pendientes' || search.includes('standalone-pendientes');
const root = ReactDOM.createRoot(document.getElementById('root'));
if (isStandalone) {
  root.render(
    <React.StrictMode>
      <PendingToolsStandalone />
    </React.StrictMode>
  );
} else {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
