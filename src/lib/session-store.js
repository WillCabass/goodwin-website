// Sessions in SQLite instead of memory, so a deploy or restart no longer signs everyone out
// and "Keep me signed in" on the login page really lasts 30 days.
const session = require('express-session');
const { db } = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);`);

const q = {
  get: db.prepare('SELECT sess, expires FROM sessions WHERE sid=?'),
  set: db.prepare('INSERT INTO sessions (sid, sess, expires) VALUES (?,?,?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess, expires=excluded.expires'),
  touch: db.prepare('UPDATE sessions SET expires=? WHERE sid=?'),
  del: db.prepare('DELETE FROM sessions WHERE sid=?'),
  prune: db.prepare('DELETE FROM sessions WHERE expires<?'),
};
const DAY = 864e5;
const expiry = sess => (sess && sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + DAY);

class SqliteStore extends session.Store {
  constructor() {
    super();
    q.prune.run(Date.now());
    setInterval(() => q.prune.run(Date.now()), 3600e3).unref();
  }
  get(sid, cb) {
    try {
      const r = q.get.get(sid);
      if (!r || r.expires < Date.now()) return cb(null, null);
      cb(null, JSON.parse(r.sess));
    } catch (e) { cb(e); }
  }
  set(sid, sess, cb = () => {}) {
    try { q.set.run(sid, JSON.stringify(sess), expiry(sess)); cb(null); } catch (e) { cb(e); }
  }
  touch(sid, sess, cb = () => {}) {
    try { q.touch.run(expiry(sess), sid); cb(null); } catch (e) { cb(e); }
  }
  destroy(sid, cb = () => {}) {
    try { q.del.run(sid); cb(null); } catch (e) { cb(e); }
  }
}

module.exports = SqliteStore;
