import type { IncomingMessage } from 'node:http';

declare global {
  namespace App {
    interface Error {
      message: string;
      id: string;
    }
    /** What adapter-node adds to each request: the one Node received. */
    interface Platform {
      req: IncomingMessage;
    }
  }
}

export {};
