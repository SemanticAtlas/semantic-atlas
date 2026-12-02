/** Successful records per active batch time. Time between batches is excluded. */
export class IndexRate {
	private notes = 0;
	private milliseconds = 0;

	reset(): void {
		this.notes = 0;
		this.milliseconds = 0;
	}

	record(notes: number, milliseconds: number): void {
		this.notes += notes;
		this.milliseconds += Math.max(0, milliseconds);
	}

	perSecond(): number | null {
		return this.notes > 0 && this.milliseconds > 0 ? this.notes * 1000 / this.milliseconds : null;
	}
}
