import { createRoot } from 'react-dom/client';
import { App } from './App';
import { init } from './store';
import './studio.css';

init();
createRoot(document.getElementById('root')!).render(<App />);
