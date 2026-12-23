import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          // Only isolate standalone heavy spreadsheet libraries; let Rollup split
          // React/Recharts/Router cleanly to avoid circular chunk TDZ crashes.
          if (id.includes('exceljs')) return 'vendor-exceljs';
          if (id.includes('xlsx')) return 'vendor-xlsx';
        }
      }
    }
  }
})
