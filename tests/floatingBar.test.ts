import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FloatingBar } from "../src/components/FloatingBar";

interface FakeElement {
	tagName: string;
	cls?: string;
	children: FakeElement[];
	visible: boolean;
	classes: Set<string>;
	removed: boolean;
	textContent: string;
	createEl(tag: string, options?: { cls?: string }): FakeElement;
	createDiv(options?: { cls?: string }): FakeElement;
	empty(): void;
	show(): void;
	hide(): void;
	addClass(cls: string): void;
	removeClass(cls: string): void;
	remove(): void;
}

function createFakeElement(tagName: string, cls?: string): FakeElement {
	const el: FakeElement = {
		tagName,
		cls,
		children: [],
		visible: true,
		classes: new Set(cls ? [cls] : []),
		removed: false,
		textContent: "",
		createEl(tag: string, options?: { cls?: string }) {
			const child = createFakeElement(tag, options?.cls);
			this.children.push(child);
			return child;
		},
		createDiv(options?: { cls?: string }) {
			return this.createEl("div", options);
		},
		empty() {
			this.children = [];
			this.textContent = "";
		},
		show() {
			this.visible = true;
		},
		hide() {
			this.visible = false;
		},
		addClass(name: string) {
			this.classes.add(name);
		},
		removeClass(name: string) {
			this.classes.delete(name);
		},
		remove() {
			this.removed = true;
		},
	};

	Object.defineProperty(el, "innerHTML", {
		get() {
			return "";
		},
		set() {
			throw new Error("innerHTML must never be assigned on FloatingBar");
		},
	});

	return el;
}

describe("FloatingBar XSS safety", () => {
	const originalWindow = globalThis.window;

	beforeEach(() => {
		vi.useFakeTimers();
		Object.assign(globalThis, {
			window: {
				setTimeout: globalThis.setTimeout.bind(globalThis),
				clearTimeout: globalThis.clearTimeout.bind(globalThis),
			},
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		if (originalWindow === undefined) {
			Reflect.deleteProperty(globalThis, "window");
		} else {
			Object.assign(globalThis, { window: originalWindow });
		}
	});

	test.each([
		"<img src=x onerror=alert(1)>",
		'<script>alert("xss")</script>',
		"Transcription: \"<svg/onload=fetch('https://evil.example')>\"",
		'Planning action: write\n<b>Injected</b>\n<a href="javascript:alert(1)">click</a>',
	])(
		"renders HTML payload literally as text without creating DOM elements: %s",
		async (payload) => {
			const parent = createFakeElement("div");
			const bar = new FloatingBar(parent as unknown as HTMLElement);

			bar.setStatus(payload);
			await vi.advanceTimersByTimeAsync(500);

			const container = parent.children[0];
			const barEl = container.children[0];
			const statusContainer = barEl.children[1];

			expect(statusContainer.visible).toBe(true);
			expect(statusContainer.textContent).toBe(payload);
			expect(statusContainer.children).toHaveLength(0);
		},
	);
});
