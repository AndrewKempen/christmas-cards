import { eq, sql } from 'drizzle-orm';
import type { Db } from './db/index.js';
import { setting } from './db/schema.js';
import { parseSettings, type PrintSettings } from '#lib/settings.js';

const KEY = 'print';

export const getPrintSettings = async (db: Db): Promise<PrintSettings> => {
	const [row] = await db.select().from(setting).where(eq(setting.key, KEY));
	try {
		return parseSettings(row ? JSON.parse(row.value) : {});
	} catch {
		return parseSettings({});
	}
};

export const savePrintSettings = async (db: Db, value: PrintSettings) => {
	const json = JSON.stringify(value);
	await db
		.insert(setting)
		.values({ key: KEY, value: json })
		.onConflictDoUpdate({
			target: setting.key,
			set: { value: json, updatedAt: sql`(unixepoch())` }
		});
};
