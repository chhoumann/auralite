import { Plugin as StubPlugin } from "obsidian-test-kit/stub";

export * from "obsidian-test-kit/stub";
export { default } from "obsidian-test-kit/stub";

// In Vitest's node environment (no DOM), obsidian-test-kit@0.5.0's Plugin.addRibbonIcon
// returns a plain object without EventTarget methods while Component.registerDomEvent
// binds addEventListener/removeEventListener, and SettingTab creates a DOM containerEl.
export class Plugin extends StubPlugin {
	override addRibbonIcon(
		icon?: string,
		title?: string,
		callback?: (evt: MouseEvent) => unknown,
	): HTMLElement {
		const el = super.addRibbonIcon(icon, title, callback);
		if (typeof el.addEventListener !== "function") {
			const target = new EventTarget();
			return Object.assign(el, {
				addEventListener: target.addEventListener.bind(target),
				removeEventListener: target.removeEventListener.bind(target),
				dispatchEvent: target.dispatchEvent.bind(target),
			});
		}
		return el;
	}
}

export class PluginSettingTab {
	update() {}
}
