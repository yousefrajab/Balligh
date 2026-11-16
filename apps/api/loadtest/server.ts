/** Load test, step 2: the real API (and the built site) on port 4300, against the TEST database, fake AI, no outgoing messages. */
import { TEST_ENV } from '../test/testEnv.ts';
Object.assign(process.env, TEST_ENV, { PORT: '4300', STATIC_DIR: process.env.STATIC_DIR ?? '../web/dist' });
await import('../src/server.ts');
