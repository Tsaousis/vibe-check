/** Loads .env.local then .env for scripts and tests (Next.js does this itself). */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });
