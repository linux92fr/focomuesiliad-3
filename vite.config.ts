import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { componentTagger } from "lovable-tagger";
import { fileURLToPath } from "node:url";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: [
      "focomues-iliad.fr",
      "focomuesiliad-3-a9bf9.kinsta.page",
      "localhost",
      "127.0.0.1",
    ],
  },
  plugins: [
    react(),
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  build: {
    rolldownOptions: {
      output: {
        minify: {
          compress: {
            dropConsole: mode === "production",
            dropDebugger: true,
          },
        },
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/react-router")) return "vendor-react";
          if (id.includes("/exceljs/")) return "vendor-excel";
          if (id.includes("/pdfjs-dist/")) return "vendor-pdfjs";
          if (id.includes("@supabase")) return "vendor-supabase";
          if (id.includes("@tanstack")) return "vendor-query";
          if (id.includes("@radix-ui") || id.includes("/lucide-react/") || id.includes("/sonner/")) return "vendor-ui";
        },
      },
    },
    chunkSizeWarningLimit: 600,
    sourcemap: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
}));
