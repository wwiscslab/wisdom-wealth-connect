// Vercel serverless entry point.
// The Express app is created without calling listen(), so it can be exported
// directly as a Node.js function handler.
import { createApp } from '../server/app.js';

const app = createApp();

export default app;
