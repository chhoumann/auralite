import { delay } from "@/utils";

export class FloatingBar {
	private container: HTMLElement;
	private bar: HTMLElement;
	public _waveformContainer: HTMLElement;
	private statusContainer: HTMLElement;

	public get waveformContainer(): HTMLElement {
		return this._waveformContainer;
	}

	constructor(parentElement: HTMLElement) {
		this.container = parentElement.createEl("div", {
			cls: "auralite-floating-bar-container",
		});
		this.bar = this.container.createEl("div", { cls: "auralite-floating-bar" });
		this._waveformContainer = this.bar.createEl("div", {
			cls: "auralite-waveform-container",
		});
		this.statusContainer = this.bar.createEl("div", {
			cls: "auralite-status-container",
		});

		this.hide(true);
	}

	public show() {
		this.resetForNewRecording();
		this.container.show();
		window.setTimeout(() => this.container.addClass("visible"), 10);
	}

	public hide(immediate = false) {
		this.container.removeClass("visible");
		const finishHide = () => {
			this.container.hide();
			this.statusContainer.empty();
		};
		if (immediate) finishHide();
		else window.setTimeout(finishHide, 300);
	}

	private statusQueue: string[] = [];
	private isProcessingQueue = false;
	private removed = false;

	public setStatus(message: string) {
		if (this.removed) return;
		this.statusQueue.push(message);
		void this.processStatusQueue();
	}

	private async processStatusQueue() {
		if (this.isProcessingQueue) return;
		this.isProcessingQueue = true;

		while (this.statusQueue.length > 0 && !this.removed) {
			const status = this.statusQueue.shift();
			if (status !== undefined) {
				this._waveformContainer.hide();
				this.statusContainer.show();
				this.statusContainer.empty();
				this.statusContainer.textContent = status;
				await delay(500);
			}
		}

		this.isProcessingQueue = false;
	}

	public resetForNewRecording() {
		this._waveformContainer.show();
		this.statusContainer.hide();
		this.statusContainer.empty();
	}

	public remove() {
		this.removed = true;
		this.statusQueue = [];
		this.container.remove();
	}
}
