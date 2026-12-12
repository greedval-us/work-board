export const APP_NAME = 'Work Board';
export const STARTUP_APPEARANCE_FILE = 'startup-appearance.ini';
export const LEGACY_ELECTRON = Object.freeze({ version: '22.3.27', abi: '110' });

const HOST = '127.0.0.1';
const PORT = 5173;
export const DEV_SERVER = Object.freeze({ HOST, PORT, URL: `http://${HOST}:${PORT}` });
