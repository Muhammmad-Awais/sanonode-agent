// vite.config.js — ADD the '/hubs' entry next to your existing '/api' proxy.
// Dev only: makes the SignalR hub same-origin so no CORS preflight is needed.
export default defineConfig({
  server: {
    proxy: {
      '/api': { target: 'https://sanonodeapis.devforhealth.com', changeOrigin: true, secure: true },
      '/hubs': {
        target: 'https://sanonodeapis.devforhealth.com',
        changeOrigin: true,
        secure: true,
        ws: true // upgrade WebSocket connections too
      }
    }
  }
})
