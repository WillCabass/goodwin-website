// Vendor support contacts shown in Admin → Support.
// These are the contacts of the company that supplies and maintains the CMS (not the
// agency's own contacts from Settings). Defaults are Goodwin's; a reseller overrides
// any of them with environment variables (SUPPORT_NAME, SUPPORT_PHONE, ...).
const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);

function supportContacts() {
  const phone = env('SUPPORT_PHONE', '+66 83 633 3300');
  const digits = phone.replace(/\D/g, '');
  return {
    name: env('SUPPORT_NAME', 'Goodwin Properties'),
    phone,
    tel: digits ? '+' + digits : '',
    whatsapp: env('SUPPORT_WHATSAPP', digits).replace(/\D/g, ''),
    line: env('SUPPORT_LINE', '@realgoodwin'),
    telegram: env('SUPPORT_TELEGRAM', '').replace(/^@/, ''),
    email: env('SUPPORT_EMAIL', 'hi@realgoodwin.com'),
    website: env('SUPPORT_WEBSITE', 'https://realgoodwin.com'),
    address: env('SUPPORT_ADDRESS', '29/1124 Riviera Jomtien CU17, Moo 12, Nongprue, Banglamung, Chonburi 20150, Thailand'),
    facebook: env('SUPPORT_FACEBOOK', 'https://www.facebook.com/realgoodwin.thai'),
    instagram: env('SUPPORT_INSTAGRAM', 'https://www.instagram.com/realgoodwin.thai/'),
    languages: env('SUPPORT_LANGUAGES', 'English, Русский, ไทย'),
    hours: env('SUPPORT_HOURS', ''),
  };
}

module.exports = { supportContacts };
