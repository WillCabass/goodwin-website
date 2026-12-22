// Colours of the lead stages; the values are in public/css/tokens.css
module.exports = Object.fromEntries(['new', 'in_progress', 'qualified', 'viewing', 'won', 'lost', 'spam'].map(k => [k, `var(--s-${k})`]));
