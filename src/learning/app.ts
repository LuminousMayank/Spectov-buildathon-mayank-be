import { randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { id } from '../shared/contracts.ts';
import { dimensions, maxUpdateNorm, modelUpdate, vector } from '../shared/learning-contract.ts';
import { acceptPolicyVersion, disclosureReceipt, pruneDisclosureReceipts } from '../shared/disclosure-enforcement.ts';
import { receiptHeader } from '../shared/execution-policy.ts';
import { appBase, checkpointRetention, errors, Fault, openDatabase, transaction } from '../shared/runtime.ts';
import { bearer, digest, equal, mac } from '../shared/service-auth.ts';

const threshold = 2;
const roundDuration = 30 * 60_000;
type State = { version: number; model: string; round_id: string; expires_at: number; last_count: number };
export function learningDb(path: string) {
  const db = openDatabase(path, new URL('./schema.sql', import.meta.url));
  db.exec('PRAGMA secure_delete=ON');
  db.prepare('INSERT OR IGNORE INTO learning_state VALUES (1,1,?,?,?,0)')
    .run(JSON.stringify(Array<number>(dimensions).fill(0)), randomUUID(), Date.now() + roundDuration);
  return db;
}

export function learningApp(db: DatabaseSync, credentialSecret: string) {
  const app = appBase();
  const state = () => db.prepare('SELECT * FROM learning_state WHERE key = 1').get() as State;
  function refresh() {
    let current = state();
    if (current.expires_at <= Date.now()) {
      db.exec('DELETE FROM contributions');
      db.prepare('UPDATE learning_state SET round_id = ?, expires_at = ? WHERE key = 1')
        .run(randomUUID(), Date.now() + roundDuration);
      current = state();
    }
    return current;
  }
  const signature = (roundId: string, nonce: string) =>
    mac(credentialSecret, JSON.stringify(['learning', 'contribute', roundId, nonce])).slice(0, 21);
  const view = (row: State) => ({
    modelVersion: row.version, weights: vector.parse(JSON.parse(row.model)), roundId: row.round_id,
    expiresAt: row.expires_at, minimum: threshold, lastCount: row.last_count,
    count: db.prepare('SELECT count(*) AS count FROM contributions WHERE round_id = ?').get(row.round_id)?.count,
  });
  app.get('/model', (_req, res) => { res.json(transaction(db, () => view(refresh()))); });
  app.get('/rounds/grant', (_req, res) => {
    const round = transaction(db, refresh);
    const nonce = randomBytes(16).toString('base64url');
    res.json({ roundId: round.round_id, modelVersion: round.version,
      expiresAt: round.expires_at, token: nonce + signature(round.round_id, nonce) });
  });
  app.post('/rounds/:ref/updates', (req, res) => {
    acceptPolicyVersion(req);
    const value = modelUpdate.parse(req.body);
    const ref = id.parse(req.params.ref);
    const key = bearer(req);
    const nonce = key.slice(0, 22);
    if (ref !== value.roundId || !equal(key, nonce + signature(ref, nonce))) throw new Fault(403, 'invalid_round_grant');
    if (Math.hypot(...value.update) > maxUpdateNorm + 0.000001) throw new Fault(422, 'update_norm_exceeded');
    // Roll expired rounds in a committed transaction, including when this submission is stale.
    transaction(db, refresh);
    const result = transaction(db, () => {
      const current = state();
      if (current.round_id !== ref || current.version !== value.modelVersion || current.expires_at <= Date.now()) {
        throw new Fault(409, 'round_closed');
      }
      const result = db.prepare('INSERT OR IGNORE INTO contributions VALUES (?,?,?)')
        .run(ref, digest(key), JSON.stringify(value.update));
      if (!result.changes) throw new Fault(409, 'duplicate_update');
      const receipt = disclosureReceipt(db, 'contribute');
      const contributions = db.prepare('SELECT update_json FROM contributions WHERE round_id = ?')
        .all(ref).map(row => vector.parse(JSON.parse(String(row.update_json))));
      if (contributions.length >= threshold) {
        const previous = vector.parse(JSON.parse(current.model));
        const weights = previous.map((weight, index) => Math.max(-2, Math.min(2,
          weight + contributions.reduce((sum, update) => sum + update[index], 0) / contributions.length)));
        db.prepare('UPDATE learning_state SET version = version + 1, model = ?, round_id = ?, expires_at = ?, last_count = ? WHERE key = 1')
          .run(JSON.stringify(weights), randomUUID(), Date.now() + roundDuration, contributions.length);
        db.prepare('DELETE FROM contributions WHERE round_id = ?').run(ref);
      }
      return { receipt, model: view(state()) };
    });
    checkpointRetention(db);
    res.set(receiptHeader, result.receipt).json(result.model);
  });
  app.use(errors);
  return { app, async flush() {
    transaction(db, refresh);
    pruneDisclosureReceipts(db);
    checkpointRetention(db);
  } };
}
