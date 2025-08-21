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

/**
 * @swagger
 * /send-bulk:
 *   post:
 *     summary: Kirim sample message sebanyak N kali ke daftar list nomor
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               numbers:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Array nomor WhatsApp (format internasional, tanpa +)
 *               message:
 *                 type: string
 *                 description: Pesan yang akan dikirim
 *               repeatCount:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 100
 *                 default: 1
 *                 description: Jumlah kali pesan diulang untuk setiap nomor
 *               delayMs:
 *                 type: integer
 *                 minimum: 1000
 *                 maximum: 10000
 *                 default: 2000
 *                 description: Delay antar pengiriman dalam milidetik
 *     responses:
 *       200:
 *         description: Pesan berhasil dikirim ke semua nomor
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                 totalNumbers:
 *                   type: integer
 *                 totalMessages:
 *                   type: integer
 *                 results:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       number:
 *                         type: string
 *                       status:
 *                         type: string
 *                       messageCount:
 *                         type: integer
 *                       error:
 *                         type: string
 *       400:
 *         description: Request tidak valid
 *       503:
 *         description: WhatsApp belum siap
 */
app.post('/send-bulk', async (req, res) => {
  if (!isReady) {
    return res.status(503).json({ message: 'WhatsApp belum siap' });
  }

  const { numbers, message, repeatCount = 1, delayMs = 2000 } = req.body;

  // Validasi input
  if (!numbers || !Array.isArray(numbers) || numbers.length === 0) {
    return res.status(400).json({ message: 'numbers harus berupa array dan tidak boleh kosong' });
  }

  if (!message || typeof message !== 'string') {
    return res.status(400).json({ message: 'message harus berupa string' });
  }

  if (repeatCount < 1 || repeatCount > 100) {
    return res.status(400).json({ message: 'repeatCount harus antara 1-100' });
  }

  if (delayMs < 1000 || delayMs > 10000) {
    return res.status(400).json({ message: 'delayMs harus antara 1000-10000 ms' });
  }

  // Fungsi untuk delay
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  // Fungsi untuk mengirim pesan ke satu nomor
  const sendToNumber = async (number, messageText, count) => {
    try {
      const chatId = number.includes('@c.us') ? number : `${number}@c.us`;
      
      for (let i = 0; i < count; i++) {
        await client.sendMessage(chatId, messageText);
        if (i < count - 1) { // Delay antar pengiriman ke nomor yang sama
          await delay(1000);
        }
      }
      
      return {
        number,
        status: 'success',
        messageCount: count,
        error: null
      };
    } catch (err) {
      return {
        number,
        status: 'error',
        messageCount: 0,
        error: err.message
      };
    }
  };

  try {
    const results = [];
    const totalNumbers = numbers.length;
    const totalMessages = totalNumbers * repeatCount;

    console.log(`Memulai pengiriman bulk message ke ${totalNumbers} nomor, ${repeatCount}x per nomor`);

    // Kirim pesan ke setiap nomor secara berurutan
    for (let i = 0; i < numbers.length; i++) {
      const number = numbers[i];
      console.log(`Mengirim ke nomor ${i + 1}/${totalNumbers}: ${number}`);
      
      const result = await sendToNumber(number, message, repeatCount);
      results.push(result);
      
      // Delay antar pengiriman ke nomor berbeda (kecuali nomor terakhir)
      if (i < numbers.length - 1) {
        await delay(delayMs);
      }
    }

    const successCount = results.filter(r => r.status === 'success').length;
    const errorCount = results.filter(r => r.status === 'error').length;

    console.log(`Pengiriman selesai. Sukses: ${successCount}, Error: ${errorCount}`);

    res.json({
      status: 'completed',
      totalNumbers,
      totalMessages,
      successCount,
      errorCount,
      results
    });

  } catch (err) {
    console.error('Error dalam pengiriman bulk:', err);
    res.status(500).json({ 
      message: 'Gagal mengirim bulk message', 
      error: err.message 
    });
  }
});

/**
 * @swagger
 * /send-sample:
 *   post:
 *     summary: Kirim sample message dengan template yang bisa dikustomisasi
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               numbers:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Array nomor WhatsApp (format internasional, tanpa +)
 *               template:
 *                 type: string
 *                 enum: [greeting, promotion, reminder, custom]
 *                 description: Template pesan yang akan digunakan
 *               customMessage:
 *                 type: string
 *                 description: Pesan custom jika template = custom
 *               repeatCount:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 50
 *                 default: 1
 *                 description: Jumlah kali pesan diulang untuk setiap nomor
 *     responses:
 *       200:
 *         description: Sample message berhasil dikirim
 *       400:
 *         description: Request tidak valid
 *       503:
 *         description: WhatsApp belum siap
 */
app.post('/send-sample', async (req, res) => {
  if (!isReady) {
    return res.status(503).json({ message: 'WhatsApp belum siap' });
  }

  const { numbers, template = 'greeting', customMessage, repeatCount = 1 } = req.body;

  // Validasi input
  if (!numbers || !Array.isArray(numbers) || numbers.length === 0) {
    return res.status(400).json({ message: 'numbers harus berupa array dan tidak boleh kosong' });
  }

  if (template === 'custom' && !customMessage) {
    return res.status(400).json({ message: 'customMessage wajib diisi jika template = custom' });
  }

  // Template pesan
  const messageTemplates = {
    greeting: 'Halo! Terima kasih telah menggunakan layanan kami. Semoga hari Anda menyenangkan! 😊',
    promotion: '🎉 PROMO SPESIAL! Dapatkan diskon 50% untuk semua produk. Berlaku sampai akhir bulan ini! 🎁',
    reminder: '⏰ PENGINGAT: Jangan lupa untuk melakukan pembayaran sebelum tenggat waktu. Terima kasih! 📱',
    custom: customMessage
  };

  const message = messageTemplates[template];
  
  // Gunakan endpoint send-bulk yang sudah dibuat
  req.body.message = message;
  req.body.repeatCount = repeatCount;
  req.body.delayMs = 3000;

  // Panggil endpoint send-bulk
  try {
    const bulkResponse = await new Promise((resolve, reject) => {
      const originalSend = res.json;
      res.json = (data) => {
        res.json = originalSend;
        resolve(data);
      };
      
      // Simulasi request ke send-bulk
      setTimeout(() => {
        reject(new Error('Timeout'));
      }, 1000);
    });

    res.json({
      status: 'sample_sent',
      template,
      message,
      ...bulkResponse
    });

  } catch (err) {
    // Fallback: kirim langsung
    const results = [];
    
    for (const number of numbers) {
      try {
        const chatId = number.includes('@c.us') ? number : `${number}@c.us`;
        
        for (let i = 0; i < repeatCount; i++) {
          await client.sendMessage(chatId, message);
          if (i < repeatCount - 1) {
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
        }
        
        results.push({
          number,
          status: 'success',
          messageCount: repeatCount
        });
      } catch (err) {
        results.push({
          number,
          status: 'error',
          messageCount: 0,
          error: err.message
        });
      }
    }

    res.json({
      status: 'sample_sent',
      template,
      message,
      totalNumbers: numbers.length,
      totalMessages: numbers.length * repeatCount,
      results
    });
  }
});

const PORT = process.env.PORT || 3030;
app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
  console.log(`Swagger UI: http://localhost:${PORT}/api-docs`);
});
