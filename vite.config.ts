import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { aiRecognitionPlugin } from './vite-plugin-ai-recognition';
import { smsGatewayPlugin } from './vite-plugin-sms';

function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return result;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    result[key] = value;
  }
  return result;
}

function isPlaceholder(value?: string): boolean {
  if (!value || !value.trim()) return true;
  const lower = value.toLowerCase();
  return (
    lower.includes('your-project-id') ||
    lower.includes('your-project.supabase.co') ||
    lower.includes('your-supabase-anon') ||
    lower.includes('placeholder')
  );
}

const localEnv = {
  ...parseEnvFile(path.resolve(__dirname, '.env')),
  ...parseEnvFile(path.resolve(__dirname, '.env.local')),
};

const defineEnv: Record<string, string> = {};

if (isPlaceholder(process.env.VITE_SUPABASE_URL) && localEnv.VITE_SUPABASE_URL) {
  defineEnv['import.meta.env.VITE_SUPABASE_URL'] = JSON.stringify(localEnv.VITE_SUPABASE_URL);
}
if (isPlaceholder(process.env.VITE_SUPABASE_ANON_KEY) && localEnv.VITE_SUPABASE_ANON_KEY) {
  defineEnv['import.meta.env.VITE_SUPABASE_ANON_KEY'] = JSON.stringify(localEnv.VITE_SUPABASE_ANON_KEY);
}

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    aiRecognitionPlugin(),
    smsGatewayPlugin(),
  ],
  define: defineEnv,
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  server: {
    port: 3000,
    host: true,
  },
});
