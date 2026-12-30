import 'dotenv/config';
import { execSync } from 'node:child_process';

// Database migrations are handled by the server's migration guard after deploy.
// A production build must not hold the Vercel build queue waiting on a live DB lock.
console.log('[build] A compilar o PAGUEI! sem executar operações na base de dados...');
execSync('npx vite build', { stdio: 'inherit' });
