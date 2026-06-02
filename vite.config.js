import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The demo talks to the ak-claude-code service on localhost:8080. CORS is
// already enabled there (server.js), so the browser can call /sessions and
// connect Socket.IO without a proxy. Override with VITE_BACKEND_URL if you
// need to point at a deployed instance.
export default defineConfig({
	plugins: [react()],
	server: {
		port: 5173,
		strictPort: true
	}
});
