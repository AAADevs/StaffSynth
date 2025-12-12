/**
 * Vite plugin to remove console statements in production builds
 */
import type { Plugin } from 'vite';

export function removeConsole(): Plugin {
  return {
    name: 'remove-console',
    apply: 'build',
    transform(code, id) {
      // Only process JavaScript/TypeScript files
      if (!id.match(/\.(js|ts|jsx|tsx)$/)) {
        return null;
      }

      // Skip node_modules
      if (id.includes('node_modules')) {
        return null;
      }

      // Remove console statements in production
      if (process.env.NODE_ENV === 'production') {
        const consoleRegex = /console\.(log|debug|info|warn|error|trace|table|group|groupEnd|time|timeEnd|assert)\([^)]*\);?/g;
        const cleanedCode = code.replace(consoleRegex, '');
        
        if (cleanedCode !== code) {
          return {
            code: cleanedCode,
            map: null, // No source map for security
          };
        }
      }

      return null;
    },
  };
}

