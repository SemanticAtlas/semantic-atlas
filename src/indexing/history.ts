export type IndexRunStatus = 'running' | 'completed' | 'interrupted' | 'error';

export interface IndexRun {
	startedAt: number;
	updatedAt: number;
	model: string;
	status: IndexRunStatus;
	indexed: number;
	failed: number;
	activeMs: number;
	indexedTotal: number;
}

const LIMIT = 30;
const statuses: readonly IndexRunStatus[] = ['running', 'completed', 'interrupted', 'error'];

function validRun(value: unknown): value is IndexRun {
	if (!value || typeof value !== 'object') return false;
	const run = value as Record<string, unknown>;
	return typeof run.model === 'string' && run.model.length > 0 && run.model.length <= 200 &&
		typeof run.status === 'string' && statuses.includes(run.status as IndexRunStatus) &&
		['startedAt', 'updatedAt', 'indexed', 'failed', 'activeMs', 'indexedTotal'].every((key) =>
			typeof run[key] === 'number' && Number.isFinite(run[key]) && run[key] >= 0);
}

/** Local, bounded batch history. A running record from a previous process was interrupted. */
export class IndexHistory {
	private runs: IndexRun[];
	private active: IndexRun | null = null;

	constructor(stored: unknown, private readonly save: (runs: readonly IndexRun[]) => void, private readonly now: () => number = Date.now) {
		this.runs = Array.isArray(stored) ? stored.filter(validRun).slice(0, LIMIT).map((run) => ({
			...run, status: run.status === 'running' ? 'interrupted' : run.status,
		})) : [];
	}

	list(): IndexRun[] { return this.runs.map((run) => ({ ...run })); }

	record(model: string, indexed: number, failed: number, activeMs: number, indexedTotal: number, startedAt = this.now()): void {
		if (indexed + failed === 0) return;
		const now = this.now();
		if (!this.active) {
			this.active = { startedAt, updatedAt: now, model, status: 'running', indexed: 0, failed: 0, activeMs: 0, indexedTotal };
			this.runs.unshift(this.active);
			this.runs.length = Math.min(this.runs.length, LIMIT);
		}
		this.active.indexed += indexed;
		this.active.failed += failed;
		this.active.activeMs += Math.max(0, activeMs);
		this.active.updatedAt = now;
		this.active.indexedTotal = indexedTotal;
		this.save(this.list());
	}

	finish(status: Exclude<IndexRunStatus, 'running'>): void {
		if (!this.active) return;
		this.active.status = status;
		this.active.updatedAt = this.now();
		this.active = null;
		this.save(this.list());
	}
}
