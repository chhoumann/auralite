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

	public setStatus(message: string) {
		this.statusQueue.push(message);
		this.processStatusQueue();
	}

	private async processStatusQueue() {
		if (this.isProcessingQueue) return;
		this.isProcessingQueue = true;

		while (this.statusQueue.length > 0) {
			const status = this.statusQueue.shift();
			if (status) {
				this._waveformContainer.hide();
				this.statusContainer.show();
				this.statusContainer.innerHTML = status.replace(/\n/g, "<br>");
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
		this.container.remove();
	}
}
