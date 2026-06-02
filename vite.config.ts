import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { removeConsole } from "./vite-plugin-remove-console";

// Suppress PostCSS warning about missing 'from' option
// This is a known issue with Tailwind CSS v3 and doesn't affect functionality
const originalWarn = console.warn;
console.warn = (...args: any[]) => {
  const message = args.join(' ');
  if (message.includes('PostCSS plugin did not pass the `from` option')) {
    return; // Suppress this specific warning
  }
  originalWarn.apply(console, args);
};

export default defineConfig({
  plugins: [
    react(),
    removeConsole(), // Remove console statements in production
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    sourcemap: false, // Disable source maps in production for security
    minify: 'esbuild', // Minify code to obfuscate
    rollupOptions: {
      output: {
        // Obfuscate chunk names
        chunkFileNames: 'assets/[hash].js',
        entryFileNames: 'assets/[hash].js',
        assetFileNames: 'assets/[hash].[ext]',
      },
    },
  },
  server: {
     proxy: {
      // Any request starting with /pg-api will go to your second server
      '/pg-api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/pg-api/, ''), // Removes /pg-api before sending to server
      },
    },
    hmr: {
      overlay: false
    },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});