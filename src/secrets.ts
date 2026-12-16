import { type App, Notice } from "obsidian";

const secretId = "auralite-openai-api-key";

export function migrateApiKey(
	app: App,
	data: Record<string, unknown>,
): boolean {
	let changed = false;
	for (const field of ["OPENAI_API_KEY", "openAiApiKey"]) {
		const key = data[field];
		if (typeof key !== "string") continue;
		if (key.trim()) {
			try {
				const storage = app.secretStorage;
				// Reuse a verified copy on retry. Never overwrite another secret.
				const ids = new Set(storage.listSecrets());
				let id = secretId;
				for (let n = 2; ids.has(id) && storage.getSecret(id) !== key; n++)
					id = `${secretId}-${n}`;
				if (!ids.has(id)) storage.setSecret(id, key);
				if (storage.getSecret(id) !== key) throw new Error();
				if (!data["OPENAI_SECRET_ID"]) data["OPENAI_SECRET_ID"] = id;
			} catch {
				// Keep the original field for all later saves, including unload.
				new Notice(
					"Auralite couldn't move your API key to secret storage. It remains in data.json. Reload to retry.",
				);
				continue;
			}
		}
		delete data[field];
		changed = true;
	}
	return changed;
}
