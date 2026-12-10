import { createRoot } from 'react-dom/client';
import { css as defaultCss, attrs as defaultAttrs } from 'virtual:tc-default-design';
import { App } from './App';
import { client } from './client';
import './styles.css';
import './design/variants.css';
import { inStudioFrame } from './design/useDesignLayout';
import { startSystemBars } from './systemBars';

const studio = inStudioFrame();

// The built-in iPadOS look (compiled at build time). Inside the Design Studio frame the studio's own
// runtime applies the design being edited instead, so "Original" there still means the baseline CSS.
if (!studio) {
  const style = document.createElement('style');
  style.id = 'tc-design';
  style.textContent = defaultCss;
  document.head.appendChild(style); // last in <head>, so it wins ties against the app stylesheet
  for (const [k, v] of Object.entries(defaultAttrs)) document.documentElement.setAttribute(k, v);
  document.documentElement.setAttribute('data-tc-scheme', 'dark'); // styles.css: dark code colours in both schemes
}

client.start();
createRoot(document.getElementById('root')!).render(<App />);
// Tablet status and navigation bars follow the colours at the app's top and bottom edges.
startSystemBars();

// Design studio (PC simulator only): the runtime is a separate lazy chunk that is never fetched elsewhere.
if (studio) void import('./design/runtime').then((m) => m.startDesignRuntime());
