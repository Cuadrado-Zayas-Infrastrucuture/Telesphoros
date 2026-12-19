import type { Pool } from 'pg';

/**
 * A database connection can be dropped at any moment: a failover, a restart, an administrator, an idle-in-transaction limit. The driver then emits `error` on
 * that connection, and an `error` nobody listens to ends the process, with every other request in it. The pool listens only while a connection is idle. While
 * one is checked out (a transaction) nobody does, so a drop in the middle of one request used to take the whole API down.
 *
 * This listens on each connection from the moment it is opened until it is gone. The work that was using it still fails: its next statement is rejected.
 */
export function surviveLostConnections(pool: Pick<Pool, 'on'>, report: (error: Error) => void): void {
  pool.on('connect', (client) => {
    // One loss can arrive as two errors: the server's reason, then the closed socket. The first says why, so only it is reported.
    let reported = false;
    client.on('error', (error) => {
      if (reported) return;
      reported = true;
      report(error);
    });
  });
  // An idle connection's error reaches the listener above too; the pool repeats it here, and needs a listener of its own.
  pool.on('error', () => undefined);
}
