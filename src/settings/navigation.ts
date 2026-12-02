/** Obsidian does not currently expose settings navigation in its public App types. */
interface SettingsController {
	open(): unknown;
	openTabById(id: string): unknown;
}

/** Feature-detect the host capability and report failure so the UI can give manual directions. */
export async function openPluginSettings(app: unknown, pluginId: string, focus: () => boolean | Promise<boolean>): Promise<boolean> {
	if (!app || typeof app !== 'object' || !('setting' in app)) return false;
	const setting = app.setting as Partial<SettingsController> | null;
	if (!setting || typeof setting.open !== 'function' || typeof setting.openTabById !== 'function') return false;
	try {
		await setting.open();
		await setting.openTabById(pluginId);
		return await focus();
	} catch {
		return false;
	}
}
