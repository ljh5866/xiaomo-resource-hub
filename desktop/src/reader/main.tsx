import React from 'react';
import { createRoot } from 'react-dom/client';
import ReaderApp from './ReaderApp';
import ErrorBoundary from '../ErrorBoundary';
import './reader.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary where="reader">
      <ReaderApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
