'use strict';
// Bağımlılıksız SMTP gönderici (implicit TLS, port 465, AUTH LOGIN).
const tls = require('tls');
const crypto = require('crypto');

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const username = String(process.env.SMTP_USER || '').trim();
  const password = String(process.env.SMTP_PASS || '');
  const from = String(process.env.SMTP_FROM || username).trim();
  const fromName = String(process.env.SMTP_FROM_NAME || 'SZYASTORE').replace(/[\r\n"<>]/g, '').trim().slice(0, 60);
  const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
  const enabled = !!host && /^[A-Za-z0-9.-]+$/.test(host) && port === 465 && !!username && !!password && emailPattern.test(username) && emailPattern.test(from);
  return { enabled, host, port, username, password, from, fromName };
}

function encodeHeader(value) {
  const text = String(value || '');
  return /^[\x20-\x7e]*$/.test(text) ? text : '=?UTF-8?B?' + Buffer.from(text, 'utf8').toString('base64') + '?=';
}
function b64lines(text) {
  return (Buffer.from(String(text || ''), 'utf8').toString('base64').match(/.{1,76}/g) || ['']).join('\r\n');
}
function validAddress(value) {
  return /^[^\s<>@,;"']+@[^\s<>@,;"']+\.[^\s<>@,;"']+$/.test(String(value || '')) && String(value).length <= 254;
}

function buildMessage(config, to, subject, text, html) {
  const boundary = 'szy-' + crypto.randomBytes(12).toString('hex');
  const domain = (config.from.split('@')[1] || 'szyastore.local').replace(/[^A-Za-z0-9.-]/g, '');
  const headers = [
    'From: ' + encodeHeader(config.fromName) + ' <' + config.from + '>',
    'To: <' + to + '>',
    'Subject: ' + encodeHeader(subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomBytes(16).toString('hex') + '@' + domain + '>',
    'MIME-Version: 1.0'
  ];
  if (!html) {
    return headers.concat(['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64lines(text)]).join('\r\n');
  }
  return headers.concat([
    'Content-Type: multipart/alternative; boundary="' + boundary + '"', '',
    '--' + boundary, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64lines(text),
    '--' + boundary, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64lines(html),
    '--' + boundary + '--', ''
  ]).join('\r\n');
}

function sendMail(options) {
  const config = getSmtpConfig();
  const to = String(options && options.to || '').trim();
  if (!config.enabled) return Promise.reject(new Error('SMTP ayarları eksik (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM; SMTP_PORT=465).'));
  if (!validAddress(to)) return Promise.reject(new Error('Alıcı e-posta adresi geçersiz.'));
  const message = buildMessage(config, to, options.subject, options.text, options.html);
  return new Promise(function (resolve, reject) {
    let buffer = '', settled = false;
    const ready = [], waiters = [];
    const socket = tls.connect({ host: config.host, port: config.port, servername: config.host, rejectUnauthorized: !(process.env.SMTP_TLS_INSECURE === '1' && process.env.NODE_ENV !== 'production') });
    function finish(error) {
      if (settled) return; settled = true;
      if (error) { try { socket.destroy(); } catch (e) {} reject(error); }
      else { try { socket.end(); } catch (e) {} resolve(true); }
    }
    function flush() {
      for (;;) {
        const lines = buffer.split('\r\n');
        let end = -1;
        for (let i = 0; i < lines.length - 1; i++) { if (/^\d{3} /.test(lines[i])) { end = i; break; } }
        if (end < 0) return;
        const responseLines = lines.slice(0, end + 1);
        buffer = lines.slice(end + 1).join('\r\n');
        const response = { code: Number(responseLines[responseLines.length - 1].slice(0, 3)) };
        const waiter = waiters.shift();
        if (waiter) waiter(response); else ready.push(response);
      }
    }
    function read() { return ready.length ? Promise.resolve(ready.shift()) : new Promise(function (r) { waiters.push(r); }); }
    async function command(line, expected) {
      socket.write(line + '\r\n');
      const response = await read();
      if (expected.indexOf(response.code) < 0) throw new Error('SMTP komutu reddedildi (' + response.code + ').');
      return response;
    }
    socket.on('data', function (chunk) { buffer += chunk.toString('utf8'); flush(); });
    socket.on('error', function (error) { finish(new Error('SMTP bağlantısı kurulamadı: ' + String(error.message || error).slice(0, 180))); });
    socket.on('timeout', function () { finish(new Error('SMTP sunucusu zamanında yanıt vermedi.')); });
    socket.setTimeout(20000);
    socket.once('secureConnect', async function () {
      try {
        const greeting = await read();
        if (greeting.code !== 220) throw new Error('SMTP sunucusu bağlantıyı kabul etmedi.');
        await command('EHLO ' + ((config.from.split('@')[1] || 'szyastore.local').replace(/[^A-Za-z0-9.-]/g, '') || 'szyastore.local'), [250]);
        await command('AUTH LOGIN', [334]);
        await command(Buffer.from(config.username, 'utf8').toString('base64'), [334]);
        await command(Buffer.from(config.password, 'utf8').toString('base64'), [235]);
        await command('MAIL FROM:<' + config.from + '>', [250]);
        await command('RCPT TO:<' + to + '>', [250, 251]);
        await command('DATA', [354]);
        // Satır başındaki noktaları SMTP kuralına göre çiftle.
        socket.write(message.replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n');
        const sent = await read();
        if (sent.code !== 250) throw new Error('SMTP sunucusu e-postayı kabul etmedi.');
        try { await command('QUIT', [221]); } catch (e) {}
        finish(null);
      } catch (error) { finish(error); }
    });
  });
}

module.exports = { getSmtpConfig, sendMail };
