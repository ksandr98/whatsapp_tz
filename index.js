console.info = () => {};

const path = require('path');
const readline = require('readline');
const qrcode = require('qrcode-terminal');

const SESSION_DIR = path.resolve(__dirname, 'baileys_auth_info');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

let sock = null;
let cliStarted = false;

function askQuestion(query) {
    return new Promise(resolve => rl.question(query, resolve));
}

function formatPhoneNumber(phone) {
    const cleaned = phone.replace(/\D/g, '');
    if (cleaned.length < 10 || cleaned.length > 15) return null;
    return cleaned + '@s.whatsapp.net';
}

async function runCLI() {
    while (true) {
        const phone = await askQuestion('Phone number (e.g. 79001234567): ');
        const jid = formatPhoneNumber(phone);

        if (!jid) {
            console.log('Invalid phone number');
            continue;
        }

        const message = await askQuestion('Message: ');

        try {
            const [result] = await sock.onWhatsApp(jid);
            if (result?.exists) {
                await sock.sendMessage(result.jid, { text: message });
                console.log('Sent to ' + phone);
            } else {
                console.log('Number ' + phone + ' not registered in WhatsApp');
            }
        } catch (err) {
            console.error('Error: ' + err.message);
        }
    }
}

async function connect() {
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = await import('@whiskeysockets/baileys');
    const pino = (await import('pino')).default;

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) qrcode.generate(qr, { small: true });

        if (connection === 'close') {
            const reason = lastDisconnect?.error?.output?.statusCode;
            if ([DisconnectReason.badAuth, DisconnectReason.connectionReplaced, DisconnectReason.loggedOut].includes(reason)) {
                console.log('Session terminated. Delete ' + SESSION_DIR + ' and restart.');
                rl.close();
                process.exit(1);
            }
            console.log('Connection lost, reconnecting...');
            setTimeout(connect, 3000);
        }

        if (connection === 'open' && !cliStarted) {
            console.log('WhatsApp connected!');
            cliStarted = true;
            runCLI();
        }
    });
}

connect();
