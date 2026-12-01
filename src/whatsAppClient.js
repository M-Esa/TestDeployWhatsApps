import fs from "node:fs";
import makeWASocket, {
    Browsers,
    DisconnectReason,
    fetchLatestBaileysVersion,
    fetchLatestWaWebVersion,
    jidNormalizedUser,
    useMultiFileAuthState
} from "baileys";
import qrcode from "qrcode-terminal";
import { logger } from "./logger.js";

// Matikan log bawaan Baileys
const silentBaileysLogger = {
    level: "silent",
    child: () => silentBaileysLogger,
    trace: () => { },
    debug: () => { },
    info: () => { },
    warn: () => { },
    error: () => { }
};

// Jalankan bot WhatsApp
export async function startWhatsAppClient({ phoneNumber, onMessage, authStateDir = "auth_info" }) {
    const { state, saveCreds } = await useMultiFileAuthState(authStateDir);
    let socket;

    // Balas sambil quote pesan
    async function sendReply(message, text) {
        const targetJid = message.chatId || message.groupId;
        await socket.sendMessage(targetJid, { text }, { quoted: message.rawMessage });
    }

    // Minta kode pairing
    async function requestPairingCode() {
        try {
            const pairingCode = await socket.requestPairingCode(phoneNumber);
            logger.info(
                `Kode pairing: ${pairingCode}, masukkan di WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon`
            );
        } catch (error) {
            logger.error(`Gagal meminta kode pairing WhatsApp untuk phoneNumber=${phoneNumber}: ${error.message}`);
        }
    }

    // Tampilkan QR di terminal
    function showQrCode(qr) {
        logger.info("Scan QR ini di WhatsApp > Perangkat tertaut > Tautkan perangkat");
        qrcode.generate(qr, { small: true });
    }

    // Ambil versi WhatsApp Web terbaru agar tidak ditolak server (statusCode=405)
    async function resolveWaVersion() {
        try {
            const { version } = await fetchLatestWaWebVersion();
            logger.info(`Menggunakan WA Web v${version.join(".")}`);
            return version;
        } catch {
            try {
                const { version } = await fetchLatestBaileysVersion();
                logger.info(`Menggunakan Baileys WA v${version.join(".")}`);
                return version;
            } catch {
                logger.warn("Gagal mengambil versi WA Web terbaru, menggunakan versi bawaan");
                return undefined;
            }
        }
    }

    // Buat koneksi, diulang saat terputus
    async function connect() {
        const version = await resolveWaVersion();
        const currentSocket = makeWASocket({
            auth: state,
            logger: silentBaileysLogger,
            browser: Browsers.ubuntu("Chrome"),
            ...(version ? { version } : {})
        });
        socket = currentSocket;

        // Kode pairing cukup diminta sekali per koneksi
        let isPairingCodeRequested = false;
        let pairingTimer = null;

        currentSocket.ev.on("creds.update", saveCreds);

        currentSocket.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
            if (qr && !phoneNumber) {
                showQrCode(qr);
            }

            if (phoneNumber && !isPairingCodeRequested && !currentSocket.authState.creds.registered) {
                isPairingCodeRequested = true;
                // Tunggu 3 detik agar socket stabil sebelum meminta kode pairing
                pairingTimer = setTimeout(async () => {
                    if (socket !== currentSocket) return;
                    await requestPairingCode();
                }, 3000);
            }

            if (connection === "open") {
                logger.info("WhatsApp tersambung");
                return;
            }

            if (connection !== "close") {
                return;
            }

            if (pairingTimer) {
                clearTimeout(pairingTimer);
                pairingTimer = null;
            }

            const statusCode = lastDisconnect?.error?.output?.statusCode;

            if (statusCode === DisconnectReason.loggedOut) {
                logger.error(`Sesi WhatsApp keluar/kedaluwarsa. Membersihkan folder ${authStateDir}...`);
                try {
                    fs.rmSync(authStateDir, { recursive: true, force: true });
                } catch (err) {
                    logger.error(`Gagal menghapus folder ${authStateDir}: ${err.message}`);
                }
                logger.warn("Sesi dibersihkan. Memulai ulang untuk meminta kode pairing baru...");
                process.exit(1);
            }

            // Termasuk restart setelah scan QR pertama
            logger.warn(`Koneksi WhatsApp terputus (statusCode=${statusCode}), menyambung ulang dalam 3 detik`);
            setTimeout(() => {
                connect().catch((err) => logger.error(`Gagal menyambung ulang: ${err.message}`));
            }, 3000);
        });

        currentSocket.ev.on("messages.upsert", async ({ messages, type }) => {
            // Hanya proses pesan baru
            if (type !== "notify") {
                return;
            }

            // ID bot: nomor HP dan LID
            const botJids = [currentSocket.user?.id, currentSocket.user?.lid].filter(Boolean).map(jidNormalizedUser);
            for (const rawMessage of messages) {
                await onMessage(rawMessage, { sendReply, botJids });
            }
        });
    }

    await connect();
}