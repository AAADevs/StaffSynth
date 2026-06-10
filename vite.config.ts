import { defineConfig, loadEnv } from "vite";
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "");
  const apiTarget = env.VITE_API_URL || env.PG_BACKEND_URL || "http://localhost:5000";
  const port = parseInt(env.PORT || "3000", 10);

  return {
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
      port,
      strictPort: true,
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
        },
        "/uploads": {
          target: apiTarget,
          changeOrigin: true,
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
  };
});
