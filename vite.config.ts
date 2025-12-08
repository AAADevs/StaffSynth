import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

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
  },
  server: {
    hmr: {
      overlay: false
    },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});