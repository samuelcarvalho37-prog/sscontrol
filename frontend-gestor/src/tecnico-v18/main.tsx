import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TecnicoApp } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TecnicoApp />
  </StrictMode>,
);
