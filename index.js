const express = require('express');
const fs = require('fs');
const csv = require('csv-parser');
const bodyParser = require('body-parser');
const { createObjectCsvWriter } = require('csv-writer');
const XLSX = require('xlsx');
const { Telegraf } = require('telegraf');

const app = express();
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());

// ================= CONFIG =================
const DATA_FILE = 'malumotlar.csv';
const PRODUCTS_FILE = 'mahsulotlar.json';
const USER = { login: 'shahboz', parol: '1234' }; // LOGIN
const TELEGRAM_BOT_TOKEN = '8760636659:AAEnKHBgxT4zFIjJ-55lVIokAeWBslRU1is'; // ✅ Tokenni shu yerga yozing
// ============================================

// Session (login uchun)
let session = { isLogin: false };

// Mahsulotlar
function getProducts() {
  if (!fs.existsSync(PRODUCTS_FILE)) return ['non', 'karam', 'sabzi', 'piyoz', 'sut'];
  return JSON.parse(fs.readFileSync(PRODUCTS_FILE, 'utf8'));
}

function addProduct(name) {
  let p = getProducts();
  if (!p.includes(name.toLowerCase())) {
    p.push(name.toLowerCase());
    fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(p, null, 2));
  }
}

// ==================== ANOMALIYA ANIQLASH (EVRIKA) ====================
function aniqlashAnomaliyalar(data, mahsulot) {
  let ogohlantirish = [];
  let narxlar = data.map(item => Number(item[mahsulot]));

  for (let i = 1; i < narxlar.length; i++) {
    const oldingi = narxlar[i-1];
    const hozirgi = narxlar[i];
    const ozgarish = Math.abs(((hozirgi - oldingi) / oldingi) * 100);

    // 15% dan ko'p o'zgarish bo'lsa anomaliya deb hisoblaymiz
    if (ozgarish > 15) {
      ogohlantirish.push(`⚠️ ${i+1}-oy: ${mahsulot} narxi ${ozgarish.toFixed(1)}% o'zgarish aniqlandi!`);
    }
  }
  return ogohlantirish;
}

// Ma'lumotlar
function getData() {
  return new Promise(resolve => {
    let data = [];
    if (!fs.existsSync(DATA_FILE)) return resolve([]);
    fs.createReadStream(DATA_FILE)
      .pipe(csv())
      .on('data', r => data.push(r))
      .on('end', () => resolve(data));
  });
}

async function saveData(newRow) {
  const data = await getData();
  const prods = getProducts();
  const header = [{ id: 'oy', title: 'oy' }, ...prods.map(p => ({ id: p, title: p }))];

  const w = createObjectCsvWriter({ path: DATA_FILE, header });
  data.push(newRow);
  await w.writeRecords(data);
}

// AI bashorat
function predict(prod, data) {
  let x = [], y = [];
  data.forEach((r, i) => { x.push(i + 1); y.push(Number(r[prod])); });
  if (x.length < 2) return y[0] ? Number(y[0]) + 100 : 1000;

  let n = x.length, sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i]; sumY += y[i];
    sumXY += x[i] * y[i]; sumX2 += x[i] ** 2;
  }

  let m = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX ** 2);
  let b = (sumY - m * sumX) / n;
  return Math.round(m * (n + 1) + b);
}

// ==================== ROUTES ====================

// Login sahifa
app.get('/login', (req, res) => {
  res.send(`
  <div style="max-width:400px;margin:50px auto;padding:30px;background:white;border-radius:12px">
    <h2>🔐 Login</h2>
    <form method="POST">
      <input name="login" placeholder="Login" required style="width:100%;margin:6px 0;padding:10px"><br>
      <input name="parol" type="password" placeholder="Parol" required style="width:100%;margin:6px 0;padding:10px"><br>
      <button style="width:100%;padding:10px;background:#007bff;color:white;border:none;border-radius:6px">Kirish</button>
    </form>
  </div>
  `);
});

app.post('/login', (req, res) => {
  if (req.body.login === USER.login && req.body.parol === USER.parol) {
    session.isLogin = true;
    res.redirect('/');
  } else {
    res.send('<h3 style="color:red">Login yoki parol xato!</h3><a href="/login">Qayta urinish</a>');
  }
});

// Logout
app.get('/logout', (req, res) => {
  session.isLogin = false;
  res.redirect('/login');
});

// Middleware (login tekshirish)
function auth(req, res, next) {
  if (!session.isLogin) return res.redirect('/login');
  next();
}

// Asosiy sahifa
app.get('/', auth, async (req, res) => {
  const prods = getProducts();
  const data = await getData();
  const pred = {};
  prods.forEach(p => pred[p] = predict(p, data));

  const labels = data.map(d => d.oy);
  const colors = ['red','green','blue','orange','purple','teal','pink','brown','black','magenta'];
  const datasets = prods.map((p, i) => ({
    label: p, data: data.map(d => d[p]), borderColor: colors[i % colors.length], fill: false
  }));

  res.send(`
  <!DOCTYPE html>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Narx Tahlili</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
  <style>
    *{box-sizing:border-box;font-family:Arial}
    body{background:#f5f5f5;margin:0;padding:10px}
    .container{max-width:1000px;margin:auto;background:white;padding:20px;border-radius:12px}
    .btn{padding:10px 14px;background:#007bff;color:white;border:none;border-radius:6px;text-decoration:none;margin:4px}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,140px);gap:10px;margin:20px 0}
    .item{padding:12px;background:#eef;border-radius:6px;text-align:center}
    .card{background:#f9f9f9;padding:15px;border-radius:8px;margin:10px 0}
    canvas{max-height:350px}
  </style>

  <div class="container">
    <h1>🤖 Narx Tahlili</h1>
    <a href="/add" class="btn">➕ Yangi oy</a>
    <a href="/product" class="btn">🆕 Mahsulot</a>
    <a href="/export" class="btn">📥 Excel</a>
    <a href="/logout" class="btn">🚪 Chiqish</a>

    <div class="card">
      <h3>📊 Keyingi oy bashorati</h3>
      <div class="grid">
        ${prods.map(p => `<div class="item"><b>${p}</b><br>${pred[p]} so'm</div>`).join('')}
      </div>
    </div>

    <div class="card">
      <h3>📈 Diagramma</h3>
      <canvas id="chart"></canvas>
    </div>

    <div class="card" style="background: #fff4f4; border-left: 4px solid red;">
  <h3>🚨 ANOMALIYA OGOHLANTIRISHlari</h3>
  ${
    (() => {
      let hammasi = [];
      prods.forEach(p => {
        let og = aniqlashAnomaliyalar(data, p);
        hammasi.push(...og);
      });
      return hammasi.length === 0 
        ? '<p style="color:green">✅ Hech qanday anomaliya aniqlanmadi</p>' 
        : hammasi.map(x => `<p>${x}</p>`).join('');
    })()
  }
</div>

  </div>

  <script>
    new Chart(document.getElementById('chart'),{
      type:'line',
      data:{labels:${JSON.stringify(labels)},datasets:${JSON.stringify(datasets)}},
      options:{responsive:true,scales:{y:{beginAtZero:false}}}
    })
  </script>
  `);
});

// Yangi narx
app.get('/add', auth, async (req, res) => {
  const prods = getProducts();
  const data = await getData();
  const oy = data.length + 1;

  let inputs = prods.map(p =>
    `<input type="number" name="${p}" placeholder="${p} narxi" required style="width:100%;margin:6px 0;padding:10px">`
  ).join('');

  res.send(`
  <div style="max-width:400px;margin:30px auto;background:white;padding:25px;border-radius:12px">
    <h2>${oy}-oy narxlari</h2>
    <form method="POST">${inputs}<button style="width:100%;padding:10px;background:#007bff;color:white;border:none;border-radius:6px;margin-top:10px">Saqlash</button></form>
  </div>
  `);
});

app.post('/add', auth, async (req, res) => {
  const data = await getData();
  const prods = getProducts();
  const row = { oy: data.length + 1 };
  prods.forEach(p => row[p] = Number(req.body[p]));
  await saveData(row);
  res.redirect('/');
});

// Mahsulot qo'shish
app.get('/product', auth, (req, res) => {
  res.send(`
  <div style="max-width:400px;margin:30px auto;background:white;padding:25px;border-radius:12px">
    <h2>Yangi mahsulot</h2>
    <form method="POST">
      <input name="name" placeholder="Masalan: gosht" required style="width:100%;padding:10px;margin-bottom:10px">
      <button style="width:100%;padding:10px;background:#28a745;color:white;border:none;border-radius:6px">Qo'shish</button>
    </form>
  </div>
  `);
});

app.post('/product', auth, (req, res) => {
  addProduct(req.body.name);
  res.redirect('/');
});

// EXCEL EXPORT
app.get('/export', auth, async (req, res) => {
  const data = await getData();
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, "Narxlar");
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="narxlar.xlsx"');
  res.send(buf);
});

// ==================== TELEGRAM BOT ====================
if (TELEGRAM_BOT_TOKEN !== 'YOUR_BOT_TOKEN') {
  const bot = new Telegraf(TELEGRAM_BOT_TOKEN);
  bot.command('start', ctx => ctx.reply('Salom! /narx buyrug\'i bilan narxlarni korin'));

  bot.command('narx', async ctx => {
    const prods = getProducts();
    const data = await getData();
    const pred = {};
    prods.forEach(p => pred[p] = predict(p, data));

    // ✅ ANOMALIYALARNI HISOBLAYMIZ (BU QATOR QO'SHILDI)
    let anomalYangi = [];
    prods.forEach(p => {
      let og = aniqlashAnomaliyalar(data, p);
      anomalYangi.push(...og);
    });

    // Xabar
    let msg = '🤖 *Narx Bashorati*:\n';
    prods.forEach(p => msg += `${p}: ${pred[p]} so'm\n`);

    // Anomaliyalarni qo'shamiz
    if (anomalYangi.length > 0) {
      msg += '\n🚨 *ANOMALIYALAR*:\n';
      anomalYangi.forEach(x => msg += x + '\n');
    } else {
      msg += '\n✅ Hech qanday anomaliya yo\'q';
    }
    
    ctx.replyWithMarkdown(msg);
  });

  bot.launch();
  console.log('🤖 Telegram bot ishladi');
}
// SERVER
app.listen(3000, () => {
  console.log('✅ Server: http://localhost:3000');
});