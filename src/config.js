// Muat konfigurasi dari environment variables
export function loadConfig(env = process.env) {
    const spreadsheetId = env.SPREADSHEET_ID?.trim() || env.DASHBOARD_SPREADSHEET_ID?.trim();
    if (!spreadsheetId) {
        throw new Error("Konfigurasi SPREADSHEET_ID atau DASHBOARD_SPREADSHEET_ID wajib diisi di file .env");
    }

    let googleCredentials = null;
    let rawJson = env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
    const credentialsPath = env.GOOGLE_APPLICATION_CREDENTIALS?.trim();

    // 1. Cek jika user memasukkan format BASE64
    const base64Input = env.GOOGLE_SERVICE_ACCOUNT_BASE64?.trim() || (credentialsPath && !credentialsPath.startsWith("{") && !credentialsPath.endsWith(".json") && credentialsPath.length > 100 ? credentialsPath : null);
    if (base64Input) {
        try {
            const decoded = Buffer.from(base64Input, "base64").toString("utf-8");
            rawJson = decoded;
        } catch (e) {
            // lanjut ke pengecekan biasa
        }
    }

    // 2. Jika user mem-paste teks JSON langsung
    if (!rawJson && credentialsPath?.startsWith("{")) {
        rawJson = credentialsPath;
    }

    if (rawJson) {
        try {
            googleCredentials = JSON.parse(rawJson);
            if (googleCredentials?.private_key) {
                // Rapikan newline jika ter-escape ganda atau ada spasi rusak
                googleCredentials.private_key = googleCredentials.private_key
                    .replace(/\\n/g, "\n")
                    .replace(/\\r/g, "");
            }
        } catch (error) {
            throw new Error(`Kredensial Google Service Account bukan format JSON yang valid: ${error.message}`);
        }
    } else if (!credentialsPath) {
        throw new Error("GOOGLE_APPLICATION_CREDENTIALS atau GOOGLE_SERVICE_ACCOUNT_JSON wajib diisi di .env");
    }

    const whatsAppPhoneNumber = env.WHATSAPP_PHONE_NUMBER?.trim() || null;
    if (whatsAppPhoneNumber && !/^\d+$/.test(whatsAppPhoneNumber)) {
        throw new Error("WHATSAPP_PHONE_NUMBER hanya boleh angka dengan kode negara, contoh 6285173090438");
    }

    const tasksSheetName = env.TASKS_SHEET_NAME?.trim() || "Sheet1";

    const allowedGroupIds = (env.ALLOWED_GROUP_IDS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);

    const adminNumbers = (env.ADMIN_NUMBERS ?? "")
        .split(",")
        .map((num) => num.replace(/\D/g, "").replace(/^0/, "62").trim())
        .filter(Boolean);

    const defaultModels = [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-2.5-flash-lite",
        "gemini-3.8-flash"
    ];
    const rawModels = env.GEMINI_MODELS?.trim() || env.GEMINI_MODEL?.trim() || "";
    const parsedModels = rawModels
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
    const geminiModels = parsedModels.length > 0 ? parsedModels : defaultModels;

    return {
        spreadsheetId,
        tasksSheetName,
        allowedGroupIds,
        adminNumbers,
        googleCredentials,
        authStateDir: env.AUTH_STATE_DIR?.trim() || "auth_info",
        geminiApiKey: env.GEMINI_API_KEY?.trim() || null,
        geminiModel: geminiModels[0],
        geminiModels,
        whatsAppPhoneNumber
    };
}
