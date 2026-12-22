// Temporary portraits for the three demo agents from `npm run seed`, until the agency uploads real photos.
// The faces are AI-generated (no real people), CC0: github.com/faker-js/assets-person-portrait
// Runs once per database: a photo removed or replaced in Admin → Users is never put back.
const { db, getSettings, setSetting } = require('../db');

function fillDemoPhotos() {
  if (getSettings().demo_agent_photos) return;
  const set = db.prepare("UPDATE users SET photo=? WHERE email=? AND name=? AND COALESCE(photo,'')=''");
  for (const [k, name] of [['anna', 'Anna Petrova'], ['mark', 'Mark Davies'], ['ploy', 'Ploy Srisuk']]) set.run(`/img/agents/demo-${k}.webp`, `${k}@goodwin.local`, name);
  setSetting('demo_agent_photos', '1');
}
module.exports = { fillDemoPhotos };
