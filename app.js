const express = require('express');
const { Client, LocalAuth } = require('whatsapp-web.js');
const puppeteer = require('puppeteer'); // 🟢 Tambahan penting
const qrcode = require('qrcode');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const app = express();
const sharp = require('sharp');
const fs = require('fs');

app.use(express.json());

// Swagger setup
const swaggerOptions = {
  swaggerDefinition: {
    openapi: '3.0.0',
    info: {
      title: 'WhatsApp Express Bot API',
      version: '1.0.0',
      description: 'API untuk WhatsApp Bot menggunakan whatsapp-web.js',
    },
  },
  apis: ['./app.js'],
};
const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// WhatsApp client setup (✅ fix puppeteer executable path)
let qrCodeData = null;
let isReady = false;

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    executablePath: puppeteer.executablePath(), // ✅ Fix: gunakan Chromium dari puppeteer
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

client.on('qr', (qr) => {
  qrcode.toDataURL(qr, (err, url) => {
    qrCodeData = url;
    isReady = false;
  });
});

client.on('ready', () => {
  isReady = true;
  qrCodeData = null;
});

client.on('disconnected', () => {
  isReady = false;
});

client.initialize();

/**
 * @swagger
 * /qr:
 *   get:
 *     summary: Ambil QR code untuk login WhatsApp
 *     responses:
 *       200:
 *         description: QR code dalam bentuk data URL
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 qr:
 *                   type: string
 *                   description: Data URL QR code
 *       409:
 *         description: Sudah login
 */
app.get('/qr', (req, res) => {
  if (isReady) {
    return res.status(409).json({ message: 'Sudah login' });
  }
  if (!qrCodeData) {
    return res.status(503).json({ message: 'QR belum tersedia, tunggu sebentar' });
  }
  res.json({ qr: qrCodeData });
});

/**
 * @swagger
 * /qr-image:
 *   get:
 *     summary: Ambil QR code untuk login WhatsApp
 *     responses:
 *       200:
 *         description: QR code dalam bentuk data URL
 *         content:
 *           image/png:
 *             schema:
 *               type: string,
 *               description: Data URL QR code
 *               format: binary
 *       409:
 *         description: Sudah login
 */
app.get('/qr-image', async (req, res) => {
  if (isReady) {
    return res.status(409).json({ message: 'Sudah login' });
  }
  if (!qrCodeData) {
    return res.status(503).json({ message: 'QR belum tersedia, tunggu sebentar' });
  }
  // res.json({ qr: qrCodeData });
  // 2. Hilangkan prefix "data:image/png;base64,"
  const base64Image = qrCodeData.replace(/^data:image\/\w+;base64,/, '');

  const buffer = Buffer.from(base64Image, 'base64');

  // Menggunakan sharp untuk resize gambar
  const resizedBuffer = await sharp(buffer)
    .resize(250, 250, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    })
    .png()
    .toBuffer();

  res.set('Content-Type', 'image/png');
  res.send(resizedBuffer);

});

/**
 * @swagger
 * /status:
 *   get:
 *     summary: Cek status koneksi WhatsApp
 *     responses:
 *       200:
 *         description: Status koneksi
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ready:
 *                   type: boolean
 *                   description: Apakah WhatsApp sudah siap
 */
app.get('/status', (req, res) => {
  res.json({ ready: isReady });
});

/**
 * @swagger
 * /send:
 *   post:
 *     summary: Kirim pesan ke nomor WhatsApp
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               number:
 *                 type: string
 *                 description: Nomor WhatsApp (format internasional, tanpa +)
 *               message:
 *                 type: string
 *                 description: Pesan yang akan dikirim
 *     responses:
 *       200:
 *         description: Pesan berhasil dikirim
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                 to:
 *                   type: string
 *                 message:
 *                   type: string
 *       400:
 *         description: Request tidak valid
 *       503:
 *         description: WhatsApp belum siap
 */
app.post('/send', async (req, res) => {
  if (!isReady) {
    return res.status(503).json({ message: 'WhatsApp belum siap' });
  }
  const { number, message } = req.body;
  if (!number || !message) {
    return res.status(400).json({ message: 'number dan message wajib diisi' });
  }
  try {
    const chatId = number.includes('@c.us') ? number : `${number}@c.us`;
    await client.sendMessage(chatId, message);
    res.json({ status: 'sent', to: number, message });
  } catch (err) {
    res.status(500).json({ message: 'Gagal mengirim pesan', error: err.message });
  }
});

const PORT = process.env.PORT || 3030;
app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
  console.log(`Swagger UI: http://localhost:${PORT}/api-docs`);
});
