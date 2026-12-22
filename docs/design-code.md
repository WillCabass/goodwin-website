# Design code

One set of rules for the public site, the CMS (`/admin`), the CRM (`/crm`) and the sign-in screens.

| File | What it holds | Loaded by |
|---|---|---|
| `public/css/tokens.css` | colours, radii, control heights, shadows, dark theme | all four |
| `public/css/ui.css` | buttons, fields, tabs, segments, statuses, toast, dialog | CMS, CRM, sign-in |
| `public/js/ui.js` | theme switch, "are you sure?" dialog, short messages | CMS, CRM |
| `v2.css`, `v2-admin.css`, `crm-app.css`, `auth.css` | layout of their own screens only | one each |

Settings → Brand overrides `--coral`, `--teal` and `--ink` through `src/lib/brand.js`; everything else follows.

## Rules

1. **Colour.** Coral = the main action. Teal = selected, focus, "on". Red = delete. WhatsApp and LINE keep their green. No hex codes in templates or in component rules: add a variable to `tokens.css`.
2. **Buttons.** `.btn` (CMS) and `.b.b-acc` (CRM) are filled: one per form or header. Everything else is outlined: `.btn.ghost` / `.b`. Deleting is `.danger`. Heights: 40, small 34, large 48; 44 and 38 on phones.
3. **Fields.** One boxed field with the label above. Filter rows use the compact height. Do not style `input` in a page stylesheet; set only the width.
4. **Tabs and segments.** Underlined tabs (`.tabs-u`, `.subnav`) switch sections of a page. Segments (`.seg`, `.segr`, `.vt`) switch the view of the same data.
5. **Statuses.** `.st` / `.stg`: a dot and a word. Lead stages take `--s-<stage>` colours, so a stage looks the same on the CMS board, in the CRM and in reports.
6. **Words.** Sentence case, no capitals-only labels, no emoji in titles and buttons. The save button says "Save". Icons come from `src/lib/icons.js`.
7. **Text size.** 12 px is the minimum. Page title 30 px, section title 20 px, body 14–15 px.
8. **Confirmation.** Put `data-confirm="Question?"` on the form, button or link. Never `onclick="return confirm(…)"`. Messages go through `uiToast(text, isError)`.
9. **Dark theme.** Colours come from variables, so a screen works in both themes. The choice (Light / Dark / Auto) is shared by the CMS and the CRM.
10. **Phones.** Columns stack, wide tables scroll inside their own box, the page itself never scrolls sideways.
11. **Guided tours.** Basic and Pro have their own tours in `src/lib/admin-tour.js`. A new or renamed menu section needs a step there; button and tab names go in as `[[Label]]`, so they follow the translations.

`test/design-code.test.js` checks the parts of this list that a script can check.
