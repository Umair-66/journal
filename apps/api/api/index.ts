// Vercel's function for the api (apps/api/vercel.json rewrites every path
// here). The application itself is the Nest build in dist/, compiled by
// `nest build` with decorator metadata (which Vercel's own TypeScript
// compile of this file would not emit): this file only hands it requests.
import type { IncomingMessage, ServerResponse } from 'node:http';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { handler } = require('../dist/serverless') as { handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> };

export default function api(req: IncomingMessage, res: ServerResponse): Promise<void> {
  return handler(req, res);
}
