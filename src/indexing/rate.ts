/** Successful records per active batch time. Time between batches is excluded. */
export class IndexRate {
	private notes = 0;
	private milliseconds = 0;
	private readonly recent: { notes: number; milliseconds: number }[] = [];

	reset(): void {
		this.notes = 0;
		this.milliseconds = 0;
		this.recent.length = 0;
	}

	record(notes: number, milliseconds: number): void {
		if (!Number.isFinite(notes) || notes < 0 || !Number.isFinite(milliseconds)) return;
		const duration = Math.max(0, milliseconds);
		this.notes += notes;
		this.milliseconds += duration;
		this.recent.push({ notes, milliseconds: duration });
		if (this.recent.length > 20) this.recent.shift();
	}

	perSecond(): number | null {
		return this.notes > 0 && this.milliseconds > 0 ? this.notes * 1000 / this.milliseconds : null;
	}

	/** Indicative time using up to 20 recent committed batches and current batch time. */
	estimateSeconds(remaining: number, currentBatchMs = 0): number | null {
		if (!Number.isFinite(remaining) || remaining <= 0 || !Number.isFinite(currentBatchMs)) return null;
		const notes = this.recent.reduce((sum, batch) => sum + batch.notes, 0);
		const completedMs = this.recent.reduce((sum, batch) => sum + batch.milliseconds, 0);
		// Avoid extrapolating from a single short batch; a stalled current batch lowers the rate.
		if (notes < 8 || completedMs < 10_000) return null;
		const seconds = remaining * (completedMs + Math.max(0, currentBatchMs)) / (notes * 1000);
		return Number.isFinite(seconds) && seconds <= 365 * 24 * 3600 ? seconds : null;
	}
}
