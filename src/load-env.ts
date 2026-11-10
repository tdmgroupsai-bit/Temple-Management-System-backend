// Loads .env before any other module is evaluated, so values read at import time
// (cron time zones in decorators, for example) see it. Missing .env is fine.
try {
  process.loadEnvFile();
} catch {
  // no .env file: rely on the real environment
}
