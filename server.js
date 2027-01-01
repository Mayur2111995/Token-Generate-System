const express = require('express');
const QRCode = require('qrcode');
const fs = require('fs');
const os = require('os');

const PORT = process.env.PORT || 3000;
const PIN = process.env.CLINIC_PIN || '4321';
const lan = Object.values(os.networkInterfaces()).flat()
  .find(i => i.family === 'IPv4' && !i.internal);
// Render par RENDER_EXTERNAL_URL apne aap milta hai
const BASE = process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL ||
  `http://${lan ? lan.address : 'localhost'}:${PORT}`;

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
let db = fs.existsSync('data.json') ? JSON.parse(fs.readFileSync('data.json')) : {};
const day = () => (db[today()] ||= { list: [], current: 0, closed: false });
const save = () => fs.writeFileSync('data.json', JSON.stringify(db, null, 2));

// Clinic ke Telegram group mein message
async function notify(message) {
  const { TELEGRAM_TOKEN, TELEGRAM_CHAT_ID } = process.env;
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID)
    return console.log('Telegram NAHI gaya: TELEGRAM_TOKEN ya TELEGRAM_CHAT_ID missing hai');
  try {
    const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message }),
      signal: AbortSignal.timeout(30000)
    });
    const d = await r.json();
    console.log(d.ok ? 'Telegram message gaya' : `Telegram error: ${d.description}`);
  } catch (e) {
    console.log('Telegram fail:', e.message);
  }
}

const app = express();
app.use(express.json());
app.use(express.static('public'));

app.get('/qr', (req, res) => res.redirect('/qr.html'));
app.get('/api/qr', async (req, res) =>
  res.json({ url: BASE, image: await QRCode.toDataURL(BASE, { width: 600 }) }));

app.post('/api/token', (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 40);
  const mobile = String(req.body.mobile || '').trim();
  if (!name || !/^[6-9]\d{9}$/.test(mobile))
    return res.status(400).json({ error: 'Naam aur 10 digit mobile number sahi likhein' });
  const d = day();
  if (d.closed) return res.status(403).json({ error: 'Aaj clinic band ho chuka hai' });
  let p = d.list.find(x => x.mobile === mobile && x.name.toLowerCase() === name.toLowerCase());
  if (!p) {
    p = { token: d.list.length + 1, name, mobile };
    d.list.push(p);
    save();
    notify(`Naya patient\nToken: ${p.token}\nNaam: ${p.name}\nMobile: ${p.mobile}\nAaj total: ${d.list.length}`);
  }
  res.json({ token: p.token, current: d.current });
});

app.use('/api/clinic', (req, res, next) =>
  req.get('x-pin') === PIN ? next() : res.status(401).json({ error: 'Galat PIN' }));
app.get('/api/clinic', (req, res) => res.json(day()));
app.post('/api/clinic/:action', (req, res) => {
  const d = day(), a = req.params.action;
  if (a === 'next' && d.current < d.list.length) d.current++;
  if (a === 'close' && !d.closed) {
    d.closed = true;
    notify(`Dr. Ashok Harsha, clinic closed (${today()}).\nAaj total patient: ${d.list.length}\nDekhe gaye: ${d.current}`);
  }
  if (a === 'open') d.closed = false;
  save();
  res.json(d);
});

if (process.argv[2] === 'test') notify('Clinic test message');
else app.listen(PORT, () => console.log(`Patient: ${BASE}\nDoctor:  ${BASE}/clinic.html\nQR:      ${BASE}/qr.html`));