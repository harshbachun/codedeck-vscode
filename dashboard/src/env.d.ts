declare module '*.css';
// Built-in look (iPadOS theme), compiled at build time by dashboard/vite.config.ts.
declare module 'virtual:tc-default-design' {
  export const css: string;
  export const attrs: Record<string, string>;
}
