import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: '/Julia/',
    assetsInclude: ['**/*.mind'],
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'serve-and-bundle-mind-targets',
        resolveId(id: string) {
          if (id === 'virtual:portraits-mind') {
            return '\0virtual:portraits-mind';
          }
          return null;
        },
        load(id: string) {
          if (id !== '\0virtual:portraits-mind') {
            return null;
          }
          const mindPath = path.resolve(__dirname, 'public/targets/portraits.mind');
          if (!fs.existsSync(mindPath)) {
            throw new Error(`Missing MindAR target file at ${mindPath}`);
          }
          const base64 = fs.readFileSync(mindPath).toString('base64');
          return `
const MIND_TARGET_BASE64 = ${JSON.stringify(base64)};
export const MIND_TARGET_BYTE_LENGTH = ${fs.statSync(mindPath).size};
export const MIND_TARGET_SOURCE = 'public/targets/portraits.mind';
export function loadBundledMindBuffer() {
  const binary = atob(MIND_TARGET_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
`;
        },
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0];
            if (urlPath.endsWith('.mind')) {
              const candidate = path.resolve(__dirname, 'public', `.${urlPath}`);
              const publicRoot = path.resolve(__dirname, 'public');
              if (candidate.startsWith(publicRoot + path.sep) && fs.existsSync(candidate)) {
                res.setHeader('Content-Type', 'application/octet-stream');
                res.setHeader('X-Content-Type-Options', 'nosniff');
                res.setHeader('Cache-Control', 'no-cache');
                fs.createReadStream(candidate).pipe(res);
                return;
              }
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0];
            if (urlPath.endsWith('.mind')) {
              const candidate = path.resolve(__dirname, 'dist', `.${urlPath}`);
              const distRoot = path.resolve(__dirname, 'dist');
              if (candidate.startsWith(distRoot + path.sep) && fs.existsSync(candidate)) {
                res.setHeader('Content-Type', 'application/octet-stream');
                res.setHeader('X-Content-Type-Options', 'nosniff');
                res.setHeader('Cache-Control', 'no-cache');
                fs.createReadStream(candidate).pipe(res);
                return;
              }
            }
            next();
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
