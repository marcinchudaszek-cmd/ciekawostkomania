import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Numer wersji z android/app/build.gradle (versionName) — jedno źródło prawdy
function readVersionName(): string {
  try {
    const gradle = fs.readFileSync(path.resolve(__dirname, "android/app/build.gradle"), "utf8");
    return gradle.match(/versionName[^"\n]*"([^"]+)"/)?.[1] ?? "?";
  } catch {
    return "?";
  }
}

// Capacitor build — no singlefile, base "./" for file:// loading
export default defineConfig({
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(readVersionName()) },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    outDir: "dist-cap",
    target: "es2020",
  },
});
